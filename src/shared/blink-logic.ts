// Turns one helper blink sample into a decision. Pure, so it is unit-tested.

export interface BlinkSampleResult {
  blinks: number;
  seconds: number;
  frames: number;
  faceFrames: number;
  droppedFrames?: number;
  blinkTimes?: number[];
  /** Per-frame eye openness (numbers only), present when the sample was asked for a trace. */
  trace?: { t: number[]; o: (number | null)[]; ms: number[] };
}

export type BlinkDecision =
  | { kind: 'away'; faceRatio: number }
  | { kind: 'ok'; perMinute: number; faceRatio: number }
  | { kind: 'nudge'; perMinute: number; faceRatio: number };

/** Below this share of frames with a face, the person was away or turned; skip the sample. */
export const MIN_FACE_RATIO = 0.5;

export function evaluateSample(sample: BlinkSampleResult, minPerMinute: number): BlinkDecision {
  const faceRatio = sample.frames > 0 ? sample.faceFrames / sample.frames : 0;
  if (faceRatio < MIN_FACE_RATIO || sample.seconds <= 0) return { kind: 'away', faceRatio };
  const faceSeconds = sample.seconds * faceRatio;
  const perMinute = (sample.blinks / faceSeconds) * 60;
  return perMinute < minPerMinute
    ? { kind: 'nudge', perMinute, faceRatio }
    : { kind: 'ok', perMinute, faceRatio };
}
