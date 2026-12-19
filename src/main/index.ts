import { app, Menu, MenuItemConstructorOptions, nativeImage, Tray } from 'electron';
import { join } from 'node:path';
import { HelperClient } from './helper';
import { log } from './log';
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

function buildMenu(): Menu {
  const items: MenuItemConstructorOptions[] = [
    { label: `Lookfar ${app.getVersion()}`, enabled: false },
    { label: helperLabel(), enabled: false },
    { type: 'separator' },
  ];
  if (updateState() === 'ready') {
    items.push({
      label: 'Restart to Update',
      click: () => {
        quitting = true;
        void helper.stop().finally(() => restartToUpdate());
      },
    });
  } else {
    items.push({
      label: updateState() === 'downloading' ? 'Downloading Update…' : 'Check for Updates…',
      enabled: updateState() !== 'downloading' && updateState() !== 'checking',
      click: () => checkForUpdatesFromMenu(),
    });
  }
  items.push(
    { type: 'separator' },
    { label: 'Quit Lookfar', accelerator: 'Command+Q', click: () => app.quit() },
  );
  return Menu.buildFromTemplate(items);
}

function refreshMenu(): void {
  tray?.setContextMenu(buildMenu());
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  log.info(`Lookfar ${app.getVersion()} starting`);

  const icon = nativeImage.createFromPath(resourcePath('trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('Lookfar');
  refreshMenu();

  helper.on('status', refreshMenu);
  helper.start();
  setupUpdater(refreshMenu);
});

app.on('before-quit', (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  helper.stop().finally(() => app.quit());
});

// No windows yet; keep running when any future window closes.
app.on('window-all-closed', () => {});
