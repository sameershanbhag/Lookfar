import { app, dialog } from 'electron';
import { autoUpdater } from 'electron-updater';
import { log } from './log';

// Updates come from the latest published (non-draft) GitHub release of sameershanbhag/Lookfar,
// via the latest-mac.yml file electron-builder uploads next to the zip.

export type UpdateState = 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

let state: UpdateState = 'idle';
let manualCheck = false;
let onChange: () => void = () => {};

export function updateState(): UpdateState {
  return state;
}

function setState(next: UpdateState): void {
  state = next;
  onChange();
}

export function setupUpdater(changed: () => void): void {
  onChange = changed;
  if (!app.isPackaged) {
    log.info('updater disabled in development');
    return;
  }
  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => setState('checking'));
  autoUpdater.on('update-available', (info) => {
    log.info('update available', info.version);
    setState('downloading');
    if (manualCheck) {
      manualCheck = false;
      void dialog.showMessageBox({
        message: `Downloading Lookfar ${info.version}.`,
        detail: 'It installs when you quit Lookfar, or choose Restart to Update from the menu.',
      });
    }
  });
  autoUpdater.on('update-not-available', () => {
    setState('idle');
    if (manualCheck) {
      manualCheck = false;
      void dialog.showMessageBox({ message: `Lookfar ${app.getVersion()} is the latest version.` });
    }
  });
  autoUpdater.on('update-downloaded', (info) => {
    log.info('update downloaded', info.version);
    setState('ready');
  });
  autoUpdater.on('error', (error) => {
    log.error('updater error', error);
    setState('error');
    reportManualFailure(error);
  });

  void autoUpdater.checkForUpdates().catch((error) => log.error('update check failed', error));
  setInterval(
    () =>
      void autoUpdater.checkForUpdates().catch((error) => log.error('update check failed', error)),
    6 * 60 * 60 * 1000,
  );
}

/** Shows the failure of a check started from the menu, once, whichever way it is reported. */
function reportManualFailure(error: unknown): void {
  if (!manualCheck) return;
  manualCheck = false;
  void dialog.showMessageBox({
    type: 'warning',
    message: 'Could not check for updates.',
    detail: String(error),
  });
}

export function checkForUpdatesFromMenu(): void {
  if (!app.isPackaged) {
    void dialog.showMessageBox({ message: 'Updates are only checked in the packaged app.' });
    return;
  }
  manualCheck = true;
  void autoUpdater.checkForUpdates().catch((error) => {
    log.error('update check failed', error);
    reportManualFailure(error);
  });
}

export function restartToUpdate(): void {
  autoUpdater.quitAndInstall();
}
