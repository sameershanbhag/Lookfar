import { app, BrowserWindow, nativeTheme } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from './log';

// Development-only hooks, ignored in the packaged app:
//   LOOKFAR_DEBUG_ACTION=break|nudge|settings|stats   trigger that action shortly after launch
//   LOOKFAR_DEBUG_THEME=light|dark                     force the appearance
//   LOOKFAR_DEBUG_EVAL='js'                            run in each captured page before capture
//   LOOKFAR_CAPTURE_DIR=/some/dir                     save a PNG of each page Lookfar renders
//                                                     (the page only, not the screen behind it)

export const debugAction = !app.isPackaged ? (process.env.LOOKFAR_DEBUG_ACTION ?? '') : '';
const captureDir = !app.isPackaged ? process.env.LOOKFAR_CAPTURE_DIR : undefined;

const evalScript = !app.isPackaged ? process.env.LOOKFAR_DEBUG_EVAL : undefined;

export function captureForDebug(win: BrowserWindow, name: string): void {
  if (app.isPackaged) return;
  // Renderer warnings and errors go to the main log during development.
  win.webContents.on('console-message', (event) => {
    if (event.level === 'warning' || event.level === 'error') {
      log.warn(`[${name}] console ${event.level}: ${event.message}`);
    }
  });
  if (!captureDir) return;
  win.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      if (win.isDestroyed()) return;
      try {
        if (evalScript) {
          await win.webContents.executeJavaScript(evalScript);
          await new Promise((resolve) => setTimeout(resolve, 500)); // let the page repaint
        }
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

const theme = !app.isPackaged ? process.env.LOOKFAR_DEBUG_THEME : undefined;
if (theme === 'light' || theme === 'dark') nativeTheme.themeSource = theme;
