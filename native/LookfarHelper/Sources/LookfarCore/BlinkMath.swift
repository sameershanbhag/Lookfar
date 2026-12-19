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

/// Counts blinks from a stream of eye-openness values.
///
/// The baseline is a high percentile of recent openness, so it adapts to the person and the
/// camera angle. A blink is openness falling below `closeRatio` of the baseline and coming back
/// above `openRatio` of it within `maxBlinkDuration` seconds. Longer closures are not blinks.
public struct BlinkCounter: Sendable {
    public private(set) var blinks = 0
    public let closeRatio: Double
    public let openRatio: Double
    public let maxBlinkDuration: TimeInterval
    public let warmupSamples: Int

    private var recent: [Double] = []
    private let window = 90
    private var closedAt: TimeInterval?

    public init(closeRatio: Double = 0.65, openRatio: Double = 0.85,
                maxBlinkDuration: TimeInterval = 0.5, warmupSamples: Int = 10) {
        self.closeRatio = closeRatio
        self.openRatio = openRatio
        self.maxBlinkDuration = maxBlinkDuration
        self.warmupSamples = warmupSamples
    }

    public mutating func add(openness: Double, at time: TimeInterval) {
        recent.append(openness)
        if recent.count > window { recent.removeFirst(recent.count - window) }
        guard recent.count >= warmupSamples else { return }
        let baseline = Self.percentile(recent, 0.8)
        guard baseline > 0 else { return }

        if let start = closedAt {
            if openness > baseline * openRatio {
                if time - start <= maxBlinkDuration { blinks += 1 }
                closedAt = nil
            }
        } else if openness < baseline * closeRatio {
            closedAt = time
        }
    }

    static func percentile(_ values: [Double], _ p: Double) -> Double {
        let sorted = values.sorted()
        let index = min(sorted.count - 1, max(0, Int((Double(sorted.count - 1) * p).rounded())))
        return sorted[index]
    }
}
