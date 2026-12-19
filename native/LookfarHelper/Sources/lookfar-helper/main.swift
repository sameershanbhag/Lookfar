import Foundation
import LookfarCore

// lookfar-helper: reads one JSON request per line on stdin, writes one JSON response per line
// on stdout, logs on stderr. When stdin closes (the app quit or crashed) it cleans up and exits.

let version = ProcessInfo.processInfo.environment["LOOKFAR_VERSION"] ?? "dev"
let dispatcher = Dispatcher(version: version)
let blinkSampler = BlinkSampler()

@Sendable func send(_ line: String) {
    DispatchQueue.main.async {
        FileHandle.standardOutput.write(Data((line + "\n").utf8))
    }
}

func log(_ message: String) {
    FileHandle.standardError.write(Data("lookfar-helper: \(message)\n".utf8))
}

dispatcher.registerAsync("sampleBlinks") { args, reply in
    let seconds = min(120, max(5, args["seconds"]?.doubleValue ?? 30))
    log("blink sample for \(Int(seconds)) s")
    blinkSampler.sample(seconds: seconds) { result in
        reply(result.map(\.json))
    }
}

func shutdown() {
    blinkSampler.cancel()
    log("stdin closed, exiting")
    exit(0)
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
