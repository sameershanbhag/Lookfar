import { app, BrowserWindow, ipcMain, powerMonitor, screen } from 'electron';
import { EventEmitter } from 'node:events';
import { BreakTimer } from '../shared/break-timer';
import { log } from './log';
import { settings } from './settings';
import { appendEvent } from './stats';
import { createPageWindow } from './windows';

export type BreakAction = 'done' | 'skip' | 'snooze';

/**
 * Runs the 20-20-20 timer and shows the break overlay on every display.
 * Emits 'change' when the menu should refresh and 'break' (true/false) when a break starts/ends.
 */
export class BreakController extends EventEmitter {
  readonly timer = new BreakTimer(() => settings.get().breaks);
  private overlays: BrowserWindow[] = [];
  private interval: NodeJS.Timeout | null = null;
  private lastMinuteShown: number | null = null;
  private safetyTimer: NodeJS.Timeout | null = null;

  start(): void {
    ipcMain.handle('break:action', (_event, action: BreakAction) => this.finish(action));
    powerMonitor.on('lock-screen', () => this.resetFromSystem('lock-screen'));
    powerMonitor.on('suspend', () => this.resetFromSystem('suspend'));
    this.interval = setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.interval) clearInterval(this.interval);
    this.clearSafetyTimer();
    this.closeOverlays();
  }

  private tick(): void {
    const due = this.timer.tick(1, powerMonitor.getSystemIdleTime());
    if (due) this.showBreak('timer');
    const left = this.timer.secondsUntilBreak();
    const minute = left === null ? null : Math.ceil(left / 60);
    if (minute !== this.lastMinuteShown) {
      this.lastMinuteShown = minute;
      this.emit('change');
    }
  }

  private resetFromSystem(reason: string): void {
    if (this.timer.state.kind === 'onBreak') return;
    log.info('break timer reset by', reason);
    this.timer.reset();
    this.emit('change');
  }

  showBreak(source: 'timer' | 'menu'): void {
    if (this.timer.state.kind === 'onBreak') return;
    const s = settings.get().breaks;
    this.timer.startBreak();
    appendEvent('break_shown', { source });
    this.emit('break', true);
    this.emit('change');

    const startedAt = Date.now();
    const query = {
      seconds: String(s.breakSeconds),
      snoozeMinutes: String(s.snoozeMinutes),
      startedAt: String(startedAt),
    };
    const primaryId = screen.getPrimaryDisplay().id;
    for (const display of screen.getAllDisplays()) {
      const win = createPageWindow(
        'overlay',
        {
          ...display.bounds,
          frame: false,
          transparent: true,
          resizable: false,
          movable: false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          skipTaskbar: true,
          hasShadow: false,
          alwaysOnTop: true,
          vibrancy: 'fullscreen-ui',
          visualEffectState: 'active',
          backgroundColor: '#00000000',
        },
        { ...query, primary: display.id === primaryId ? '1' : '0' },
      );
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.once('ready-to-show', () => {
        win.showInactive();
        if (display.id === primaryId) {
          app.focus({ steal: true });
          win.focus();
        }
      });
      this.overlays.push(win);
    }
    // Safety net: never leave an overlay up if the page fails to report back. Cleared when this
    // break ends, so it can never close a later one.
    this.safetyTimer = setTimeout(
      () => {
        this.safetyTimer = null;
        log.warn('break overlay did not report back; closing');
        this.finish('done');
      },
      (s.breakSeconds + 30) * 1000,
    );
  }

  private clearSafetyTimer(): void {
    if (this.safetyTimer) clearTimeout(this.safetyTimer);
    this.safetyTimer = null;
  }

  finish(action: BreakAction): void {
    if (this.timer.state.kind !== 'onBreak') return;
    this.clearSafetyTimer();
    this.closeOverlays();
    if (action === 'snooze') {
      this.timer.snooze();
      appendEvent('break_snoozed');
    } else {
      this.timer.endBreak();
      appendEvent(action === 'done' ? 'break_taken' : 'break_skipped');
    }
    log.info('break ended', action);
    this.emit('break', false);
    this.emit('change');
  }

  pause(seconds: number): void {
    this.timer.pause(seconds);
    this.emit('change');
  }

  resume(): void {
    this.timer.reset();
    this.emit('change');
  }

  private closeOverlays(): void {
    for (const win of this.overlays) if (!win.isDestroyed()) win.destroy();
    this.overlays = [];
  }

  /** Short text for the menu. */
  statusLabel(): string {
    if (!settings.get().breaks.enabled) return 'Breaks are off';
    const state = this.timer.state;
    if (state.kind === 'onBreak') return 'On a break';
    if (state.kind === 'paused')
      return `Breaks paused (${Math.ceil(state.remaining / 60)} min left)`;
    const left = this.timer.secondsUntilBreak() ?? 0;
    const minutes = Math.ceil(left / 60);
    const prefix = state.kind === 'snoozed' ? 'Snoozed: break in' : 'Next break in';
    return `${prefix} ${minutes} min`;
  }
}
