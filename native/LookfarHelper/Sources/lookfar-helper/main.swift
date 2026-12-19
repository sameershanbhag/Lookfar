import Foundation
import IOKit
import LookfarCore

// lookfar-helper: reads one JSON request per line on stdin, writes one JSON response per line
// on stdout, logs on stderr. When stdin closes (the app quit or crashed) it cleans up and exits.

// Offline tuning: `lookfar-helper --replay trace.json [minDepth noiseFactor]` re-counts a blink
// trace the app saved (Logs/Lookfar/blink-traces) and prints the result. No camera, no screen.
if CommandLine.arguments.count >= 3, CommandLine.arguments[1] == "--replay" {
    let args = CommandLine.arguments
    guard let data = FileManager.default.contents(atPath: args[2]),
          let file = try? JSONDecoder().decode(JSONValue.self, from: data),
          case .object(let root) = file,
          let traceJSON = root["trace"], let trace = BlinkTrace(json: traceJSON)
    else {
        FileHandle.standardError.write(Data("cannot read a trace from \(args[2])\n".utf8))
        exit(1)
    }
    let minDepth = args.count > 3 ? Double(args[3]) ?? 0.18 : 0.18
    let noiseFactor = args.count > 4 ? Double(args[4]) ?? 4 : 4
    let counter = trace.count(with: BlinkCounter(minDepth: minDepth, noiseFactor: noiseFactor))
    let recorded: JSONValue = { if case .object(let r)? = root["result"] { return r["blinks"] ?? .null }; return .null }()
    let summary: JSONValue = .object([
        "blinks": .number(Double(counter.blinks)),
        "recordedBlinks": recorded,
        "frames": .number(Double(trace.times.count)),
        "faceFrames": .number(Double(trace.openness.compactMap { $0 }.count)),
        "minDepth": .number(minDepth),
        "noiseFactor": .number(noiseFactor),
        "blinkTimes": .array(counter.blinkTimes.map { .number(($0 * 1000).rounded() / 1000) }),
    ])
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    print(String(decoding: (try? encoder.encode(summary)) ?? Data(), as: UTF8.self))
    exit(0)
}

let version = ProcessInfo.processInfo.environment["LOOKFAR_VERSION"] ?? "dev"
let dispatcher = Dispatcher(version: version)
let blinkSampler = BlinkSampler()
nonisolated(unsafe) var signalSources: [DispatchSourceSignal] = []

// If the app dies, its end of the pipes closes. A write then must fail quietly rather than kill
// the helper with SIGPIPE before it restores the screen; stdin's EOF runs the shutdown.
signal(SIGPIPE, SIG_IGN)

/// Writes one line to stdout. On the main thread it writes at once, so a reply is never queued
/// behind a shutdown that is already waiting; other threads hop to main to keep lines whole.
@Sendable func send(_ line: String) {
    let data = Data((line + "\n").utf8)
    if Thread.isMainThread {
        try? FileHandle.standardOutput.write(contentsOf: data)
    } else {
        DispatchQueue.main.async { try? FileHandle.standardOutput.write(contentsOf: data) }
    }
}

func log(_ message: String) {
    try? FileHandle.standardError.write(contentsOf: Data("lookfar-helper: \(message)\n".utf8))
}

let screenFilter = ScreenFilter()
screenFilter.startWatching()

dispatcher.registerAsync("sampleBlinks") { args, reply in
    let seconds = min(120, max(5, args["seconds"]?.doubleValue ?? 30))
    let trace = args["trace"]?.boolValue ?? false
    log("blink sample for \(Int(seconds)) s\(trace ? ", with trace" : "")")
    blinkSampler.sample(seconds: seconds, trace: trace) { result in
        reply(result.map(\.json))
    }
}

dispatcher.register("setFilter") { args in
    let params = FilterParams(args: args)
    let displays = screenFilter.apply(params)
    return .object(["displays": .number(Double(displays)), "identity": .bool(params.isIdentity)])
}

// DDC runs on its own queue: each I²C call blocks for tens of milliseconds.
let ddc = DDC()
let ddcQueue = DispatchQueue(label: "lookfar.ddc")

dispatcher.registerAsync("ddcSetBrightness") { args, reply in
    let value = UInt16(min(100, max(0, (args["value"]?.doubleValue ?? 50).rounded())))
    ddcQueue.async {
        let results = ddc.set(DDCPacket.brightness, value: value)
        reply(.success(.object([
            "value": .number(Double(value)),
            "displays": .number(Double(results.count)),
            "sent": .bool(!results.isEmpty && results.allSatisfy { $0 == kIOReturnSuccess }),
            "results": .array(results.map { .string(hexCode($0)) }),
        ])))
    }
}

dispatcher.registerAsync("ddcGetBrightness") { _, reply in
    ddcQueue.async {
        switch ddc.get(DDCPacket.brightness) {
        case let .value(current, max):
            reply(.success(.object(["value": .number(Double(current)), "max": .number(Double(max))])))
        case let .failed(code):
            reply(.failure(Dispatcher.CommandError("no DDC reply (\(hexCode(code)))")))
        }
    }
}

dispatcher.register("readGamma") { _ in
    .object(["displays": .array(ScreenFilter.whitePoints()),
             "grayscale": .bool(Grayscale.isAvailable && Grayscale.isOn)])
}

dispatcher.register("resetFilter") { _ in
    screenFilter.reset()
    return .object(["reset": .bool(true)])
}

dispatcher.register("setGrayscale") { args in
    let on = args["on"]?.boolValue ?? false
    guard Grayscale.isAvailable else {
        return .object(["available": .bool(false), "on": .bool(false)])
    }
    let ok = Grayscale.set(on)
    return .object(["available": .bool(true), "on": .bool(Grayscale.isOn), "ok": .bool(ok)])
}

func shutdown() {
    blinkSampler.cancel()
    screenFilter.reset()
    if Grayscale.isAvailable, Grayscale.isOn { Grayscale.set(false) }
    log("stdin closed, colors restored, exiting")
    exit(0)
}

// Restore the screen on SIGTERM/SIGINT too, not only when stdin closes.
for sig in [SIGTERM, SIGINT] {
    signal(sig, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
    source.setEventHandler { shutdown() }
    source.resume()
    signalSources.append(source)
}

// Read stdin on a background thread so the main run loop stays free for display callbacks
// and camera capture.
Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
        if line.isEmpty { continue }
        DispatchQueue.main.async {
            dispatcher.handle(line: line, send: send)
        }
    }
    DispatchQueue.main.async { shutdown() }
}

log("started, version \(version)")
RunLoop.main.run()
