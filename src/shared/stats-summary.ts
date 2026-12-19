// Per-day counts from events.jsonl, for the stats window.

export interface StatEventLike {
  ts: string;
  type: string;
  perMinute?: unknown;
}

export interface DaySummary {
  date: string; // YYYY-MM-DD in local time
  breaksShown: number;
  breaksTaken: number;
  breaksSkipped: number;
  breaksSnoozed: number;
  blinkSamples: number;
  blinkPerMinute: number | null; // mean of the day's samples
  nudges: number;
}

export function dayKey(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** The last `days` days up to and including `now`'s day, oldest first. Days with nothing are zero. */
export function summarizeDays(events: StatEventLike[], days: number, now: Date): DaySummary[] {
  const out: DaySummary[] = [];
  const index = new Map<string, DaySummary>();
  const rates = new Map<string, number[]>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const day: DaySummary = {
      date: dayKey(d),
      breaksShown: 0,
      breaksTaken: 0,
      breaksSkipped: 0,
      breaksSnoozed: 0,
      blinkSamples: 0,
      blinkPerMinute: null,
      nudges: 0,
    };
    out.push(day);
    index.set(day.date, day);
  }

  for (const e of events) {
    const t = new Date(e.ts);
    if (Number.isNaN(t.getTime())) continue;
    const day = index.get(dayKey(t));
    if (!day) continue;
    switch (e.type) {
      case 'break_shown':
        day.breaksShown++;
        break;
      case 'break_taken':
        day.breaksTaken++;
        break;
      case 'break_skipped':
        day.breaksSkipped++;
        break;
      case 'break_snoozed':
        day.breaksSnoozed++;
        break;
      case 'blink_nudge':
        day.nudges++;
        break;
      case 'blink_sample':
        if (typeof e.perMinute === 'number' && Number.isFinite(e.perMinute)) {
          day.blinkSamples++;
          const list = rates.get(day.date) ?? [];
          list.push(e.perMinute);
          rates.set(day.date, list);
        }
        break;
    }
  }

  for (const [date, list] of rates) {
    const day = index.get(date)!;
    day.blinkPerMinute = list.reduce((a, b) => a + b, 0) / list.length;
  }
  return out;
}

/** A clean axis maximum (1, 2 or 5 times a power of ten) at or above `value`, never below `floor`. */
export function niceMax(value: number, floor = 4): number {
  const v = Math.max(value, floor);
  const power = 10 ** Math.floor(Math.log10(v));
  for (const step of [1, 2, 5, 10]) {
    if (step * power >= v) return step * power;
  }
  return 10 * power;
}
