import { app, Menu, MenuItemConstructorOptions, nativeImage, Tray } from 'electron';
import { applyLoginItem, opensAtLogin } from './login';
import { join } from 'node:path';
import { BlinkScheduler } from './blink';
import { BreakController } from './breaks';
import { MonitorBrightness } from './ddc';
import { debugAction } from './debug';
import { FilterController } from './filter';
import { HelperClient } from './helper';
import { registerSettingsIpc } from './ipc';
import { log } from './log';
import { settings } from './settings';
import { pruneEvents } from './stats';
import { checkForUpdatesFromMenu, restartToUpdate, setupUpdater, updateState } from './updater';
import { openSingletonWindow } from './windows';

// Lookfar lives in the menu bar only: LSUIElement in Info.plist (packaged) and the
// 'accessory' activation policy (dev) keep it out of the Dock.

// Development runs keep their own settings and stats, away from the installed app's.
if (!app.isPackaged) {
  app.setPath('userData', join(app.getPath('appData'), 'Lookfar Dev'));
}

// A second copy quits without starting anything: app.quit() is not immediate, and a second
// helper would reset the screen colors of the copy already running when it exits.
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

function resourcePath(...parts: string[]): string {
  return app.isPackaged
    ? join(process.resourcesPath, ...parts)
    : join(app.getAppPath(), 'build', ...parts);
}

const helper = new HelperClient(resourcePath('bin', 'lookfar-helper'), app.getVersion());
const blink = new BlinkScheduler(helper, () => refreshMenu());
const breaks = new BreakController();
const filter = new FilterController(helper);
const monitor = new MonitorBrightness(helper);

let tray: Tray | null = null;
let quitting = false;

function helperLabel(): string {
  switch (helper.status) {
    case 'ok':
      return 'Helper: ok';
    case 'failed':
      return 'Helper: failed';
    default:
      return 'Helper: starting…';
  }
}

function breakItems(): MenuItemConstructorOptions[] {
  const s = settings.get().breaks;
  const paused = breaks.timer.state.kind === 'paused';
  return [
    { label: breaks.statusLabel(), enabled: false },
    {
      label: 'Take a Break Now',
      enabled: s.enabled && breaks.timer.state.kind !== 'onBreak',
      click: () => breaks.showBreak('menu'),
    },
    paused
      ? { label: 'Resume Breaks', click: () => breaks.resume() }
      : { label: 'Pause Breaks for 1 Hour', enabled: s.enabled, click: () => breaks.pause(3600) },
    {
      label: '20-20-20 Breaks',
      type: 'checkbox',
      checked: s.enabled,
      click: (item) => settings.update((d) => void (d.breaks.enabled = item.checked)),
    },
  ];
}

const WARMTH_PRESETS: [string, number][] = [
  ['Off', 0],
  ['Light', 0.3],
  ['Medium', 0.6],
  ['Strong', 0.85],
];
const MONITOR_PRESETS: [string, number][] = [
  ['10%', 10],
  ['25%', 25],
  ['40%', 40],
  ['55%', 55],
  ['70%', 70],
  ['85%', 85],
  ['100%', 100],
];
const DIM_PRESETS: [string, number][] = [
  ['Off', 0],
  ['20%', 0.2],
  ['40%', 0.4],
  ['60%', 0.6],
];

function presetMenu(
  presets: [string, number][],
  current: number,
  set: (value: number) => void,
): MenuItemConstructorOptions[] {
  return presets.map(([label, value]) => ({
    label,
    type: 'radio',
    checked: Math.abs(current - value) < 0.005,
    click: () => set(value),
  }));
}

function screenItems(): MenuItemConstructorOptions[] {
  const f = settings.get().filter;
  const evening = filter.current.warmth > f.warmth;
  return [
    {
      label: evening ? 'Warm Screen (evening warmth on)' : 'Warm Screen',
      submenu: presetMenu(WARMTH_PRESETS, f.warmth, (v) =>
        settings.update((d) => void (d.filter.warmth = v)),
      ),
    },
    {
      label: 'Dim Screen',
      submenu: presetMenu(DIM_PRESETS, f.dim, (v) =>
        settings.update((d) => void (d.filter.dim = v)),
      ),
    },
    {
      label: 'Low Contrast',
      type: 'checkbox',
      checked: f.lowContrast,
      click: (item) => settings.update((d) => void (d.filter.lowContrast = item.checked)),
    },
    {
      label: filter.grayscaleAvailable ? 'Grayscale' : 'Grayscale (not available)',
      type: 'checkbox',
      enabled: filter.grayscaleAvailable,
      checked: f.grayscale && filter.grayscaleAvailable,
      click: (item) => settings.update((d) => void (d.filter.grayscale = item.checked)),
    },
    {
      label: `Evening Warmth (${f.scheduleOn}–${f.scheduleOff})`,
      type: 'checkbox',
      checked: f.scheduleEnabled,
      click: (item) => settings.update((d) => void (d.filter.scheduleEnabled = item.checked)),
    },
    {
      label: 'Reset Screen',
      enabled: f.warmth > 0 || f.dim > 0 || f.lowContrast || f.grayscale,
      click: () =>
        settings.update((d) => {
          d.filter.warmth = 0;
          d.filter.dim = 0;
          d.filter.lowContrast = false;
          d.filter.grayscale = false;
        }),
    },
  ];
}

function monitorItems(): MenuItemConstructorOptions[] {
  const m = settings.get().monitor;
  const ready = helper.status === 'ok' && !monitor.testing;
  if (m.ddc === 'works') {
    return [
      {
        label: 'Monitor Brightness',
        submenu: [
          ...MONITOR_PRESETS.map(([label, value]): MenuItemConstructorOptions => ({
            label,
            type: 'radio',
            checked: m.brightness === value,
            click: () => {
              settings.update((d) => void (d.monitor.brightness = value));
              monitor.set(value);
            },
          })),
          { type: 'separator' },
          {
            label: 'Stop Using Monitor Brightness',
            click: () => settings.update((d) => void (d.monitor.ddc = 'untested')),
          },
        ],
      },
    ];
  }
  return [
    ...(m.ddc === 'unavailable'
      ? [{ label: 'Hardware brightness isn’t available on this display', enabled: false }]
      : []),
    {
      label: monitor.testing
        ? 'Testing Monitor Brightness…'
        : m.ddc === 'unavailable'
          ? 'Test Monitor Brightness Again…'
          : 'Test Monitor Brightness Control…',
      enabled: ready,
      click: () => void monitor.runTest(),
    },
  ];
}

function blinkItems(): MenuItemConstructorOptions[] {
  const s = settings.get().blink;
  const denied = blink.cameraState === 'denied';
  return [
    {
      label: denied ? 'Blink Check (camera access denied)' : 'Blink Check',
      type: 'checkbox',
      checked: s.enabled && !denied,
      click: (item) => settings.update((d) => void (d.blink.enabled = item.checked)),
    },
    {
      label: blink.busy ? 'Checking Blinks…' : 'Count My Blinks for 60 Seconds',
      enabled: !blink.busy && helper.status === 'ok',
      click: () => void blink.sample(60, true),
    },
  ];
}

function updateItems(): MenuItemConstructorOptions[] {
  if (updateState() === 'ready') {
    return [
      {
        label: 'Restart to Update',
        click: () => {
          quitting = true;
          void helper.stop().finally(() => restartToUpdate());
        },
      },
    ];
  }
  return [
    {
      label: updateState() === 'downloading' ? 'Downloading Update…' : 'Check for Updates…',
      enabled: updateState() !== 'downloading' && updateState() !== 'checking',
      click: () => checkForUpdatesFromMenu(),
    },
  ];
}

function openStats(): void {
  openSingletonWindow('stats', 'Lookfar Stats', 560, 720);
}

function openSettings(): void {
  openSingletonWindow('settings', 'Lookfar Settings', 460, 760);
}

function buildMenu(): Menu {
  return Menu.buildFromTemplate([
    ...breakItems(),
    { type: 'separator' },
    ...screenItems(),
    ...monitorItems(),
    { type: 'separator' },
    ...blinkItems(),
    { type: 'separator' },
    { label: 'Stats…', click: openStats },
    { label: 'Settings…', accelerator: 'Command+,', click: openSettings },
    {
      label: 'Open at Login',
      type: 'checkbox',
      checked: opensAtLogin(),
      click: (item) => settings.update((d) => void (d.openAtLogin = item.checked)),
    },
    ...updateItems(),
    { type: 'separator' },
    { label: `Lookfar ${app.getVersion()} · ${helperLabel()}`, enabled: false },
    { label: 'Quit Lookfar', accelerator: 'Command+Q', click: () => app.quit() },
  ]);
}

function refreshMenu(): void {
  tray?.setContextMenu(buildMenu());
}

function runDebugAction(): void {
  if (!debugAction) return;
  log.info('debug action', debugAction);
  setTimeout(() => {
    if (debugAction === 'break') breaks.showBreak('menu');
    if (debugAction === 'nudge') blink.showNudge();
    if (debugAction === 'settings') openSettings();
    if (debugAction === 'stats') openStats();
  }, 1500);
}

app.whenReady().then(() => {
  if (!primary) return;
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  log.info(`Lookfar ${app.getVersion()} starting`);
  pruneEvents();
  registerSettingsIpc();

  const icon = nativeImage.createFromPath(resourcePath('trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('Lookfar');
  refreshMenu();

  settings.on('change', () => {
    applyLoginItem();
    refreshMenu();
  });
  applyLoginItem();
  helper.on('status', refreshMenu);
  breaks.on('change', refreshMenu);
  filter.on('change', refreshMenu);
  monitor.on('change', refreshMenu);
  breaks.on('break', (on: boolean) => blink.setPaused(on));

  filter.start();
  monitor.start();
  helper.start();
  blink.start();
  breaks.start();
  setupUpdater(refreshMenu);
  runDebugAction();
});

app.on('before-quit', (event) => {
  if (quitting || !primary) return;
  quitting = true;
  event.preventDefault();
  breaks.stop();
  blink.stop();
  filter.stop();
  helper.stop().finally(() => app.quit());
});

// Keep running in the menu bar when windows close.
app.on('window-all-closed', () => {});
