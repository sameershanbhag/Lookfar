// Settings keys and defaults. Stored as settings.json in the app's userData folder.
// Defaults are the blueprint's decisions D27 to D32; every value can be changed in Settings.

export interface BreakSettings {
  enabled: boolean;
  intervalMinutes: number;
  breakSeconds: number;
  snoozeMinutes: number;
  idleResetMinutes: number;
}

export interface BlinkSettings {
  enabled: boolean;
  everyMinutes: number;
  sampleSeconds: number;
  minPerMinute: number;
}

export interface FilterSettings {
  warmth: number; // 0 (off) .. 1 (warmest)
  dim: number; // 0 (none) .. 1 (darkest allowed)
  lowContrast: boolean;
  grayscale: boolean;
  scheduleEnabled: boolean;
  scheduleOn: string; // "HH:MM"
  scheduleOff: string; // "HH:MM"
  scheduledWarmth: number;
}

/** Whether the external monitor took a DDC brightness write, as the user saw it. */
export type DdcStatus = 'untested' | 'works' | 'unavailable';

export interface MonitorSettings {
  ddc: DdcStatus;
  brightness: number; // 0..100, the last value Lookfar set (most monitors cannot be read back)
}

export interface Settings {
  breaks: BreakSettings;
  blink: BlinkSettings;
  filter: FilterSettings;
  monitor: MonitorSettings;
  openAtLogin: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  breaks: {
    enabled: true,
    intervalMinutes: 20,
    breakSeconds: 20,
    snoozeMinutes: 5,
    idleResetMinutes: 5,
  },
  blink: {
    enabled: true,
    everyMinutes: 10,
    sampleSeconds: 30,
    minPerMinute: 10,
  },
  filter: {
    warmth: 0,
    dim: 0,
    lowContrast: false,
    grayscale: false,
    scheduleEnabled: true,
    scheduleOn: '19:00',
    scheduleOff: '07:00',
    scheduledWarmth: 0.6,
  },
  monitor: {
    ddc: 'untested',
    brightness: 70,
  },
  openAtLogin: false,
};

const LIMITS: Record<string, [number, number]> = {
  'breaks.intervalMinutes': [1, 120],
  'breaks.breakSeconds': [5, 300],
  'breaks.snoozeMinutes': [1, 60],
  'breaks.idleResetMinutes': [1, 60],
  'blink.everyMinutes': [1, 120],
  'blink.sampleSeconds': [5, 120],
  'blink.minPerMinute': [0, 60],
  'filter.warmth': [0, 1],
  'filter.dim': [0, 1],
  'filter.scheduledWarmth': [0, 1],
  'monitor.brightness': [0, 100],
};

const CHOICES: Record<string, readonly string[]> = {
  'monitor.ddc': ['untested', 'works', 'unavailable'],
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** True for "group.key" or a top-level setting such as "openAtLogin" that exists in the defaults. */
export function isSettingsPath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const parts = path.split('.');
  if (parts.length > 2) return false;
  const [group, key] = parts;
  const defaults = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
  if (!Object.hasOwn(defaults, group)) return false;
  const value = defaults[group];
  const isGroup = typeof value === 'object' && value !== null;
  if (key === undefined) return !isGroup;
  return isGroup && Object.hasOwn(value, key);
}

/**
 * Merges a stored (possibly old, partial or hand-edited) settings object onto the defaults.
 * Unknown keys are dropped, wrong types fall back to the default, numbers are clamped.
 */
export function normalizeSettings(stored: unknown): Settings {
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Record<
    string,
    Record<string, unknown>
  >;
  if (typeof stored !== 'object' || stored === null) return out as unknown as Settings;
  const input = stored as Record<string, unknown>;

  for (const [group, defaults] of Object.entries(out)) {
    if (typeof defaults !== 'object' || defaults === null) {
      if (typeof input[group] === typeof defaults)
        (out as Record<string, unknown>)[group] = input[group];
      continue;
    }
    const given = input[group];
    if (typeof given !== 'object' || given === null) continue;
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = (given as Record<string, unknown>)[key];
      if (typeof value !== typeof fallback) continue;
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) continue;
        const [min, max] = LIMITS[`${group}.${key}`] ?? [-Infinity, Infinity];
        defaults[key] = Math.min(max, Math.max(min, value));
      } else if (typeof value === 'string') {
        const choices = CHOICES[`${group}.${key}`];
        if (choices ? choices.includes(value) : TIME.test(value)) defaults[key] = value;
      } else {
        defaults[key] = value;
      }
    }
  }
  return out as unknown as Settings;
}
