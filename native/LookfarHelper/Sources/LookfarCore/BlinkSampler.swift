@preconcurrency import AVFoundation
import Foundation
import Vision

public struct BlinkSample: Sendable {
    public let blinks: Int
    public let seconds: Double
    public let frames: Int
    public let faceFrames: Int

    public var json: JSONValue {
        .object([
            "blinks": .number(Double(blinks)),
            "seconds": .number(seconds),
            "frames": .number(Double(frames)),
            "faceFrames": .number(Double(faceFrames)),
        ])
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
/// and counts blinks. Frames are processed in memory and dropped; nothing is saved.
public final class BlinkSampler: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    private let queue = DispatchQueue(label: "lookfar.blink")
    private var session: AVCaptureSession?
    private var counter = BlinkCounter()
    private var frames = 0
    private var faceFrames = 0
    private var startedAt: TimeInterval = 0
    private var running = false

    override public init() { super.init() }

    public func sample(seconds: Double, completion: @escaping @Sendable (Result<BlinkSample, Error>) -> Void) {
        queue.async {
            guard !self.running else { return completion(.failure(BlinkSamplerError.busy)) }
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized:
                self.start(seconds: seconds, completion: completion)
            case .notDetermined:
                AVCaptureDevice.requestAccess(for: .video) { granted in
                    self.queue.async {
                        if granted { self.start(seconds: seconds, completion: completion) }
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

    private func start(seconds: Double, completion: @escaping @Sendable (Result<BlinkSample, Error>) -> Void) {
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
        frames = 0
        faceFrames = 0
        running = true
        self.session = session
        session.startRunning()
        startedAt = ProcessInfo.processInfo.systemUptime

        queue.asyncAfter(deadline: .now() + seconds) {
            self.session?.stopRunning()
            self.session = nil
            self.running = false
            let elapsed = ProcessInfo.processInfo.systemUptime - self.startedAt
            completion(.success(BlinkSample(blinks: self.counter.blinks, seconds: elapsed,
                                            frames: self.frames, faceFrames: self.faceFrames)))
        }
    }

    public func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                              from connection: AVCaptureConnection) {
        guard running, let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        frames += 1
        let request = VNDetectFaceLandmarksRequest()
        let handler = VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .up)
        guard (try? handler.perform([request])) != nil,
              let face = request.results?.max(by: { $0.boundingBox.width < $1.boundingBox.width }),
              let landmarks = face.landmarks,
              let left = landmarks.leftEye.flatMap({ eyeAspectRatio($0.normalizedPoints) }),
              let right = landmarks.rightEye.flatMap({ eyeAspectRatio($0.normalizedPoints) })
        else { return }
        faceFrames += 1
        let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
        counter.add(openness: (left + right) / 2, at: time)
    }
}
