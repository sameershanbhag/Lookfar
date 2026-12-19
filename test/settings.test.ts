import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, isSettingsPath, normalizeSettings } from '../src/shared/settings-schema';

describe('normalizeSettings', () => {
  it('returns the defaults for nothing or junk', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid values and fills in missing ones', () => {
    const s = normalizeSettings({ breaks: { intervalMinutes: 30 }, openAtLogin: true });
    expect(s.breaks.intervalMinutes).toBe(30);
    expect(s.breaks.breakSeconds).toBe(20);
    expect(s.blink).toEqual(DEFAULT_SETTINGS.blink);
    expect(s.openAtLogin).toBe(true);
  });

  it('clamps numbers and rejects wrong types and bad times', () => {
    const s = normalizeSettings({
      breaks: { intervalMinutes: 0, breakSeconds: '20' },
      filter: { warmth: 4, scheduleOn: '25:00', scheduleOff: '06:30' },
      blink: { everyMinutes: Number.NaN },
    });
    expect(s.breaks.intervalMinutes).toBe(1);
    expect(s.breaks.breakSeconds).toBe(20);
    expect(s.filter.warmth).toBe(1);
    expect(s.filter.scheduleOn).toBe('19:00');
    expect(s.filter.scheduleOff).toBe('06:30');
    expect(s.blink.everyMinutes).toBe(10);
  });

  it('accepts only known DDC states', () => {
    expect(normalizeSettings({ monitor: { ddc: 'works' } }).monitor.ddc).toBe('works');
    expect(normalizeSettings({ monitor: { ddc: '19:00' } }).monitor.ddc).toBe('untested');
    expect(normalizeSettings({ monitor: { brightness: 140 } }).monitor.brightness).toBe(100);
  });

  it('does not share objects with the defaults', () => {
    const s = normalizeSettings({});
    s.breaks.intervalMinutes = 99;
    expect(DEFAULT_SETTINGS.breaks.intervalMinutes).toBe(20);
  });
});

describe('isSettingsPath', () => {
  it('accepts settings that exist', () => {
    expect(isSettingsPath('filter.warmth')).toBe(true);
    expect(isSettingsPath('monitor.ddc')).toBe(true);
    expect(isSettingsPath('openAtLogin')).toBe(true);
  });

  it('rejects anything else, including object internals', () => {
    for (const path of [
      'filter',
      'filter.nope',
      'nope.warmth',
      'filter.warmth.x',
      '__proto__',
      'constructor',
      'constructor.prototype',
      'filter.constructor',
      'filter.__proto__',
      'toString',
      '',
      42,
      null,
    ]) {
      expect(isSettingsPath(path), String(path)).toBe(false);
    }
  });

  it('accepts every input in the settings window', () => {
    const html = readFileSync(new URL('../src/renderer/settings.html', import.meta.url), 'utf8');
    const paths = [...html.matchAll(/data-path="([^"]+)"/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(10);
    for (const path of paths) expect(isSettingsPath(path), path).toBe(true);
  });
});
