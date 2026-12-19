import Foundation
import LookfarCore

// lookfar-helper: reads one JSON request per line on stdin, writes one JSON response per line
// on stdout, logs on stderr. When stdin closes (the app quit or crashed) it cleans up and exits.

let version = ProcessInfo.processInfo.environment["LOOKFAR_VERSION"] ?? "dev"
let dispatcher = Dispatcher(version: version)

func send(_ line: String) {
    FileHandle.standardOutput.write(Data((line + "\n").utf8))
}

func log(_ message: String) {
    FileHandle.standardError.write(Data("lookfar-helper: \(message)\n".utf8))
}

func shutdown() {
    // Later milestones restore screen colors and release the camera here.
    log("stdin closed, exiting")
    exit(0)
}

// Read stdin on a background thread so the main run loop stays free for display callbacks
// and camera capture in later milestones.
Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
        if line.isEmpty { continue }
        DispatchQueue.main.async {
            send(dispatcher.handle(line: line))
        }
    }
    DispatchQueue.main.async { shutdown() }
}

log("started, version \(version)")
RunLoop.main.run()
