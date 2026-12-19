import { app, Menu, MenuItemConstructorOptions, nativeImage, Tray } from 'electron';
import { join } from 'node:path';
import { BlinkScheduler } from './blink';
import { BreakController } from './breaks';
import { debugAction } from './debug';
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

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

function resourcePath(...parts: string[]): string {
  return app.isPackaged
    ? join(process.resourcesPath, ...parts)
    : join(app.getAppPath(), 'build', ...parts);
}

const helper = new HelperClient(resourcePath('bin', 'lookfar-helper'), app.getVersion());
const blink = new BlinkScheduler(helper, () => refreshMenu());
const breaks = new BreakController();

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

function openSettings(): void {
  openSingletonWindow('settings', 'Lookfar Settings', 460, 560);
}

function buildMenu(): Menu {
  return Menu.buildFromTemplate([
    ...breakItems(),
    { type: 'separator' },
    ...blinkItems(),
    { type: 'separator' },
    { label: 'Settings…', accelerator: 'Command+,', click: openSettings },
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
  }, 1500);
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  log.info(`Lookfar ${app.getVersion()} starting`);
  pruneEvents();
  registerSettingsIpc();

  const icon = nativeImage.createFromPath(resourcePath('trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('Lookfar');
  refreshMenu();

  settings.on('change', refreshMenu);
  helper.on('status', refreshMenu);
  breaks.on('change', refreshMenu);
  breaks.on('break', (on: boolean) => blink.setPaused(on));

  helper.start();
  blink.start();
  breaks.start();
  setupUpdater(refreshMenu);
  runDebugAction();
});

app.on('before-quit', (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  breaks.stop();
  blink.stop();
  helper.stop().finally(() => app.quit());
});

// Keep running in the menu bar when windows close.
app.on('window-all-closed', () => {});
