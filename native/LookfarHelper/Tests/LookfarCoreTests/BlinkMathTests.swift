import CoreGraphics
import Foundation
import Testing
@testable import LookfarCore

/// 30 frames per second of eye openness: open at `open`, with closures at the given times.
private func stream(seconds: Double, open: Double = 0.32, closures: [(at: Double, length: Double)],
                    closedValue: Double = 0.08, jitter: Double = 0.0) -> [(Double, Double)] {
    var out: [(Double, Double)] = []
    var rng = SystemRandomNumberGenerator()
    let frames = Int(seconds * 30)
    for i in 0..<frames {
        let t = Double(i) / 30
        let closed = closures.contains { t >= $0.at && t < $0.at + $0.length }
        let noise = jitter == 0 ? 0 : Double.random(in: -jitter...jitter, using: &rng)
        out.append((t, (closed ? closedValue : open) * (1 + noise)))
    }
    return out
}

private func count(_ samples: [(Double, Double)]) -> Int {
    var counter = BlinkCounter()
    for (t, v) in samples { counter.add(openness: v, at: t) }
    return counter.blinks
}

@Test func countsShortClosuresAsBlinks() {
    let closures = (1...12).map { (at: Double($0) * 2.3, length: 0.13) }
    #expect(count(stream(seconds: 30, closures: closures)) == 12)
}

@Test func ignoresLongClosures() {
    // Eyes shut for a full second (looking down, resting) is not a blink.
    #expect(count(stream(seconds: 10, closures: [(at: 3, length: 1.0)])) == 0)
}

@Test func ignoresNoise() {
    #expect(count(stream(seconds: 30, closures: [], jitter: 0.08)) == 0)
}

@Test func countsBlinksThroughNoise() {
    let closures = (1...8).map { (at: Double($0) * 3.1, length: 0.12) }
    #expect(count(stream(seconds: 30, closures: closures, jitter: 0.06)) == 8)
}

@Test func adaptsToADifferentBaseline() {
    // Someone whose eyes read narrower to the camera.
    let closures = (1...5).map { (at: Double($0) * 4.0, length: 0.15) }
    #expect(count(stream(seconds: 25, open: 0.18, closures: closures, closedValue: 0.05)) == 5)
}

@Test func aspectRatioOfAnEyeContour() {
    let points = [CGPoint(x: 0, y: 0.5), CGPoint(x: 0.5, y: 0.65), CGPoint(x: 1, y: 0.5), CGPoint(x: 0.5, y: 0.35)]
    let ratio = try! #require(eyeAspectRatio(points))
    #expect(abs(ratio - 0.3) < 1e-9)
    #expect(eyeAspectRatio([CGPoint(x: 0, y: 0)]) == nil)
}
