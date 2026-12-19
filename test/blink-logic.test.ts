import { describe, expect, it } from 'vitest';
import { evaluateSample } from '../src/shared/blink-logic';

describe('evaluateSample', () => {
  it('skips samples where the face was mostly missing', () => {
    expect(evaluateSample({ blinks: 2, seconds: 30, frames: 900, faceFrames: 300 }, 10).kind).toBe(
      'away',
    );
    expect(evaluateSample({ blinks: 0, seconds: 30, frames: 0, faceFrames: 0 }, 10).kind).toBe(
      'away',
    );
  });

  it('computes blinks per minute over the time the face was visible', () => {
    // 6 blinks in 30 s with a face in every frame = 12 per minute.
    const ok = evaluateSample({ blinks: 6, seconds: 30, frames: 900, faceFrames: 900 }, 10);
    expect(ok).toMatchObject({ kind: 'ok', perMinute: 12 });

    // 3 blinks with the face visible for 15 of 30 s is also 12 per minute.
    const half = evaluateSample({ blinks: 3, seconds: 30, frames: 900, faceFrames: 450 }, 10);
    expect(half).toMatchObject({ kind: 'ok', perMinute: 12 });
  });

  it('nudges below the threshold', () => {
    const low = evaluateSample({ blinks: 2, seconds: 30, frames: 900, faceFrames: 900 }, 10);
    expect(low).toMatchObject({ kind: 'nudge', perMinute: 4 });
  });
});
