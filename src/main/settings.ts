import { app } from 'electron';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeSettings, Settings } from '../shared/settings-schema';
import { log } from './log';

// settings.json in ~/Library/Application Support/Lookfar/. Written atomically on every change.

class SettingsStore extends EventEmitter {
  private current: Settings | null = null;

  private file(): string {
    return join(app.getPath('userData'), 'settings.json');
  }

  get(): Settings {
    if (!this.current) {
      let stored: unknown;
      try {
        stored = JSON.parse(readFileSync(this.file(), 'utf8'));
      } catch {
        stored = undefined;
      }
      this.current = normalizeSettings(stored);
    }
    return this.current;
  }

  update(mutate: (draft: Settings) => void): Settings {
    const draft = structuredClone(this.get());
    mutate(draft);
    this.current = normalizeSettings(draft);
    try {
      mkdirSync(app.getPath('userData'), { recursive: true });
      const tmp = this.file() + '.tmp';
      writeFileSync(tmp, JSON.stringify(this.current, null, 2));
      renameSync(tmp, this.file());
    } catch (error) {
      log.error('could not save settings', error);
    }
    this.emit('change', this.current);
    return this.current;
  }
}

export const settings = new SettingsStore();
