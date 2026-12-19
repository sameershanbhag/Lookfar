import type { FilterSettings } from './settings-schema';

// What the screen should look like right now, from the settings and the clock.

export interface FilterTarget {
  warmth: number;
  dim: number;
  lowContrast: boolean;
}

export const IDENTITY: FilterTarget = { warmth: 0, dim: 0, lowContrast: false };

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** True when `now` falls in [on, off), wrapping past midnight when off is earlier than on. */
export function inSchedule(on: string, off: string, now: Date): boolean {
  const start = minutesOf(on);
  const end = minutesOf(off);
  const t = now.getHours() * 60 + now.getMinutes();
  if (start === end) return false;
  return start < end ? t >= start && t < end : t >= start || t < end;
}

/** The evening schedule raises warmth to at least scheduledWarmth; it never lowers it. */
export function effectiveFilter(s: FilterSettings, now: Date): FilterTarget {
  const scheduled = s.scheduleEnabled && inSchedule(s.scheduleOn, s.scheduleOff, now);
  return {
    warmth: scheduled ? Math.max(s.warmth, s.scheduledWarmth) : s.warmth,
    dim: s.dim,
    lowContrast: s.lowContrast,
  };
}

export function sameTarget(a: FilterTarget, b: FilterTarget): boolean {
  return (
    Math.abs(a.warmth - b.warmth) < 1e-3 &&
    Math.abs(a.dim - b.dim) < 1e-3 &&
    a.lowContrast === b.lowContrast
  );
}

/** Linear step from `from` toward `to`; t in 0..1. lowContrast switches at the end. */
export function interpolate(from: FilterTarget, to: FilterTarget, t: number): FilterTarget {
  const k = Math.min(1, Math.max(0, t));
  return {
    warmth: from.warmth + (to.warmth - from.warmth) * k,
    dim: from.dim + (to.dim - from.dim) * k,
    lowContrast: k >= 1 ? to.lowContrast : from.lowContrast,
  };
}
