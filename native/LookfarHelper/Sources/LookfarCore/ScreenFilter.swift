import AppKit
import CoreGraphics
import Foundation

/// Applies Lookfar's color filter to every active display through gamma tables, keeps it applied
/// across display changes and wake, and restores the normal colors on reset or exit.
public final class ScreenFilter: @unchecked Sendable {
    public private(set) var params = FilterParams()
    private var observers: [NSObjectProtocol] = []
    private var callbackRegistered = false

    public init() {}

    /// Starts watching for display reconfiguration and wake. Call once, on the main thread.
    public func startWatching() {
        if !callbackRegistered {
            let context = Unmanaged.passUnretained(self).toOpaque()
            CGDisplayRegisterReconfigurationCallback({ _, flags, context in
                guard let context, !flags.contains(.beginConfigurationFlag) else { return }
                let filter = Unmanaged<ScreenFilter>.fromOpaque(context).takeUnretainedValue()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { filter.reapply() }
            }, context)
            callbackRegistered = true
        }
        let center = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.didWakeNotification, NSWorkspace.screensDidWakeNotification,
                     NSWorkspace.sessionDidBecomeActiveNotification] {
            observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self?.reapply() }
            })
        }
    }

    public static func activeDisplays() -> [CGDirectDisplayID] {
        var count: UInt32 = 0
        var ids = [CGDirectDisplayID](repeating: 0, count: 16)
        guard CGGetActiveDisplayList(16, &ids, &count) == .success else { return [] }
        return Array(ids.prefix(Int(count)))
    }

    /// Sets and applies the filter. Returns the number of displays it was applied to.
    @discardableResult
    public func apply(_ params: FilterParams) -> Int {
        self.params = params
        return reapply()
    }

    @discardableResult
    public func reapply() -> Int {
        if params.isIdentity {
            CGDisplayRestoreColorSyncSettings()
            return Self.activeDisplays().count
        }
        var t = GammaMath.tables(params)
        var applied = 0
        for display in Self.activeDisplays() {
            let n = UInt32(t.r.count)
            if CGSetDisplayTransferByTable(display, n, &t.r, &t.g, &t.b) == .success { applied += 1 }
        }
        return applied
    }

    public func reset() {
        params = FilterParams()
        CGDisplayRestoreColorSyncSettings()
    }

    /// The top (white) entry of each display's current transfer table, for diagnostics.
    public static func whitePoints() -> [JSONValue] {
        activeDisplays().map { display in
            let capacity = CGDisplayGammaTableCapacity(display)
            var r = [Float](repeating: 0, count: Int(capacity)), g = r, b = r
            var count: UInt32 = 0
            let ok = CGGetDisplayTransferByTable(display, capacity, &r, &g, &b, &count) == .success && count > 0
            let last = Int(count) - 1
            return .object([
                "display": .number(Double(display)),
                "r": .number(ok ? Double(r[last]) : -1),
                "g": .number(ok ? Double(g[last]) : -1),
                "b": .number(ok ? Double(b[last]) : -1),
            ])
        }
    }
}

/// Grayscale through a private CoreGraphics call. Lookfar ships outside the Mac App Store, so
/// this is allowed, but the symbol could disappear in a macOS update; `isAvailable` says so.
public enum Grayscale {
    private typealias SetFn = @convention(c) (Bool) -> Void
    private typealias GetFn = @convention(c) () -> Bool

    // Resolved once, read-only afterwards.
    nonisolated(unsafe) private static let handle = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", RTLD_NOW)
    nonisolated(unsafe) private static let setSymbol = dlsym(handle, "CGDisplayForceToGray")
    nonisolated(unsafe) private static let getSymbol = dlsym(handle, "CGDisplayUsesForceToGray")

    public static var isAvailable: Bool { setSymbol != nil && getSymbol != nil }

    public static var isOn: Bool {
        guard let getSymbol else { return false }
        return unsafeBitCast(getSymbol, to: GetFn.self)()
    }

    @discardableResult
    public static func set(_ on: Bool) -> Bool {
        guard let setSymbol else { return false }
        unsafeBitCast(setSymbol, to: SetFn.self)(on)
        return isOn == on
    }
}
