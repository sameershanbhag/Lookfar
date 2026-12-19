import { beforeEach, describe, expect, it } from 'vitest';
import { BreakTimer } from '../src/shared/break-timer';
import { BreakSettings, DEFAULT_SETTINGS } from '../src/shared/settings-schema';

let settings: BreakSettings;
let timer: BreakTimer;

/** Runs the timer second by second; returns the second (1-based) a break became due, or null. */
function run(seconds: number, idle = 0): number | null {
  for (let i = 1; i <= seconds; i++) {
    if (timer.tick(1, idle)) return i;
  }
  return null;
}

beforeEach(() => {
  settings = structuredClone(DEFAULT_SETTINGS.breaks);
  timer = new BreakTimer(() => settings);
});

describe('BreakTimer', () => {
  it('fires after 20 minutes at the screen', () => {
    expect(run(20 * 60)).toBe(20 * 60);
  });

  it('counts short idle stretches (reading) as screen time', () => {
    expect(run(20 * 60, 120)).toBe(20 * 60);
  });

  it('starts over after 5 minutes idle', () => {
    run(15 * 60);
    timer.tick(1, 5 * 60);
    expect(timer.elapsed).toBe(0);
    expect(run(19 * 60)).toBeNull();
    expect(run(60)).toBe(60);
  });

  it('does not tick while a break is showing, and restarts after it', () => {
    run(20 * 60);
    timer.startBreak();
    expect(run(600)).toBeNull();
    timer.endBreak();
    expect(timer.secondsUntilBreak()).toBe(20 * 60);
  });

  it('snooze brings the break back after the snooze length', () => {
    run(20 * 60);
    timer.startBreak();
    timer.snooze();
    expect(timer.secondsUntilBreak()).toBe(5 * 60);
    expect(run(5 * 60)).toBe(5 * 60);
  });

  it('a long idle during a snooze cancels it', () => {
    timer.snooze();
    timer.tick(1, 10 * 60);
    expect(timer.state.kind).toBe('working');
  });

  it('pause holds breaks off, then resumes from zero', () => {
    timer.pause(3600);
    expect(timer.secondsUntilBreak()).toBeNull();
    expect(run(3600)).toBeNull();
    expect(timer.state.kind).toBe('working');
    expect(run(20 * 60)).toBe(20 * 60);
  });

  it('uses the current interval setting', () => {
    settings.intervalMinutes = 1;
    expect(run(60)).toBe(60);
  });

  it('does nothing when breaks are off', () => {
    settings.enabled = false;
    expect(run(3 * 3600)).toBeNull();
    expect(timer.secondsUntilBreak()).toBeNull();
  });
});
