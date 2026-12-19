@preconcurrency import AVFoundation
import Foundation
import Vision

public struct BlinkSample: Sendable {
    public let blinks: Int
    public let seconds: Double
    public let frames: Int
    public let faceFrames: Int
    public let droppedFrames: Int
    public let blinkTimes: [Double]
    public let trace: BlinkTrace?

    public var json: JSONValue {
        var out: [String: JSONValue] = [
            "blinks": .number(Double(blinks)),
            "seconds": .number(seconds),
            "frames": .number(Double(frames)),
            "faceFrames": .number(Double(faceFrames)),
            "droppedFrames": .number(Double(droppedFrames)),
        ]
        if let trace {
            out["blinkTimes"] = .array(blinkTimes.map { .number(($0 * 1000).rounded() / 1000) })
            out["trace"] = trace.json
        }
        return .object(out)
    }
}

public enum BlinkSamplerError: Error, CustomStringConvertible {
    case cameraDenied
    case noCamera
    case busy
    case setupFailed(String)

    public var description: String {
        switch self {
        case .cameraDenied: return "camera access denied"
        case .noCamera: return "no camera found"
        case .busy: return "a sample is already running"
        case .setupFailed(let reason): return "camera setup failed: \(reason)"
        }
    }
}

/// Opens the default camera for a fixed time, runs Vision face landmarks on each frame,
/// and counts blinks. Frames are processed in memory and dropped; no image is ever saved.
/// With `trace`, the per-frame eye-openness numbers come back with the result.
public final class BlinkSampler: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    private let queue = DispatchQueue(label: "lookfar.blink")
    private var session: AVCaptureSession?
    private var counter = BlinkCounter()
    private var trace: BlinkTrace?
    private var frames = 0
    private var faceFrames = 0
    private var droppedFrames = 0
    private var firstFrameTime: Double?
    private var lastFrameTime: Double?
    private var startedAt: TimeInterval = 0
    private var running = false
    private let request = VNDetectFaceLandmarksRequest()

    override public init() { super.init() }

    public func sample(seconds: Double, trace: Bool = false,
                       completion: @escaping @Sendable (Result<BlinkSample, Error>) -> Void) {
        queue.async {
            guard !self.running else { return completion(.failure(BlinkSamplerError.busy)) }
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized:
                self.start(seconds: seconds, trace: trace, completion: completion)
            case .notDetermined:
                AVCaptureDevice.requestAccess(for: .video) { granted in
                    self.queue.async {
                        if granted { self.start(seconds: seconds, trace: trace, completion: completion) }
                        else { completion(.failure(BlinkSamplerError.cameraDenied)) }
                    }
                }
            default:
                completion(.failure(BlinkSamplerError.cameraDenied))
            }
        }
    }

    /// Stops any running sample (used on shutdown).
    public func cancel() {
        queue.sync { self.session?.stopRunning(); self.session = nil; self.running = false }
    }

    private func start(seconds: Double, trace: Bool,
                       completion: @escaping @Sendable (Result<BlinkSample, Error>) -> Void) {
        guard let device = AVCaptureDevice.default(for: .video) else {
            return completion(.failure(BlinkSamplerError.noCamera))
        }
        let session = AVCaptureSession()
        session.beginConfiguration()
        if session.canSetSessionPreset(.vga640x480) { session.sessionPreset = .vga640x480 }
        do {
            let input = try AVCaptureDeviceInput(device: device)
            guard session.canAddInput(input) else { throw BlinkSamplerError.setupFailed("cannot add input") }
            session.addInput(input)
        } catch {
            return completion(.failure(BlinkSamplerError.setupFailed(String(describing: error))))
        }
        let output = AVCaptureVideoDataOutput()
        output.alwaysDiscardsLateVideoFrames = true
        output.setSampleBufferDelegate(self, queue: queue)
        guard session.canAddOutput(output) else {
            return completion(.failure(BlinkSamplerError.setupFailed("cannot add output")))
        }
        session.addOutput(output)
        session.commitConfiguration()

        counter = BlinkCounter()
        self.trace = trace ? BlinkTrace() : nil
        frames = 0
        faceFrames = 0
        droppedFrames = 0
        firstFrameTime = nil
        lastFrameTime = nil
        running = true
        self.session = session
        session.startRunning()
        startedAt = ProcessInfo.processInfo.systemUptime

        queue.asyncAfter(deadline: .now() + seconds) {
            self.session?.stopRunning()
            self.session = nil
            self.running = false
            // The time frames arrived over, not the wall-clock time: the camera takes a moment to
            // start, and counting that would understate the blinks-per-minute rate.
            var seconds = ProcessInfo.processInfo.systemUptime - self.startedAt
            if let first = self.firstFrameTime, let last = self.lastFrameTime, last > first {
                seconds = last - first
            }
            let start = self.firstFrameTime ?? 0
            completion(.success(BlinkSample(blinks: self.counter.blinks, seconds: seconds,
                                            frames: self.frames, faceFrames: self.faceFrames,
                                            droppedFrames: self.droppedFrames,
                                            blinkTimes: self.counter.blinkTimes.map { $0 - start },
                                            trace: self.trace)))
            self.trace = nil
        }
    }

    public func captureOutput(_ output: AVCaptureOutput, didDrop sampleBuffer: CMSampleBuffer,
                              from connection: AVCaptureConnection) {
        if running { droppedFrames += 1 }
    }

    public func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                              from connection: AVCaptureConnection) {
        guard running, let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        frames += 1
        let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
        if firstFrameTime == nil { firstFrameTime = time }
        lastFrameTime = time
        let began = ProcessInfo.processInfo.systemUptime
        let handler = VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .up)
        var openness: Double?
        if (try? handler.perform([request])) != nil,
           let face = request.results?.max(by: { $0.boundingBox.width < $1.boundingBox.width }),
           let landmarks = face.landmarks,
           let left = landmarks.leftEye.flatMap({ eyeAspectRatio($0.normalizedPoints) }),
           let right = landmarks.rightEye.flatMap({ eyeAspectRatio($0.normalizedPoints) }) {
            openness = (left + right) / 2
            faceFrames += 1
            counter.add(openness: openness!, at: time)
        }
        if trace != nil {
            trace!.times.append(time - (firstFrameTime ?? time))
            trace!.openness.append(openness)
            trace!.processingMs.append((ProcessInfo.processInfo.systemUptime - began) * 1000)
        }
    }
}
