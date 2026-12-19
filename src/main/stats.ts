import { app } from 'electron';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { log } from './log';

// events.jsonl in ~/Library/Application Support/Lookfar/: one JSON object per line.

export type EventType =
  | 'break_shown'
  | 'break_taken'
  | 'break_skipped'
  | 'break_snoozed'
  | 'blink_sample'
  | 'blink_sample_away'
  | 'blink_sample_failed'
  | 'blink_nudge';

export interface StatEvent {
  ts: string;
  type: EventType;
  [key: string]: unknown;
}

export const RETENTION_DAYS = 90;

function file(): string {
  return join(app.getPath('userData'), 'events.jsonl');
}

export function appendEvent(type: EventType, data: Record<string, unknown> = {}): void {
  const event: StatEvent = { ts: new Date().toISOString(), type, ...data };
  try {
    mkdirSync(app.getPath('userData'), { recursive: true });
    appendFileSync(file(), JSON.stringify(event) + '\n');
  } catch (error) {
    log.error('could not write event', error);
  }
}

export function readEvents(): StatEvent[] {
  if (!existsSync(file())) return [];
  const events: StatEvent[] = [];
  for (const line of readFileSync(file(), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line);
      if (typeof parsed?.ts === 'string' && typeof parsed?.type === 'string') events.push(parsed);
    } catch {
      // Skip a damaged line rather than losing the file.
    }
  }
  return events;
}

/** Drops events older than RETENTION_DAYS. Called once at launch. */
export function pruneEvents(now = new Date()): void {
  if (!existsSync(file())) return;
  const cutoff = now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const kept = readEvents().filter((e) => Date.parse(e.ts) >= cutoff);
  try {
    // Through a temporary file, so a crash or a full disk cannot cut the history short.
    const tmp = file() + '.tmp';
    writeFileSync(tmp, kept.map((e) => JSON.stringify(e) + '\n').join(''));
    renameSync(tmp, file());
  } catch (error) {
    log.error('could not prune events', error);
  }
}
