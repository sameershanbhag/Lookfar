import { BrowserWindow, ipcMain } from 'electron';
import { Settings } from '../shared/settings-schema';
import { settings } from './settings';

// IPC for the settings window. Values are validated by normalizeSettings on every update.

export function registerSettingsIpc(): void {
  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('settings:set', (_event, path: unknown, value: unknown) => {
    if (typeof path !== 'string' || !/^[a-zA-Z]+(\.[a-zA-Z]+)?$/.test(path)) return settings.get();
    const [group, key] = path.split('.');
    return settings.update((draft) => {
      const root = draft as unknown as Record<string, unknown>;
      if (key === undefined) root[group] = value;
      else if (typeof root[group] === 'object' && root[group] !== null) {
        (root[group] as Record<string, unknown>)[key] = value;
      }
    });
  });

  settings.on('change', (current: Settings) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('settings:changed', current);
    }
  });
}
