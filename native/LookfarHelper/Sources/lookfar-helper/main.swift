import Foundation
import LookfarCore

// lookfar-helper: reads one JSON request per line on stdin, writes one JSON response per line
// on stdout, logs on stderr. When stdin closes (the app quit or crashed) it cleans up and exits.

let version = ProcessInfo.processInfo.environment["LOOKFAR_VERSION"] ?? "dev"
let dispatcher = Dispatcher(version: version)
let blinkSampler = BlinkSampler()
nonisolated(unsafe) var signalSources: [DispatchSourceSignal] = []

/// Writes one line to stdout. On the main thread it writes at once, so a reply is never queued
/// behind a shutdown that is already waiting; other threads hop to main to keep lines whole.
@Sendable func send(_ line: String) {
    let data = Data((line + "\n").utf8)
    if Thread.isMainThread {
        FileHandle.standardOutput.write(data)
    } else {
        DispatchQueue.main.async { FileHandle.standardOutput.write(data) }
    }
}

func log(_ message: String) {
    FileHandle.standardError.write(Data("lookfar-helper: \(message)\n".utf8))
}

let screenFilter = ScreenFilter()
screenFilter.startWatching()

dispatcher.registerAsync("sampleBlinks") { args, reply in
    let seconds = min(120, max(5, args["seconds"]?.doubleValue ?? 30))
    log("blink sample for \(Int(seconds)) s")
    blinkSampler.sample(seconds: seconds) { result in
        reply(result.map(\.json))
    }
}

dispatcher.register("setFilter") { args in
    let params = FilterParams(args: args)
    let displays = screenFilter.apply(params)
    return .object(["displays": .number(Double(displays)), "identity": .bool(params.isIdentity)])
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
