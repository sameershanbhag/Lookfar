import { BrowserWindow, dialog, powerMonitor, screen, systemPreferences } from 'electron';
import { BlinkSampleResult, evaluateSample } from '../shared/blink-logic';
import { HelperClient } from './helper';
import { log } from './log';
import { settings } from './settings';
import { appendEvent } from './stats';
import { saveBlinkTrace } from './traces';
import { createPageWindow } from './windows';

const TICK_MS = 60 * 1000;

type CameraState = 'unknown' | 'granted' | 'denied';

/**
 * Every `blink.everyMinutes` minutes of active use, asks the helper for a camera blink sample
 * and shows a short nudge if the rate is below `blink.minPerMinute`.
 */
export class BlinkScheduler {
  private activeMinutes = 0;
  private timer: NodeJS.Timeout | null = null;
  private sampling = false;
  private paused = false;
  private nudge: BrowserWindow | null = null;
  private lastCameraState: CameraState | null = null;

  constructor(
    private readonly helper: HelperClient,
    private readonly changed: () => void,
  ) {}

  start(): void {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.lastCameraState = this.cameraState;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.nudge?.destroy();
  }

  /** Paused while a break overlay is up: the person is looking away anyway. */
  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  get busy(): boolean {
    return this.sampling;
  }

  /** Read live, so the menu is right after camera access is changed in System Settings. */
  get cameraState(): CameraState {
    const status = systemPreferences.getMediaAccessStatus('camera');
    if (status === 'granted') return 'granted';
    if (status === 'denied' || status === 'restricted') return 'denied';
    return 'unknown';
  }

  private async ensureCamera(): Promise<boolean> {
    if (this.cameraState === 'granted') return true;
    const granted = await systemPreferences.askForMediaAccess('camera');
    this.changed();
    return granted;
  }

  private tick(): void {
    const camera = this.cameraState;
    if (camera !== this.lastCameraState) {
      this.lastCameraState = camera;
      this.changed();
    }
    const s = settings.get().blink;
    if (!s.enabled || this.paused || this.sampling) return;
    // The break timer's rule for screen time: a pause in typing shorter than the break reset
    // (reading, watching) still counts. Those are the minutes people blink least.
    if (powerMonitor.getSystemIdleTime() >= settings.get().breaks.idleResetMinutes * 60) return;
    this.activeMinutes++;
    if (this.activeMinutes < s.everyMinutes) return;
    this.activeMinutes = 0;
    void this.sample(s.sampleSeconds, false);
  }

  /** Runs one sample. `manual` shows the result in a dialog (used for the accuracy check). */
  async sample(seconds: number, manual: boolean): Promise<void> {
    if (this.sampling) return;
    if (!(await this.ensureCamera())) {
      log.warn('camera access denied; blink check skipped');
      if (manual) {
        void dialog.showMessageBox({
          type: 'warning',
          message: 'Lookfar does not have camera access.',
          detail: 'Allow it in System Settings → Privacy & Security → Camera, then try again.',
        });
      }
      return;
    }
    this.sampling = true;
    this.changed();
    try {
      const { trace, blinkTimes, ...result } = await this.helper.request<BlinkSampleResult>(
        'sampleBlinks',
        { seconds, trace: true },
        (seconds + 15) * 1000,
      );
      const decision = evaluateSample(result, settings.get().blink.minPerMinute);
      log.info('blink sample', result, decision);
      if (trace) saveBlinkTrace({ result: { ...result, blinkTimes }, decision, manual, trace });
      if (decision.kind === 'away') {
        appendEvent('blink_sample_away', { ...result, faceRatio: decision.faceRatio });
      } else {
        appendEvent('blink_sample', { ...result, perMinute: decision.perMinute, manual });
        if (decision.kind === 'nudge' && !manual) {
          appendEvent('blink_nudge', { perMinute: decision.perMinute });
          this.showNudge();
        }
      }
      if (manual) {
        const detail =
          decision.kind === 'away'
            ? `A face was visible in only ${Math.round(decision.faceRatio * 100)}% of frames, so this sample would be skipped.`
            : `${Math.round(decision.perMinute)} blinks per minute while your face was visible (${Math.round(decision.faceRatio * 100)}% of frames).`;
        void dialog.showMessageBox({
          message: `Lookfar counted ${result.blinks} blinks in ${Math.round(result.seconds)} seconds.`,
          detail,
        });
      }
    } catch (error) {
      log.error('blink sample failed', error);
      appendEvent('blink_sample_failed', { error: String(error) });
      if (manual) {
        void dialog.showMessageBox({
          type: 'warning',
          message: 'Blink check failed.',
          detail: String(error),
        });
      }
    } finally {
      this.sampling = false;
      this.changed();
    }
  }

  showNudge(): void {
    this.nudge?.destroy();
    const { workArea } = screen.getPrimaryDisplay();
    const width = 280;
    const height = 72;
    const win = createPageWindow('nudge', {
      x: workArea.x + workArea.width - width - 16,
      y: workArea.y + 12,
      width,
      height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
    });
    win.setAlwaysOnTop(true, 'floating');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setIgnoreMouseEvents(true);
    const close = () => {
      if (!win.isDestroyed()) win.destroy();
    };
    // The page's fade lasts 4 s from when it appears, so the clock starts when it is shown.
    win.once('ready-to-show', () => {
      win.showInactive();
      setTimeout(close, 4200);
    });
    setTimeout(close, 10_000); // in case the page never loads
    this.nudge = win;
  }
}
