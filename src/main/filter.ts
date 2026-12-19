import { EventEmitter } from 'node:events';
import {
  effectiveFilter,
  FilterTarget,
  IDENTITY,
  interpolate,
  sameTarget,
} from '../shared/filter-logic';
import { HelperClient } from './helper';
import { log } from './log';
import { settings } from './settings';

const STEP_MS = 100;
const MANUAL_RAMP_MS = 300; // slider and menu changes
const SCHEDULE_RAMP_MS = 60_000; // evening on/off

/**
 * Keeps the screen filter in line with the settings and the clock. The helper does the drawing;
 * this decides what to draw and ramps between states so changes are never abrupt.
 */
export class FilterController extends EventEmitter {
  private applied: FilterTarget = IDENTITY;
  private target: FilterTarget = IDENTITY;
  private grayscaleApplied: boolean | null = null;
  private ramp: NodeJS.Timeout | null = null;
  private clock: NodeJS.Timeout | null = null;
  grayscaleAvailable = true;

  constructor(private readonly helper: HelperClient) {
    super();
  }

  start(): void {
    settings.on('change', () => this.update(MANUAL_RAMP_MS));
    // The helper restores normal colors when it exits, so re-send everything after a restart.
    // A helper killed with SIGKILL cannot restore them, so the new one is always told the state.
    this.helper.on('ready', () => {
      this.applied = IDENTITY;
      this.grayscaleApplied = null;
      this.update(MANUAL_RAMP_MS, true);
    });
    this.clock = setInterval(() => this.update(SCHEDULE_RAMP_MS), 30_000);
  }

  stop(): void {
    if (this.clock) clearInterval(this.clock);
    if (this.ramp) clearInterval(this.ramp);
  }

  get current(): FilterTarget {
    return this.target;
  }

  private update(rampMs: number, force = false): void {
    const s = settings.get().filter;
    void this.applyGrayscale(s.grayscale);
    const next = effectiveFilter(s, new Date());
    if (!force && sameTarget(next, this.target)) return;
    this.target = next;
    this.startRamp(rampMs);
  }

  private startRamp(durationMs: number): void {
    if (this.ramp) clearInterval(this.ramp);
    const from = this.applied;
    const to = this.target;
    const steps = Math.max(1, Math.round(durationMs / STEP_MS));
    let i = 0;
    this.ramp = setInterval(() => {
      i++;
      void this.send(interpolate(from, to, i / steps));
      if (i >= steps && this.ramp) {
        clearInterval(this.ramp);
        this.ramp = null;
        this.emit('change');
      }
    }, STEP_MS);
  }

  private async send(t: FilterTarget): Promise<void> {
    if (this.helper.status !== 'ok') return;
    this.applied = t;
    try {
      await this.helper.request('setFilter', { ...t });
    } catch (error) {
      log.warn('setFilter failed', error);
    }
  }

  private async applyGrayscale(on: boolean): Promise<void> {
    if (this.grayscaleApplied === on || this.helper.status !== 'ok') return;
    this.grayscaleApplied = on;
    try {
      const result = await this.helper.request<{ available: boolean; on: boolean }>(
        'setGrayscale',
        { on },
      );
      if (!result.available && this.grayscaleAvailable) {
        this.grayscaleAvailable = false;
        log.warn('grayscale is not available on this macOS version');
        this.emit('change');
      }
    } catch (error) {
      this.grayscaleApplied = null;
      log.warn('setGrayscale failed', error);
    }
  }
}
