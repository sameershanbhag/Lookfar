import Testing
@testable import LookfarCore

@Test func noFilterIsTheIdentity() {
    let t = GammaMath.tables(FilterParams())
    #expect(FilterParams().isIdentity)
    for i in [0, 64, 128, 255] {
        let v = Float(i) / 255
        #expect(abs(t.r[i] - v) < 1e-4 && abs(t.g[i] - v) < 1e-4 && abs(t.b[i] - v) < 1e-4)
    }
}

@Test func warmthCutsBlueMostThenGreen() {
    let t = GammaMath.tables(FilterParams(warmth: 1))
    let white = (t.r[255], t.g[255], t.b[255])
    #expect(white.0 > 0.99)
    #expect(white.1 < white.0)
    #expect(white.2 < white.1)
    #expect(white.2 < 0.5)
}

@Test func warmthIsMonotonic() {
    var lastBlue: Float = 2
    for step in 0...10 {
        let blue = GammaMath.tables(FilterParams(warmth: Double(step) / 10)).b[255]
        #expect(blue <= lastBlue)
        lastBlue = blue
    }
}

@Test func fullDimNeverGoesBlack() {
    let t = GammaMath.tables(FilterParams(dim: 1))
    #expect(abs(Double(t.r[255]) - GammaMath.minimumBrightness) < 1e-4)
    #expect(t.r[0] == 0)
}

@Test func lowContrastLiftsBlackAndLowersWhite() {
    let t = GammaMath.tables(FilterParams(lowContrast: true))
    #expect(abs(Double(t.g[0]) - GammaMath.lowContrastFloor) < 1e-4)
    #expect(abs(Double(t.g[255]) - GammaMath.lowContrastCeiling) < 1e-4)
}

@Test func paramsAreClamped() {
    let p = FilterParams(warmth: 3, dim: -1)
    #expect(p.warmth == 1 && p.dim == 0)
    let fromArgs = FilterParams(args: ["warmth": .number(0.5), "lowContrast": .bool(true)])
    #expect(fromArgs == FilterParams(warmth: 0.5, dim: 0, lowContrast: true))
}
