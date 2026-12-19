import Foundation

/// Turns one request line into one response line. Handlers are either synchronous or
/// asynchronous (camera sampling); either way exactly one response is sent per request.
public final class Dispatcher {
    public typealias Handler = ([String: JSONValue]) throws -> JSONValue
    public typealias Reply = @Sendable (Result<JSONValue, Error>) -> Void
    public typealias AsyncHandler = ([String: JSONValue], @escaping Reply) -> Void

    public struct CommandError: Error, CustomStringConvertible {
        public let description: String
        public init(_ description: String) { self.description = description }
    }

    private var handlers: [String: AsyncHandler] = [:]

    public init(version: String) {
        register("ping") { _ in
            .object(["pong": .bool(true), "version": .string(version)])
        }
    }

    public func register(_ command: String, _ handler: @escaping Handler) {
        handlers[command] = { args, reply in
            do { reply(.success(try handler(args))) } catch { reply(.failure(error)) }
        }
    }

    public func registerAsync(_ command: String, _ handler: @escaping AsyncHandler) {
        handlers[command] = handler
    }

    /// Handles one line and calls `send` with the response line, now or later.
    public func handle(line: String, send: @escaping @Sendable (String) -> Void) {
        guard let data = line.data(using: .utf8),
              let request = try? JSONDecoder().decode(Request.self, from: data)
        else {
            return send(Wire.encode(Response.error(id: -1, message: "bad request: \(line.prefix(200))")))
        }
        guard let handler = handlers[request.cmd] else {
            return send(Wire.encode(Response.error(id: request.id, message: "unknown command: \(request.cmd)")))
        }
        let id = request.id
        handler(request.args) { result in
            switch result {
            case .success(let value): send(Wire.encode(Response.ok(id: id, result: value)))
            case .failure(let error): send(Wire.encode(Response.error(id: id, message: String(describing: error))))
            }
        }
    }

    /// Synchronous convenience for commands that answer immediately (used by tests).
    public func handle(line: String) -> String {
        final class Box: @unchecked Sendable { var value = "" }
        let box = Box()
        handle(line: line) { box.value = $0 }
        return box.value
    }

    public static func eventLine(_ event: HelperEvent) -> String {
        Wire.encode(event)
    }
}
