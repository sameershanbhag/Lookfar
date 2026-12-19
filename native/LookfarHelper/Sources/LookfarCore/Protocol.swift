import Foundation

// Messages between the Electron main process and this helper. One JSON object per line.
// The TypeScript side is src/shared/protocol.ts; both are tested against test/fixtures/protocol/.

/// A JSON value, used for command arguments and results.
public enum JSONValue: Codable, Equatable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([JSONValue].self) {
            self = .array(value)
        } else {
            self = .object(try container.decode([String: JSONValue].self))
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case .bool(let value): try container.encode(value)
        case .number(let value):
            if value.rounded() == value, abs(value) < 1e15 {
                try container.encode(Int64(value))
            } else {
                try container.encode(value)
            }
        case .string(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        }
    }

    public var doubleValue: Double? {
        if case .number(let value) = self { return value }
        return nil
    }

    public var boolValue: Bool? {
        if case .bool(let value) = self { return value }
        return nil
    }
}

public struct Request: Decodable, Sendable {
    public let id: Int
    public let cmd: String
    public let args: [String: JSONValue]

    enum CodingKeys: String, CodingKey { case id, cmd, args }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(Int.self, forKey: .id)
        cmd = try container.decode(String.self, forKey: .cmd)
        args = try container.decodeIfPresent([String: JSONValue].self, forKey: .args) ?? [:]
    }
}

public enum Response: Encodable, Sendable {
    case ok(id: Int, result: JSONValue)
    case error(id: Int, message: String)

    enum CodingKeys: String, CodingKey { case id, ok, result, error }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .ok(let id, let result):
            try container.encode(id, forKey: .id)
            try container.encode(true, forKey: .ok)
            try container.encode(result, forKey: .result)
        case .error(let id, let message):
            try container.encode(id, forKey: .id)
            try container.encode(false, forKey: .ok)
            try container.encode(message, forKey: .error)
        }
    }
}

public struct HelperEvent: Encodable, Sendable {
    public let event: String
    public let data: JSONValue?

    public init(event: String, data: JSONValue? = nil) {
        self.event = event
        self.data = data
    }
}

enum Wire {
    static func encode<T: Encodable>(_ value: T) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        guard let data = try? encoder.encode(value), let text = String(data: data, encoding: .utf8) else {
            return #"{"event":"encodingFailed"}"#
        }
        return text
    }
}
