import { app } from 'electron';
import { log } from './log';
import { settings } from './settings';

// "Open at login" through the system's login items. Only the packaged app registers itself:
// a development run would register the Electron binary instead.

export function opensAtLogin(): boolean {
  if (!app.isPackaged) return settings.get().openAtLogin;
  return app.getLoginItemSettings().openAtLogin;
}

/** Brings the system login item in line with the setting. Safe to call often. */
export function applyLoginItem(): void {
  const wanted = settings.get().openAtLogin;
  if (!app.isPackaged) return;
  const current = app.getLoginItemSettings();
  if (current.openAtLogin === wanted) return;
  app.setLoginItemSettings({ openAtLogin: wanted });
  log.info('login item', { wanted, status: app.getLoginItemSettings().status });
}
