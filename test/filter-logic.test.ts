import { describe, expect, it } from 'vitest';
import {
  effectiveFilter,
  IDENTITY,
  inSchedule,
  interpolate,
  sameTarget,
} from '../src/shared/filter-logic';
import { DEFAULT_SETTINGS, FilterSettings } from '../src/shared/settings-schema';

const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2026, 11, 18, h, m);
};

describe('inSchedule', () => {
  it('wraps past midnight', () => {
    expect(inSchedule('19:00', '07:00', at('18:59'))).toBe(false);
    expect(inSchedule('19:00', '07:00', at('19:00'))).toBe(true);
    expect(inSchedule('19:00', '07:00', at('23:30'))).toBe(true);
    expect(inSchedule('19:00', '07:00', at('03:00'))).toBe(true);
    expect(inSchedule('19:00', '07:00', at('07:00'))).toBe(false);
    expect(inSchedule('19:00', '07:00', at('12:00'))).toBe(false);
  });

  it('handles a same-day window', () => {
    expect(inSchedule('13:00', '14:00', at('13:30'))).toBe(true);
    expect(inSchedule('13:00', '14:00', at('14:00'))).toBe(false);
  });

  it('an empty window is never on', () => {
    expect(inSchedule('10:00', '10:00', at('10:00'))).toBe(false);
  });
});

describe('effectiveFilter', () => {
  const base: FilterSettings = { ...DEFAULT_SETTINGS.filter };

  it('is the identity by day with default settings', () => {
    expect(sameTarget(effectiveFilter(base, at('12:00')), IDENTITY)).toBe(true);
  });

  it('warms up in the evening', () => {
    expect(effectiveFilter(base, at('21:00')).warmth).toBe(0.6);
  });

  it('never lowers a warmer manual setting', () => {
    expect(effectiveFilter({ ...base, warmth: 0.8 }, at('21:00')).warmth).toBe(0.8);
  });

  it('ignores the schedule when it is off', () => {
    expect(effectiveFilter({ ...base, scheduleEnabled: false }, at('21:00')).warmth).toBe(0);
  });

  it('passes dim and low contrast through', () => {
    const t = effectiveFilter({ ...base, dim: 0.3, lowContrast: true }, at('12:00'));
    expect(t).toEqual({ warmth: 0, dim: 0.3, lowContrast: true });
  });
});

describe('interpolate', () => {
  it('steps linearly and switches low contrast at the end', () => {
    const to = { warmth: 0.6, dim: 0.2, lowContrast: true };
    const half = interpolate(IDENTITY, to, 0.5);
    expect(half.warmth).toBeCloseTo(0.3);
    expect(half.dim).toBeCloseTo(0.1);
    expect(half.lowContrast).toBe(false);
    expect(interpolate(IDENTITY, to, 1)).toEqual(to);
  });
});
