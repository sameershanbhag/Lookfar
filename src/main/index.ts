import { app, Menu, MenuItemConstructorOptions, nativeImage, Tray } from 'electron';
import { join } from 'node:path';
import { BlinkScheduler } from './blink';
import { HelperClient } from './helper';
import { log } from './log';
import { settings } from './settings';
import { pruneEvents } from './stats';
import { checkForUpdatesFromMenu, restartToUpdate, setupUpdater, updateState } from './updater';

// Lookfar lives in the menu bar only: LSUIElement in Info.plist (packaged) and the
// 'accessory' activation policy (dev) keep it out of the Dock.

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
    { label: 'Show Blink Nudge', click: () => blink.showNudge() },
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

function buildMenu(): Menu {
  return Menu.buildFromTemplate([
    { label: `Lookfar ${app.getVersion()}`, enabled: false },
    { label: helperLabel(), enabled: false },
    { type: 'separator' },
    ...blinkItems(),
    { type: 'separator' },
    ...updateItems(),
    { type: 'separator' },
    { label: 'Quit Lookfar', accelerator: 'Command+Q', click: () => app.quit() },
  ]);
}

function refreshMenu(): void {
  tray?.setContextMenu(buildMenu());
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  log.info(`Lookfar ${app.getVersion()} starting`);
  pruneEvents();

  const icon = nativeImage.createFromPath(resourcePath('trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('Lookfar');
  refreshMenu();

  settings.on('change', refreshMenu);
  helper.on('status', refreshMenu);
  helper.start();
  blink.start();
  setupUpdater(refreshMenu);
});

app.on('before-quit', (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  blink.stop();
  helper.stop().finally(() => app.quit());
});

// Keep running in the menu bar when windows close.
app.on('window-all-closed', () => {});
