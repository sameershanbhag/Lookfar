import { app } from 'electron';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from './log';
import { settings } from './settings';

// Blink traces: per-frame eye-openness numbers from each camera sample, never images. They stay
// in ~/Library/Logs/Lookfar/blink-traces so the blink counter can be tuned on real blinking
// (`lookfar-helper --replay <file>`). Only the newest KEEP files are kept.

const KEEP = 40;

function dir(): string {
  return join(app.getPath('logs'), 'blink-traces');
}

export function saveBlinkTrace(data: Record<string, unknown>): void {
  try {
    mkdirSync(dir(), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const kind = data.manual ? 'manual' : 'auto';
    const file = join(dir(), `${stamp}-${kind}.json`);
    writeFileSync(
      file,
      JSON.stringify({
        version: app.getVersion(),
        savedAt: new Date().toISOString(),
        minPerMinute: settings.get().blink.minPerMinute,
        ...data,
      }),
    );
    const files = readdirSync(dir())
      .filter((f) => f.endsWith('.json'))
      .sort();
    for (const old of files.slice(0, Math.max(0, files.length - KEEP))) {
      rmSync(join(dir(), old), { force: true });
    }
  } catch (error) {
    log.warn('could not save blink trace', error);
  }
}
