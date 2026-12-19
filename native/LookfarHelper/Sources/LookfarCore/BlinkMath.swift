import CoreGraphics
import Foundation

/// Eye openness from a Vision eye contour: the contour's height divided by its width.
/// Open eyes are roughly 0.25 to 0.4; closed eyes drop well below that.
public func eyeAspectRatio(_ points: [CGPoint]) -> Double? {
    guard points.count >= 4 else { return nil }
    let xs = points.map(\.x), ys = points.map(\.y)
    let width = Double(xs.max()! - xs.min()!)
    let height = Double(ys.max()! - ys.min()!)
    guard width > 0 else { return nil }
    return height / width
}

/// Counts blinks from a stream of eye-openness values, at any frame rate.
///
/// The baseline is a high percentile of the last `windowSeconds` of openness, so it follows the
/// person and the camera angle. A blink is a dip below the baseline that is deep enough, then a
/// recovery, within `maxBlinkDuration`. "Deep enough" is the larger of `minDepth` of the baseline
/// and `noiseFactor` times the signal's own noise (a robust standard deviation), so partial blinks
/// count on a steady signal while landmark jitter on a noisy one does not. Longer closures (looking
/// down, resting the eyes) are not blinks.
public struct BlinkCounter: Sendable {
    public private(set) var blinks = 0
    /// When each counted blink started, in the stream's own time.
    public private(set) var blinkTimes: [TimeInterval] = []

    public let minDepth: Double
    public let noiseFactor: Double
    public let maxBlinkDuration: TimeInterval
    public let refractory: TimeInterval
    public let windowSeconds: TimeInterval
    public let warmupSamples: Int

    private var recent: [(t: TimeInterval, v: Double)] = []
    private var dipStart: TimeInterval?
    private var lastBlinkEnd: TimeInterval = -.infinity

    public init(minDepth: Double = 0.18, noiseFactor: Double = 4, maxBlinkDuration: TimeInterval = 0.5,
                refractory: TimeInterval = 0.12, windowSeconds: TimeInterval = 3, warmupSamples: Int = 8) {
        self.minDepth = minDepth
        self.noiseFactor = noiseFactor
        self.maxBlinkDuration = maxBlinkDuration
        self.refractory = refractory
        self.windowSeconds = windowSeconds
        self.warmupSamples = warmupSamples
    }

    /// The current close and reopen levels, or nil while warming up. Exposed for traces and tests.
    public private(set) var levels: (close: Double, open: Double)?

    public mutating func add(openness: Double, at time: TimeInterval) {
        recent.append((time, openness))
        if let first = recent.firstIndex(where: { $0.t >= time - windowSeconds }), first > 0 {
            recent.removeFirst(first)
        }
        guard recent.count >= warmupSamples else { return }
        let values = recent.map(\.v)
        let baseline = Self.percentile(values, 0.8)
        guard baseline > 0 else { return }
        let median = Self.percentile(values, 0.5)
        let mad = Self.percentile(values.map { abs($0 - median) }, 0.5)
        let depth = max(minDepth * baseline, noiseFactor * 1.4826 * mad)
        let close = baseline - depth
        let open = baseline - depth / 2
        levels = (close, open)

        if let start = dipStart {
            if openness > open {
                if time - start <= maxBlinkDuration, start - lastBlinkEnd >= refractory {
                    blinks += 1
                    blinkTimes.append(start)
                    lastBlinkEnd = time
                }
                dipStart = nil
            }
        } else if openness < close {
            dipStart = time
        }
    }

    static func percentile(_ values: [Double], _ p: Double) -> Double {
        let sorted = values.sorted()
        let index = min(sorted.count - 1, max(0, Int((Double(sorted.count - 1) * p).rounded())))
        return sorted[index]
    }
}

/// Recorded per-frame data from one sample: numbers only, never images. Saved by the app so the
/// counter can be tuned on real blinking, and replayed with `lookfar-helper --replay`.
public struct BlinkTrace: Sendable {
    public var times: [Double] = []        // seconds since the sample started
    public var openness: [Double?] = []    // average of both eyes; nil when no face was found
    public var processingMs: [Double] = [] // Vision time per frame

    public init() {}

    public var json: JSONValue {
        .object([
            "t": .array(times.map { .number(($0 * 1000).rounded() / 1000) }),
            "o": .array(openness.map { $0.map { .number(($0 * 10000).rounded() / 10000) } ?? .null }),
            "ms": .array(processingMs.map { .number(($0 * 10).rounded() / 10) }),
        ])
    }

    /// Reads a saved trace back. "ms" is optional.
    public init?(json: JSONValue) {
        guard case .object(let o) = json,
              case .array(let t)? = o["t"], case .array(let v)? = o["o"], t.count == v.count
        else { return nil }
        times = t.compactMap(\.doubleValue)
        openness = v.map(\.doubleValue)
        guard times.count == openness.count else { return nil }
        if case .array(let ms)? = o["ms"] { processingMs = ms.compactMap(\.doubleValue) }
    }

    /// Runs a counter over the trace.
    public func count(with counter: BlinkCounter = BlinkCounter()) -> BlinkCounter {
        var c = counter
        for (t, v) in zip(times, openness) {
            if let v { c.add(openness: v, at: t) }
        }
        return c
    }
}
