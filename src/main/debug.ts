import { app, BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from './log';

// Development-only hooks, ignored in the packaged app:
//   LOOKFAR_DEBUG_ACTION=break|nudge|settings|stats   trigger that action shortly after launch
//   LOOKFAR_CAPTURE_DIR=/some/dir                     save a PNG of each page Lookfar renders
//                                                     (the page only, not the screen behind it)

export const debugAction = !app.isPackaged ? (process.env.LOOKFAR_DEBUG_ACTION ?? '') : '';
const captureDir = !app.isPackaged ? process.env.LOOKFAR_CAPTURE_DIR : undefined;

export function captureForDebug(win: BrowserWindow, name: string): void {
  if (!captureDir) return;
  win.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      if (win.isDestroyed()) return;
      try {
        const image = await win.webContents.capturePage();
        mkdirSync(captureDir, { recursive: true });
        const file = join(captureDir, `${name}-${win.id}.png`);
        writeFileSync(file, image.toPNG());
        log.info('debug capture', file);
      } catch (error) {
        log.warn('debug capture failed', error);
      }
    }, 2500);
  });
}
