import { dialog } from 'electron';
import { EventEmitter } from 'node:events';
import { HelperClient } from './helper';
import { log } from './log';
import { settings } from './settings';

interface SetResult {
  value: number;
  displays: number;
  sent: boolean;
  results: string[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The external monitor's own backlight over DDC/CI. Many monitors accept writes but never answer
 * reads, so Lookfar keeps the last value it set, and asks the user once whether a write worked
 * (they can see the monitor; the app cannot). When it does not, the software dim from the screen
 * filter is the fallback.
 */
export class MonitorBrightness extends EventEmitter {
  private writing = false;
  private pending: number | null = null;
  testing = false;

  constructor(private readonly helper: HelperClient) {
    super();
  }

  start(): void {
    // Re-assert the stored level after the helper (re)starts, in case the monitor was reset.
    this.helper.on('ready', () => {
      const m = settings.get().monitor;
      if (m.ddc === 'works') this.set(m.brightness);
    });
  }

  /** Sets the level, coalescing rapid changes so the monitor sees at most one write at a time. */
  set(value: number): void {
    this.pending = Math.round(Math.min(100, Math.max(0, value)));
    if (!this.writing) void this.drain();
  }

  private async drain(): Promise<void> {
    this.writing = true;
    while (this.pending !== null) {
      const value = this.pending;
      this.pending = null;
      try {
        const result = await this.helper.request<SetResult>('ddcSetBrightness', { value }, 5000);
        if (!result.sent) log.warn('DDC write not sent', result);
      } catch (error) {
        log.warn('DDC write failed', error);
      }
      await sleep(120);
    }
    this.writing = false;
  }

  private async write(value: number): Promise<SetResult | null> {
    try {
      return await this.helper.request<SetResult>('ddcSetBrightness', { value }, 5000);
    } catch (error) {
      log.warn('DDC write failed', error);
      return null;
    }
  }

  private async read(): Promise<number | null> {
    try {
      const r = await this.helper.request<{ value: number; max: number }>(
        'ddcGetBrightness',
        {},
        5000,
      );
      return Math.round((r.value / r.max) * 100);
    } catch (error) {
      log.info('DDC read failed', String(error));
      return null;
    }
  }

  /** Guided write test: change the level twice and ask the user what they saw. */
  async runTest(): Promise<void> {
    if (this.testing || this.helper.status !== 'ok') return;
    const intro = await dialog.showMessageBox({
      message: 'Test monitor brightness control',
      detail:
        'Lookfar will set your monitor’s own brightness to 20%, then to 80%, and then ask what you saw. ' +
        'Many monitors cannot report their brightness, so note the current value in the monitor’s menu first ' +
        'if you want to return to it exactly. If nothing changes, check that DDC/CI is on in the monitor’s menu.',
      buttons: ['Start', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    });
    if (intro.response !== 0) return;

    this.testing = true;
    this.emit('change');
    try {
      const before = await this.read();
      const low = await this.write(20);
      if (!low || low.displays === 0) {
        settings.update((d) => void (d.monitor.ddc = 'unavailable'));
        await dialog.showMessageBox({
          type: 'warning',
          message: 'No external monitor answered.',
          detail:
            'Hardware brightness isn’t available on this display. The Dim Screen setting still works.',
        });
        return;
      }
      await sleep(2500);
      await this.write(80);
      await sleep(2500);

      const answer = await dialog.showMessageBox({
        message: 'Did your monitor get darker, then brighter?',
        detail: `Lookfar sent the change to ${low.displays} external display${low.displays === 1 ? '' : 's'} (${low.results.join(', ')}).`,
        buttons: ['Yes, it changed', 'No, nothing changed'],
        defaultId: 0,
        cancelId: 1,
      });
      const works = answer.response === 0;
      const level = before ?? 80;
      if (before !== null) await this.write(before);
      settings.update((d) => {
        d.monitor.ddc = works ? 'works' : 'unavailable';
        d.monitor.brightness = level;
      });
      log.info('DDC test', { works, before, results: low.results });
      if (works) {
        await dialog.showMessageBox({
          message: 'Monitor brightness control is on.',
          detail:
            before === null
              ? 'Your monitor is now at 80%. Pick a level under Monitor Brightness in the Lookfar menu.'
              : `Your monitor is back at ${before}%. Change it under Monitor Brightness in the Lookfar menu.`,
        });
      } else {
        await dialog.showMessageBox({
          message: 'Hardware brightness isn’t available on this display.',
          detail:
            'Dim Screen in the Lookfar menu dims the picture instead. If your monitor has a DDC/CI setting, turn it on and test again.',
        });
      }
    } finally {
      this.testing = false;
      this.emit('change');
    }
  }
}
