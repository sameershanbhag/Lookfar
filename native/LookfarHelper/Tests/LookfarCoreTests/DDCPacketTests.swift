import Testing
@testable import LookfarCore

@Test func setBrightnessPacket() {
    // 0x6E ^ 0x51 ^ 0x84 ^ 0x03 ^ 0x10 ^ 0x00 ^ 0x32 = 0x9A
    #expect(DDCPacket.setVCP(0x10, value: 50) == [0x84, 0x03, 0x10, 0x00, 0x32, 0x9A])
}

@Test func getBrightnessPacket() {
    // 0x6E ^ 0x51 ^ 0x82 ^ 0x01 ^ 0x10 = 0xAC
    #expect(DDCPacket.getVCP(0x10) == [0x82, 0x01, 0x10, 0xAC])
}

private func reply(current: UInt8, max: UInt8, result: UInt8 = 0) -> [UInt8] {
    var bytes: [UInt8] = [0x6E, 0x88, 0x02, result, 0x10, 0x00, 0x00, max, 0x00, current]
    bytes.append(bytes.reduce(0x50) { $0 ^ $1 })
    return bytes + [0]
}

@Test func parsesAValidReply() {
    let parsed = DDCPacket.parseReply(reply(current: 40, max: 100), code: 0x10)
    #expect(parsed?.current == 40 && parsed?.max == 100)
}

@Test func rejectsBadReplies() {
    #expect(DDCPacket.parseReply([UInt8](repeating: 0, count: 12), code: 0x10) == nil)
    #expect(DDCPacket.parseReply(reply(current: 40, max: 100, result: 1), code: 0x10) == nil)
    #expect(DDCPacket.parseReply(reply(current: 40, max: 100), code: 0x12) == nil)
    var corrupt = reply(current: 40, max: 100)
    corrupt[9] ^= 0xFF
    #expect(DDCPacket.parseReply(corrupt, code: 0x10) == nil)
    #expect(DDCPacket.parseReply(reply(current: 0, max: 0), code: 0x10) == nil)
}
