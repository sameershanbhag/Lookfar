import { app } from 'electron';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Plain append-only log at ~/Library/Logs/Lookfar/main.log, plus the console in dev.
let logFile: string | null = null;

function file(): string {
  if (!logFile) {
    const dir = app.getPath('logs');
    mkdirSync(dir, { recursive: true });
    logFile = join(dir, 'main.log');
  }
  return logFile;
}

function write(level: string, parts: unknown[]): void {
  const text = parts
    .map((p) =>
      p instanceof Error ? (p.stack ?? p.message) : typeof p === 'string' ? p : JSON.stringify(p),
    )
    .join(' ');
  const line = `${new Date().toISOString()} ${level} ${text}\n`;
  if (!app.isPackaged) process.stdout.write(line);
  try {
    appendFileSync(file(), line);
  } catch {
    // Logging must never crash the app.
  }
}

export const log = {
  info: (...parts: unknown[]) => write('INFO', parts),
  warn: (...parts: unknown[]) => write('WARN', parts),
  error: (...parts: unknown[]) => write('ERROR', parts),
  debug: (...parts: unknown[]) => write('DEBUG', parts),
};
