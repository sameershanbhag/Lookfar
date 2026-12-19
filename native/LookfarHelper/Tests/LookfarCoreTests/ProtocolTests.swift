import Foundation
import Testing
@testable import LookfarCore

/// The same fixtures the TypeScript tests use, so both sides agree on the wire format.
private let fixtureDir = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent() // LookfarCoreTests
    .deletingLastPathComponent() // Tests
    .deletingLastPathComponent() // LookfarHelper
    .deletingLastPathComponent() // native
    .deletingLastPathComponent() // repo root
    .appendingPathComponent("test/fixtures/protocol")

private func fixtureNames() -> [String] {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: fixtureDir.path)) ?? []
    return names.filter { $0.hasSuffix(".json") }.sorted()
}

private func jsonObject(_ data: Data) throws -> NSDictionary {
    try #require(try JSONSerialization.jsonObject(with: data) as? NSDictionary)
}

@Test func fixturesExist() {
    #expect(!fixtureNames().isEmpty, "no fixtures found in \(fixtureDir.path)")
}

@Test(arguments: fixtureNames())
func dispatcherAnswersFixture(name: String) throws {
    let fixture = try jsonObject(Data(contentsOf: fixtureDir.appendingPathComponent(name)))
    let version = try #require(fixture["version"] as? String)
    let request = try #require(fixture["request"])
    let expected = try #require(fixture["response"] as? NSDictionary)

    let requestLine = try #require(
        String(data: try JSONSerialization.data(withJSONObject: request), encoding: .utf8))
    let responseLine = Dispatcher(version: version).handle(line: requestLine)

    #expect(!responseLine.contains("\n"))
    let actual = try jsonObject(Data(responseLine.utf8))
    #expect(actual == expected, "got \(responseLine)")
}

@Test func badLineGetsAnErrorResponse() throws {
    let actual = try jsonObject(Data(Dispatcher(version: "x").handle(line: "not json").utf8))
    #expect(actual["ok"] as? Bool == false)
    #expect(actual["id"] as? Int == -1)
}
