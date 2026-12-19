import { app, BrowserWindow, BrowserWindowConstructorOptions } from 'electron';
import { join } from 'node:path';

// Helpers for Lookfar's renderer pages (built by Vite into dist/renderer).

export function pagePath(name: string): string {
  return join(app.getAppPath(), 'dist', 'renderer', `${name}.html`);
}

export function preloadPath(): string {
  return join(app.getAppPath(), 'dist', 'preload', 'index.js');
}

export function createPageWindow(
  name: string,
  options: BrowserWindowConstructorOptions,
  query: Record<string, string> = {},
): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    ...options,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      ...options.webPreferences,
    },
  });
  void win.loadFile(pagePath(name), { query });
  return win;
}
