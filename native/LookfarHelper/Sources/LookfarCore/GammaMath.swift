import Foundation

/// What the screen should look like. All values are 0...1; zero means "no change".
public struct FilterParams: Equatable, Sendable {
    public var warmth: Double
    public var dim: Double
    public var lowContrast: Bool

    public init(warmth: Double = 0, dim: Double = 0, lowContrast: Bool = false) {
        self.warmth = min(1, max(0, warmth))
        self.dim = min(1, max(0, dim))
        self.lowContrast = lowContrast
    }

    public var isIdentity: Bool { warmth == 0 && dim == 0 && !lowContrast }

    public init(args: [String: JSONValue]) {
        self.init(warmth: args["warmth"]?.doubleValue ?? 0,
                  dim: args["dim"]?.doubleValue ?? 0,
                  lowContrast: args["lowContrast"]?.boolValue ?? false)
    }
}

public enum GammaMath {
    /// Neutral white point; warmth 0 maps here.
    public static let neutralKelvin = 6500.0
    /// Warmest setting; warmth 1 maps here.
    public static let warmestKelvin = 1900.0
    /// At full dim the screen keeps this share of its brightness, so it never goes black.
    public static let minimumBrightness = 0.2
    /// Low contrast lifts black to this level...
    public static let lowContrastFloor = 0.08
    /// ...and lowers white to this one.
    public static let lowContrastCeiling = 0.88

    public static func kelvin(forWarmth warmth: Double) -> Double {
        neutralKelvin - (neutralKelvin - warmestKelvin) * min(1, max(0, warmth))
    }

    /// Approximate RGB of a black body at `kelvin` (Tanner Helland's fit), 0...1 per channel.
    static func blackBody(_ kelvin: Double) -> (r: Double, g: Double, b: Double) {
        let t = kelvin / 100
        let r: Double = t <= 66 ? 255 : 329.698727446 * pow(t - 60, -0.1332047592)
        let g: Double = t <= 66
            ? 99.4708025861 * log(t) - 161.1195681661
            : 288.1221695283 * pow(t - 60, -0.0755148492)
        let b: Double = t >= 66 ? 255 : (t <= 19 ? 0 : 138.5177312231 * log(t - 10) - 305.0447927307)
        func clamp(_ v: Double) -> Double { min(255, max(0, v)) / 255 }
        return (clamp(r), clamp(g), clamp(b))
    }

    /// Channel multipliers for a color temperature, normalized so 6500 K is (1, 1, 1).
    public static func multipliers(kelvin: Double) -> (r: Double, g: Double, b: Double) {
        let target = blackBody(kelvin)
        let neutral = blackBody(neutralKelvin)
        func ratio(_ a: Double, _ b: Double) -> Double { b > 0 ? min(1, a / b) : 1 }
        return (ratio(target.r, neutral.r), ratio(target.g, neutral.g), ratio(target.b, neutral.b))
    }

    /// The red, green and blue transfer tables for CGSetDisplayTransferByTable.
    public static func tables(_ params: FilterParams, samples: Int = 256) -> (r: [Float], g: [Float], b: [Float]) {
        let m = multipliers(kelvin: kelvin(forWarmth: params.warmth))
        let brightness = 1 - (1 - minimumBrightness) * params.dim
        var r = [Float](repeating: 0, count: samples), g = r, b = r
        for i in 0..<samples {
            var v = Double(i) / Double(samples - 1)
            if params.lowContrast {
                v = lowContrastFloor + v * (lowContrastCeiling - lowContrastFloor)
            }
            v *= brightness
            r[i] = Float(v * m.r)
            g[i] = Float(v * m.g)
            b[i] = Float(v * m.b)
        }
        return (r, g, b)
    }
}
