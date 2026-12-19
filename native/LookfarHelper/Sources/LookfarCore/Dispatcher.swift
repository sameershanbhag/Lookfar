import Foundation

/// Turns one request line into one response line. Pure apart from the handlers it calls,
/// so it can be tested without a process or a screen.
public final class Dispatcher {
    public typealias Handler = ([String: JSONValue]) throws -> JSONValue

    public struct CommandError: Error, CustomStringConvertible {
        public let description: String
        public init(_ description: String) { self.description = description }
    }

    private let version: String
    private var handlers: [String: Handler] = [:]

    public init(version: String) {
        self.version = version
        register("ping") { [version] _ in
            .object(["pong": .bool(true), "version": .string(version)])
        }
    }

    public func register(_ command: String, _ handler: @escaping Handler) {
        handlers[command] = handler
    }

    public func handle(line: String) -> String {
        guard let data = line.data(using: .utf8),
              let request = try? JSONDecoder().decode(Request.self, from: data)
        else {
            return Wire.encode(Response.error(id: -1, message: "bad request: \(line.prefix(200))"))
        }
        guard let handler = handlers[request.cmd] else {
            return Wire.encode(Response.error(id: request.id, message: "unknown command: \(request.cmd)"))
        }
        do {
            return Wire.encode(Response.ok(id: request.id, result: try handler(request.args)))
        } catch {
            return Wire.encode(Response.error(id: request.id, message: String(describing: error)))
        }
    }

    public static func eventLine(_ event: HelperEvent) -> String {
        Wire.encode(event)
    }
}
