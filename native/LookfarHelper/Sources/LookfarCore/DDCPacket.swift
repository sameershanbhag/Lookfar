import Foundation

/// DDC/CI packets for VESA MCCS "Set VCP" and "Get VCP" over I²C (chip address 0x37).
/// The host writes with source address 0x51; the display's reply is checked against host 0x50.
public enum DDCPacket {
    public static let chipAddress: UInt32 = 0x37
    public static let dataAddress: UInt32 = 0x51
    public static let brightness: UInt8 = 0x10

    static let displayAddress: UInt8 = 0x6E
    static let hostReplyAddress: UInt8 = 0x50

    static func checksum(_ bytes: [UInt8], seed: UInt8) -> UInt8 {
        bytes.reduce(seed) { $0 ^ $1 }
    }

    /// Length byte, opcode 0x03, VCP code, value high, value low, checksum.
    public static func setVCP(_ code: UInt8, value: UInt16) -> [UInt8] {
        let body: [UInt8] = [0x84, 0x03, code, UInt8(value >> 8), UInt8(value & 0xFF)]
        return body + [checksum(body, seed: displayAddress ^ UInt8(dataAddress))]
    }

    /// Length byte, opcode 0x01, VCP code, checksum.
    public static func getVCP(_ code: UInt8) -> [UInt8] {
        let body: [UInt8] = [0x82, 0x01, code]
        return body + [checksum(body, seed: displayAddress ^ UInt8(dataAddress))]
    }

    /// Parses a Get VCP reply:
    /// [0x6E, 0x88, 0x02, result, code, type, max hi, max lo, current hi, current lo, checksum].
    public static func parseReply(_ bytes: [UInt8], code: UInt8) -> (current: Int, max: Int)? {
        guard bytes.count >= 11,
              bytes[1] & 0x7F >= 8,
              bytes[2] == 0x02,
              bytes[3] == 0x00,
              bytes[4] == code,
              checksum(Array(bytes[0..<10]), seed: hostReplyAddress) == bytes[10]
        else { return nil }
        let max = Int(bytes[6]) << 8 | Int(bytes[7])
        let current = Int(bytes[8]) << 8 | Int(bytes[9])
        guard max > 0 else { return nil }
        return (current, max)
    }
}
