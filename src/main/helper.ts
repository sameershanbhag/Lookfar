import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import { Command, encodeRequest, HelperEvent, parseLine } from '../shared/protocol';
import { log } from './log';

export type HelperStatus = 'starting' | 'ok' | 'failed';

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

const RESTART_DELAYS_MS = [1000, 2000, 5000];

/**
 * Runs lookfar-helper as a child process and talks to it over stdin/stdout.
 * Restarts it with backoff if it exits while the app is running, and emits:
 *   'status' (HelperStatus)  - after start, a successful ping, or a failure
 *   'ready'                  - each time a (re)started helper answers its first ping
 *   'event' (HelperEvent)    - unsolicited events from the helper
 */
export class HelperClient extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private stopping = false;
  private restarts = 0;
  private _status: HelperStatus = 'starting';

  constructor(
    private readonly binaryPath: string,
    private readonly appVersion: string,
  ) {
    super();
  }

  get status(): HelperStatus {
    return this._status;
  }

  start(): void {
    this.stopping = false;
    this.spawnChild();
  }

  /** Close stdin so the helper restores the screen and exits on its own. */
  stop(): Promise<void> {
    this.stopping = true;
    const child = this.child;
    if (!child) return Promise.resolve();
    return new Promise((resolve) => {
      const killTimer = setTimeout(() => child.kill('SIGKILL'), 2000);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      child.stdin.end();
    });
  }

  request<T = unknown>(
    cmd: Command | string,
    args: Record<string, unknown> = {},
    timeoutMs = 5000,
  ): Promise<T> {
    const child = this.child;
    if (!child) return Promise.reject(new Error('helper is not running'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`helper timed out on ${cmd}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      child.stdin.write(encodeRequest(id, cmd, args));
    });
  }

  private setStatus(status: HelperStatus): void {
    if (this._status !== status) {
      this._status = status;
      this.emit('status', status);
    }
  }

  private spawnChild(): void {
    this.setStatus('starting');
    log.info('starting helper', this.binaryPath);
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(this.binaryPath, [], {
        env: { ...process.env, LOOKFAR_VERSION: this.appVersion },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      log.error('helper spawn threw', error);
      this.onExit(null, null);
      return;
    }
    this.child = child;

    createInterface({ input: child.stdout }).on('line', (line) => this.onLine(line));
    createInterface({ input: child.stderr }).on('line', (line) => log.info('[helper]', line));
    child.on('error', (error) => log.error('helper process error', error));
    // Writing just as the helper dies fails with EPIPE; without a listener that is an
    // uncaught exception. The pending request still fails, by timeout or on exit.
    child.stdin.on('error', (error) => log.warn('helper stdin error', error));
    child.on('exit', (code, signal) => this.onExit(code, signal));

    this.request('ping')
      .then(() => {
        this.restarts = 0;
        this.setStatus('ok');
        this.emit('ready');
      })
      .catch((error) => {
        // An exit is handled (and restarted) in onExit. A helper that is alive but never answers
        // is killed here so that onExit restarts it too.
        if (this.child !== child) return;
        log.error('helper ping failed; restarting it', error);
        this.setStatus('failed');
        child.kill('SIGKILL');
      });
  }

  private onLine(line: string): void {
    const incoming = parseLine(line);
    if (incoming.kind === 'invalid') {
      log.warn('helper sent invalid line', incoming.reason, line.slice(0, 200));
      return;
    }
    if (incoming.kind === 'event') {
      this.emit('event', incoming.message as HelperEvent);
      return;
    }
    const response = incoming.message;
    const pending = this.pending.get(response.id);
    if (!pending) return;
    this.pending.delete(response.id);
    clearTimeout(pending.timer);
    if (response.ok) pending.resolve(response.result);
    else pending.reject(new Error(response.error));
  }

  private onExit(code: number | null, signal: NodeJS.Signals | null): void {
    log.warn('helper exited', { code, signal });
    this.child = null;
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error('helper exited'));
      this.pending.delete(id);
    }
    if (this.stopping) return;
    this.setStatus('failed');
    const delay = RESTART_DELAYS_MS[Math.min(this.restarts, RESTART_DELAYS_MS.length - 1)];
    this.restarts++;
    setTimeout(() => {
      if (!this.stopping) this.spawnChild();
    }, delay);
  }
}
