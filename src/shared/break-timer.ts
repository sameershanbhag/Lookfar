import type { BreakSettings } from './settings-schema';

// The 20-20-20 timer as a pure state machine. The main process calls tick() once a second
// with the system idle time; tests drive it directly.

export type BreakState =
  | { kind: 'working' } // counting toward the next break
  | { kind: 'snoozed'; remaining: number } // seconds until the snoozed break returns
  | { kind: 'onBreak' } // overlay is showing
  | { kind: 'paused'; remaining: number }; // user paused breaks for a while

export class BreakTimer {
  /** Seconds at the screen since the last break (idle time under the reset threshold counts). */
  elapsed = 0;
  state: BreakState = { kind: 'working' };

  constructor(private readonly settings: () => BreakSettings) {}

  /** Advances the clock. Returns true when a break should start now. */
  tick(dtSeconds: number, idleSeconds: number): boolean {
    const s = this.settings();
    if (!s.enabled || this.state.kind === 'onBreak') return false;

    if (this.state.kind === 'paused') {
      this.state.remaining -= dtSeconds;
      if (this.state.remaining <= 0) this.reset();
      return false;
    }

    // A long enough idle stretch is a rest: start over.
    if (idleSeconds >= s.idleResetMinutes * 60) {
      this.reset();
      return false;
    }

    this.elapsed += dtSeconds;

    if (this.state.kind === 'snoozed') {
      this.state.remaining -= dtSeconds;
      return this.state.remaining <= 0;
    }
    return this.elapsed >= s.intervalMinutes * 60;
  }

  /** Seconds until the next break, or null when breaks are off or paused. */
  secondsUntilBreak(): number | null {
    const s = this.settings();
    if (!s.enabled) return null;
    switch (this.state.kind) {
      case 'working':
        return Math.max(0, s.intervalMinutes * 60 - this.elapsed);
      case 'snoozed':
        return Math.max(0, this.state.remaining);
      case 'onBreak':
        return 0;
      case 'paused':
        return null;
    }
  }

  startBreak(): void {
    this.state = { kind: 'onBreak' };
  }

  /** The break ended (taken or skipped): count from zero again. */
  endBreak(): void {
    this.reset();
  }

  snooze(): void {
    this.state = { kind: 'snoozed', remaining: this.settings().snoozeMinutes * 60 };
  }

  pause(seconds: number): void {
    this.elapsed = 0;
    this.state = { kind: 'paused', remaining: seconds };
  }

  /** Screen locked, Mac slept, long idle, or resumed from a pause. */
  reset(): void {
    this.elapsed = 0;
    this.state = { kind: 'working' };
  }
}
