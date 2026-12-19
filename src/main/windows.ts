import { app, BrowserWindow, BrowserWindowConstructorOptions } from 'electron';
import { join } from 'node:path';
import { captureForDebug } from './debug';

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
  captureForDebug(win, name);
  void win.loadFile(pagePath(name), { query });
  return win;
}

const singletons = new Map<string, BrowserWindow>();

/** Opens a normal titled window for a page, or focuses it if it is already open. */
export function openSingletonWindow(
  name: string,
  title: string,
  width: number,
  height: number,
): BrowserWindow {
  const existing = singletons.get(name);
  if (existing && !existing.isDestroyed()) {
    existing.show();
    existing.focus();
    app.focus({ steal: true });
    return existing;
  }
  const win = createPageWindow(name, {
    title,
    width,
    height,
    resizable: true,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
  });
  win.once('ready-to-show', () => {
    win.show();
    app.focus({ steal: true });
  });
  win.on('closed', () => singletons.delete(name));
  singletons.set(name, win);
  return win;
}
