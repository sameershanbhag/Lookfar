import Foundation
import IOKit

/// Monitor brightness over DDC/CI on Apple silicon, through undocumented IOAVService calls on
/// each external DCPAVServiceProxy (the route Lunar and m1ddc use). Any macOS update could remove
/// them, so every call reports failure instead of crashing, and the app falls back to software
/// dimming. Calls block for tens of milliseconds: run them off the main thread.
public final class DDC: @unchecked Sendable {
    private typealias CreateFn = @convention(c) (CFAllocator?, io_service_t) -> Unmanaged<CFTypeRef>?
    private typealias I2CFn = @convention(c) (CFTypeRef, UInt32, UInt32, UnsafeMutableRawPointer, UInt32) -> IOReturn

    private let create: CreateFn?
    private let readI2C: I2CFn?
    private let writeI2C: I2CFn?

    public init() {
        let iokit = dlopen("/System/Library/Frameworks/IOKit.framework/IOKit", RTLD_NOW)
        create = dlsym(iokit, "IOAVServiceCreateWithService").map { unsafeBitCast($0, to: CreateFn.self) }
        readI2C = dlsym(iokit, "IOAVServiceReadI2C").map { unsafeBitCast($0, to: I2CFn.self) }
        writeI2C = dlsym(iokit, "IOAVServiceWriteI2C").map { unsafeBitCast($0, to: I2CFn.self) }
    }

    public var symbolsAvailable: Bool { create != nil && readI2C != nil && writeI2C != nil }

    /// AV services for external displays. Built-in panels have no DDC.
    private func externalServices() -> [CFTypeRef] {
        guard let create else { return [] }
        var iterator: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("DCPAVServiceProxy"), &iterator) == KERN_SUCCESS else { return [] }
        defer { IOObjectRelease(iterator) }
        var services: [CFTypeRef] = []
        var entry = IOIteratorNext(iterator)
        while entry != 0 {
            let location = IORegistryEntryCreateCFProperty(entry, "Location" as CFString, kCFAllocatorDefault, 0)?
                .takeRetainedValue() as? String
            if location == "External", let service = create(kCFAllocatorDefault, entry)?.takeRetainedValue() {
                services.append(service)
            }
            IOObjectRelease(entry)
            entry = IOIteratorNext(iterator)
        }
        return services
    }

    public var externalDisplayCount: Int { externalServices().count }

    /// Sets a VCP value on every external display. Returns each display's IOReturn (0 = sent).
    /// Sent twice, 10 ms apart, as many displays drop a single write.
    public func set(_ code: UInt8, value: UInt16) -> [IOReturn] {
        guard let writeI2C else { return [] }
        let packet = DDCPacket.setVCP(code, value: value)
        return externalServices().map { service in
            var result: IOReturn = kIOReturnError
            for attempt in 0..<2 {
                if attempt > 0 { usleep(10_000) }
                var bytes = packet
                result = writeI2C(service, DDCPacket.chipAddress, DDCPacket.dataAddress, &bytes, UInt32(bytes.count))
            }
            return result
        }
    }

    public enum ReadOutcome {
        case value(current: Int, max: Int)
        case failed(IOReturn)
    }

    /// Reads a VCP value from the first external display that answers.
    public func get(_ code: UInt8, attempts: Int = 3) -> ReadOutcome {
        guard let readI2C, let writeI2C else { return .failed(kIOReturnUnsupported) }
        var last: IOReturn = kIOReturnNotFound
        for service in externalServices() {
            for _ in 0..<attempts {
                var request = DDCPacket.getVCP(code)
                last = writeI2C(service, DDCPacket.chipAddress, DDCPacket.dataAddress, &request, UInt32(request.count))
                guard last == kIOReturnSuccess else { continue }
                usleep(50_000)
                var reply = [UInt8](repeating: 0, count: 12)
                last = readI2C(service, DDCPacket.chipAddress, DDCPacket.dataAddress, &reply, UInt32(reply.count))
                if last == kIOReturnSuccess, let parsed = DDCPacket.parseReply(reply, code: code) {
                    return .value(current: parsed.current, max: parsed.max)
                }
                usleep(20_000)
            }
        }
        return .failed(last)
    }
}

public func hexCode(_ code: IOReturn) -> String {
    String(format: "0x%08X", UInt32(bitPattern: code))
}
