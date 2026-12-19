// Draws Lookfar's menu bar template icon and app icon.
// Run from the repo root:  swift scripts/make-icons.swift
// Writes build/trayTemplate.png, build/trayTemplate@2x.png and build/icon.icns (via iconutil).
import AppKit

func bitmap(_ pixels: Int, draw: (CGFloat) -> Void) -> NSBitmapImageRep {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8,
        samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
        bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    draw(CGFloat(pixels))
    NSGraphicsContext.restoreGraphicsState()
    return rep
}

func save(_ rep: NSBitmapImageRep, _ path: String) {
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
    print("wrote \(path)")
}

/// Almond eye outline centred in a square of side s, with a horizon line through the pupil.
func eyePath(in rect: NSRect) -> NSBezierPath {
    let path = NSBezierPath()
    let left = NSPoint(x: rect.minX, y: rect.midY)
    let right = NSPoint(x: rect.maxX, y: rect.midY)
    let lift = rect.height * 0.62
    path.move(to: left)
    path.curve(to: right, controlPoint1: NSPoint(x: rect.minX + rect.width * 0.3, y: rect.midY + lift),
               controlPoint2: NSPoint(x: rect.maxX - rect.width * 0.3, y: rect.midY + lift))
    path.curve(to: left, controlPoint1: NSPoint(x: rect.maxX - rect.width * 0.3, y: rect.midY - lift),
               controlPoint2: NSPoint(x: rect.minX + rect.width * 0.3, y: rect.midY - lift))
    path.close()
    return path
}

// Menu bar template icon: black on transparent, macOS tints it.
func tray(_ s: CGFloat) {
    let inset = s * 0.06
    let eyeRect = NSRect(x: inset, y: s * 0.2, width: s - inset * 2, height: s * 0.6)
    NSColor.black.setStroke()
    let outline = eyePath(in: eyeRect)
    outline.lineWidth = s / 11
    outline.stroke()
    NSColor.black.setFill()
    let r = s * 0.17
    NSBezierPath(ovalIn: NSRect(x: s / 2 - r, y: s / 2 - r, width: r * 2, height: r * 2)).fill()
}

// App icon: dusk gradient tile with a white eye.
func appIcon(_ s: CGFloat) {
    let margin = s * 100 / 1024
    let tile = NSRect(x: margin, y: margin, width: s - margin * 2, height: s - margin * 2)
    let shape = NSBezierPath(roundedRect: tile, xRadius: tile.width * 0.225, yRadius: tile.width * 0.225)
    NSGraphicsContext.saveGraphicsState()
    let shadow = NSShadow()
    shadow.shadowColor = NSColor.black.withAlphaComponent(0.3)
    shadow.shadowBlurRadius = s * 0.02
    shadow.shadowOffset = NSSize(width: 0, height: -s * 0.01)
    shadow.set()
    NSColor.black.setFill()
    shape.fill()
    NSGraphicsContext.restoreGraphicsState()

    let gradient = NSGradient(colors: [
        NSColor(srgbRed: 0.97, green: 0.62, blue: 0.30, alpha: 1),
        NSColor(srgbRed: 0.80, green: 0.38, blue: 0.42, alpha: 1),
        NSColor(srgbRed: 0.20, green: 0.21, blue: 0.45, alpha: 1),
    ])!
    gradient.draw(in: shape, angle: 90)

    let eyeRect = NSRect(x: tile.minX + tile.width * 0.16, y: tile.midY - tile.height * 0.16,
                         width: tile.width * 0.68, height: tile.height * 0.32)
    let eye = eyePath(in: eyeRect)
    NSColor.white.withAlphaComponent(0.95).setFill()
    eye.fill()
    let r = tile.width * 0.105
    NSColor(srgbRed: 0.20, green: 0.21, blue: 0.45, alpha: 1).setFill()
    NSBezierPath(ovalIn: NSRect(x: tile.midX - r, y: tile.midY - r, width: r * 2, height: r * 2)).fill()
    let glint = r * 0.32
    NSColor.white.setFill()
    NSBezierPath(ovalIn: NSRect(x: tile.midX + r * 0.25, y: tile.midY + r * 0.25, width: glint, height: glint)).fill()
}

let fm = FileManager.default
try? fm.createDirectory(atPath: "build", withIntermediateDirectories: true)
save(bitmap(16, draw: tray), "build/trayTemplate.png")
save(bitmap(32, draw: tray), "build/trayTemplate@2x.png")

let iconset = "build/icon.iconset"
try? fm.removeItem(atPath: iconset)
try! fm.createDirectory(atPath: iconset, withIntermediateDirectories: true)
for base in [16, 32, 128, 256, 512] {
    save(bitmap(base, draw: appIcon), "\(iconset)/icon_\(base)x\(base).png")
    save(bitmap(base * 2, draw: appIcon), "\(iconset)/icon_\(base)x\(base)@2x.png")
}
let task = Process()
task.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
task.arguments = ["-c", "icns", iconset, "-o", "build/icon.icns"]
try! task.run()
task.waitUntilExit()
try? fm.removeItem(atPath: iconset)
print(task.terminationStatus == 0 ? "wrote build/icon.icns" : "iconutil failed")
