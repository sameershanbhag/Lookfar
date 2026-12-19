import CoreGraphics
import Foundation
import Testing
@testable import LookfarCore

/// A blink: the lid closes over `close` seconds to `depth` (1 = fully shut), stays
/// `hold` seconds, and reopens over `reopen` seconds.
private struct Blink {
    var at: Double
    var depth: Double = 0.75
    var close: Double = 0.08
    var hold: Double = 0.04
    var reopen: Double = 0.14
    var length: Double { close + hold + reopen }

    func factor(at t: Double) -> Double {
        let x = t - at
        guard x >= 0, x < length else { return 1 }
        if x < close { return 1 - depth * (x / close) }
        if x < close + hold { return 1 - depth }
        return 1 - depth * (1 - (x - close - hold) / reopen)
    }
}

/// Deterministic jitter so the tests never flake.
private struct SeededRandom: RandomNumberGenerator {
    var state: UInt64
    mutating func next() -> UInt64 {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return state
    }
}

private func stream(seconds: Double, fps: Double = 30, open: Double = 0.32, blinks: [Blink] = [],
                    jitter: Double = 0, drift: ((Double) -> Double)? = nil, seed: UInt64 = 7) -> [(Double, Double)] {
    var rng = SeededRandom(state: seed)
    return (0..<Int(seconds * fps)).map { i in
        let t = Double(i) / fps
        let lid = blinks.reduce(1.0) { min($0, $1.factor(at: t)) }
        let noise = jitter == 0 ? 0 : Double.random(in: -jitter...jitter, using: &rng)
        let base = open * (drift?(t) ?? 1)
        return (t, base * lid * (1 + noise))
    }
}

private func count(_ samples: [(Double, Double)]) -> Int {
    var counter = BlinkCounter()
    for (t, v) in samples { counter.add(openness: v, at: t) }
    return counter.blinks
}

private func everyFew(_ n: Int, gap: Double = 2.3, _ make: (Double) -> Blink = { Blink(at: $0) }) -> [Blink] {
    (1...n).map { make(Double($0) * gap) }
}

@Test func countsFullBlinks() {
    #expect(count(stream(seconds: 30, blinks: everyFew(12))) == 12)
}

@Test func countsFullBlinksAtFifteenFramesPerSecond() {
    #expect(count(stream(seconds: 30, fps: 15, blinks: everyFew(12))) == 12)
}

@Test func countsPartialBlinks() {
    // The lid comes only a third of the way down, as in many blinks while reading.
    let partial = everyFew(10, gap: 2.7) { Blink(at: $0, depth: 0.33) }
    #expect(count(stream(seconds: 30, fps: 15, blinks: partial, jitter: 0.03)) == 10)
}

@Test func aFixedThirtyFivePercentDipThresholdMissesPartialBlinks() {
    // Why minDepth is 0.18: v0.0.2 needed the eye to fall below 65% of normal and counted
    // 1 blink in 30 seconds of reading. A counter that strict misses every blink here.
    let partial = everyFew(10, gap: 2.7) { Blink(at: $0, depth: 0.33) }
    var strict = BlinkCounter(minDepth: 0.35, noiseFactor: 0)
    for (t, v) in stream(seconds: 30, fps: 15, blinks: partial, jitter: 0.03) { strict.add(openness: v, at: t) }
    #expect(strict.blinks == 0)
}

@Test func countsFastBlinksSeenInOneOrTwoFrames() {
    let fast = everyFew(10, gap: 2.9) { Blink(at: $0 + 0.01, depth: 0.6, close: 0.05, hold: 0, reopen: 0.08) }
    #expect(count(stream(seconds: 32, fps: 15, blinks: fast)) == 10)
}

@Test func countsAStressTestOfManyBlinks() {
    let many = everyFew(40, gap: 1.45)
    #expect(count(stream(seconds: 60, fps: 15, blinks: many, jitter: 0.03)) == 40)
}

@Test func ignoresLongClosures() {
    // Eyes shut for a full second (looking down, resting) is not a blink.
    #expect(count(stream(seconds: 10, blinks: [Blink(at: 3, depth: 0.8, hold: 1.0)])) == 0)
}

@Test func ignoresLandmarkJitter() {
    #expect(count(stream(seconds: 60, fps: 15, jitter: 0.08)) == 0)
    #expect(count(stream(seconds: 60, fps: 30, jitter: 0.08, seed: 99)) == 0)
}

@Test func ignoresSlowChangesLikeLookingDownAtTheKeyboard() {
    // Openness sags by a third over two seconds and comes back over two seconds.
    let sag: (Double) -> Double = { t in
        let x = (t - 5).truncatingRemainder(dividingBy: 10)
        guard t >= 5, x < 4 else { return 1 }
        return x < 2 ? 1 - 0.33 * x / 2 : 1 - 0.33 * (4 - x) / 2
    }
    #expect(count(stream(seconds: 40, fps: 15, jitter: 0.03, drift: sag)) == 0)
}

@Test func countsBlinksThroughNoise() {
    #expect(count(stream(seconds: 30, blinks: everyFew(8, gap: 3.1), jitter: 0.06)) == 8)
}

@Test func adaptsToADifferentBaseline() {
    // Someone whose eyes read narrower to the camera.
    #expect(count(stream(seconds: 25, open: 0.18, blinks: everyFew(5, gap: 4))) == 5)
}

@Test func traceRoundTripsAndReplays() {
    var trace = BlinkTrace()
    for (t, v) in stream(seconds: 20, fps: 15, blinks: everyFew(6, gap: 2.8)) {
        trace.times.append(t)
        trace.openness.append(v)
        trace.processingMs.append(12)
    }
    trace.openness[3] = nil // a frame with no face
    let data = try! JSONEncoder().encode(trace.json)
    let back = try! #require(BlinkTrace(json: JSONDecoder().decode(JSONValue.self, from: data)))
    #expect(back.times.count == trace.times.count)
    #expect(back.openness[3] == nil)
    #expect(back.processingMs == trace.processingMs)
    #expect(back.count().blinks == 6)
}

@Test func aspectRatioOfAnEyeContour() {
    let points = [CGPoint(x: 0, y: 0.5), CGPoint(x: 0.5, y: 0.65), CGPoint(x: 1, y: 0.5), CGPoint(x: 0.5, y: 0.35)]
    let ratio = try! #require(eyeAspectRatio(points))
    #expect(abs(ratio - 0.3) < 1e-9)
    #expect(eyeAspectRatio([CGPoint(x: 0, y: 0)]) == nil)
}
