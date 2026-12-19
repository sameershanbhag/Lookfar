import { describe, expect, it } from 'vitest';
import { dayKey, niceMax, summarizeDays } from '../src/shared/stats-summary';

const now = new Date(2026, 11, 18, 15, 0);
const at = (daysAgo: number, hour = 10) => new Date(2026, 11, 18 - daysAgo, hour, 0).toISOString();

describe('summarizeDays', () => {
  it('returns one entry per day, oldest first, including empty days', () => {
    const days = summarizeDays([], 7, now);
    expect(days.map((d) => d.date)).toEqual([
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
    ]);
    expect(days[6]).toMatchObject({ breaksShown: 0, blinkPerMinute: null });
  });

  it('counts break events per local day', () => {
    const days = summarizeDays(
      [
        { ts: at(0), type: 'break_shown' },
        { ts: at(0), type: 'break_taken' },
        { ts: at(0, 11), type: 'break_shown' },
        { ts: at(0, 11), type: 'break_skipped' },
        { ts: at(1), type: 'break_shown' },
        { ts: at(1), type: 'break_snoozed' },
        { ts: at(30), type: 'break_taken' }, // outside the window
        { ts: 'garbage', type: 'break_taken' },
      ],
      7,
      now,
    );
    expect(days[6]).toMatchObject({ breaksShown: 2, breaksTaken: 1, breaksSkipped: 1 });
    expect(days[5]).toMatchObject({ breaksShown: 1, breaksSnoozed: 1, breaksTaken: 0 });
  });

  it('averages blink rates and counts nudges', () => {
    const days = summarizeDays(
      [
        { ts: at(0), type: 'blink_sample', perMinute: 12 },
        { ts: at(0), type: 'blink_sample', perMinute: 6 },
        { ts: at(0), type: 'blink_sample', perMinute: 'x' },
        { ts: at(0), type: 'blink_sample_away' },
        { ts: at(0), type: 'blink_nudge' },
      ],
      7,
      now,
    );
    expect(days[6].blinkSamples).toBe(2);
    expect(days[6].blinkPerMinute).toBe(9);
    expect(days[6].nudges).toBe(1);
  });

  it('formats local day keys', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('niceMax', () => {
  it('rounds up to 1, 2 or 5 times a power of ten', () => {
    expect(niceMax(0)).toBe(5);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(13)).toBe(20);
    expect(niceMax(21)).toBe(50);
    expect(niceMax(50)).toBe(50);
    expect(niceMax(3, 0)).toBe(5);
  });
});
