#include "jmremote/Types.h"

#include <array>
#include <cstring>

namespace jmremote {
namespace detail {

// Minimal SHA-1 (RFC 3174) strictly for RFC 6455 Sec-WebSocket-Accept verification.
std::array<uint8_t, 20> sha1(const uint8_t* data, size_t len) {
    uint32_t h0 = 0x67452301u;
    uint32_t h1 = 0xEFCDAB89u;
    uint32_t h2 = 0x98BADCFEu;
    uint32_t h3 = 0x10325476u;
    uint32_t h4 = 0xC3D2E1F0u;

    uint64_t bitLen = static_cast<uint64_t>(len) * 8u;
    std::vector<uint8_t> msg(data, data + len);
    msg.push_back(0x80u);
    while ((msg.size() % 64u) != 56u) {
        msg.push_back(0x00u);
    }
    for (int i = 7; i >= 0; --i) {
        msg.push_back(static_cast<uint8_t>((bitLen >> (i * 8)) & 0xFFu));
    }

    auto rol = [](uint32_t v, unsigned bits) -> uint32_t {
        return (v << bits) | (v >> (32u - bits));
    };

    for (size_t offset = 0; offset < msg.size(); offset += 64u) {
        uint32_t w[80];
        for (int i = 0; i < 16; ++i) {
            w[i] = (static_cast<uint32_t>(msg[offset + i * 4]) << 24) |
                   (static_cast<uint32_t>(msg[offset + i * 4 + 1]) << 16) |
                   (static_cast<uint32_t>(msg[offset + i * 4 + 2]) << 8) |
                   static_cast<uint32_t>(msg[offset + i * 4 + 3]);
        }
        for (int i = 16; i < 80; ++i) {
            w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        }

        uint32_t a = h0, b = h1, c = h2, d = h3, e = h4;
        for (int i = 0; i < 80; ++i) {
            uint32_t f = 0, k = 0;
            if (i < 20) {
                f = (b & c) | ((~b) & d);
                k = 0x5A827999u;
            } else if (i < 40) {
                f = b ^ c ^ d;
                k = 0x6ED9EBA1u;
            } else if (i < 60) {
                f = (b & c) | (b & d) | (c & d);
                k = 0x8F1BBCDCu;
            } else {
                f = b ^ c ^ d;
                k = 0xCA62C1D6u;
            }
            uint32_t temp = rol(a, 5) + f + e + k + w[i];
            e = d;
            d = c;
            c = rol(b, 30);
            b = a;
            a = temp;
        }
        h0 += a;
        h1 += b;
        h2 += c;
        h3 += d;
        h4 += e;
    }

    std::array<uint8_t, 20> out{};
    const uint32_t hs[5] = { h0, h1, h2, h3, h4 };
    for (int i = 0; i < 5; ++i) {
        out[i * 4 + 0] = static_cast<uint8_t>((hs[i] >> 24) & 0xFFu);
        out[i * 4 + 1] = static_cast<uint8_t>((hs[i] >> 16) & 0xFFu);
        out[i * 4 + 2] = static_cast<uint8_t>((hs[i] >> 8) & 0xFFu);
        out[i * 4 + 3] = static_cast<uint8_t>(hs[i] & 0xFFu);
    }
    return out;
}

std::string base64Encode(const uint8_t* data, size_t len) {
    static constexpr char kTable[] =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    out.reserve(((len + 2) / 3) * 4);
    for (size_t i = 0; i < len; i += 3) {
        uint32_t n = static_cast<uint32_t>(data[i]) << 16;
        if (i + 1 < len) n |= static_cast<uint32_t>(data[i + 1]) << 8;
        if (i + 2 < len) n |= static_cast<uint32_t>(data[i + 2]);
        out.push_back(kTable[(n >> 18) & 63]);
        out.push_back(kTable[(n >> 12) & 63]);
        out.push_back(i + 1 < len ? kTable[(n >> 6) & 63] : '=');
        out.push_back(i + 2 < len ? kTable[n & 63] : '=');
    }
    return out;
}

std::vector<uint8_t> buildMaskedClientFrame(uint8_t opcode, const uint8_t* payload, size_t len, const uint8_t maskKey[4]) {
    std::vector<uint8_t> frame;
    frame.reserve(14 + len);
    frame.push_back(static_cast<uint8_t>(0x80u | (opcode & 0x0Fu))); // FIN=1
    if (len <= 125) {
        frame.push_back(static_cast<uint8_t>(0x80u | len));
    } else if (len <= 65535) {
        frame.push_back(0x80u | 126u);
        frame.push_back(static_cast<uint8_t>((len >> 8) & 0xFFu));
        frame.push_back(static_cast<uint8_t>(len & 0xFFu));
    } else {
        frame.push_back(0x80u | 127u);
        uint64_t len64 = static_cast<uint64_t>(len);
        for (int i = 7; i >= 0; --i) {
            frame.push_back(static_cast<uint8_t>((len64 >> (i * 8)) & 0xFFu));
        }
    }
    for (int i = 0; i < 4; ++i) frame.push_back(maskKey[i]);
    for (size_t i = 0; i < len; ++i) {
        frame.push_back(static_cast<uint8_t>(payload[i] ^ maskKey[i & 3u]));
    }
    return frame;
}

} // namespace detail

namespace {

std::vector<uint8_t> binaryFrameHeader(uint8_t frameType, uint32_t instanceShortId, uint32_t seq, uint32_t payloadBytes) {
    std::vector<uint8_t> buf(16 + payloadBytes);
    buf[0] = 0x4A; // 'J'
    buf[1] = 0x4D; // 'M'
    buf[2] = 1;    // Version
    buf[3] = frameType;
    auto writeU32 = [&](size_t off, uint32_t v) {
        buf[off + 0] = static_cast<uint8_t>(v & 0xFFu);
        buf[off + 1] = static_cast<uint8_t>((v >> 8) & 0xFFu);
        buf[off + 2] = static_cast<uint8_t>((v >> 16) & 0xFFu);
        buf[off + 3] = static_cast<uint8_t>((v >> 24) & 0xFFu);
    };
    writeU32(4, instanceShortId);
    writeU32(8, seq);
    writeU32(12, payloadBytes);
    return buf;
}

} // namespace

std::vector<uint8_t> encodeSpectrumFrame(uint32_t instanceShortId, uint32_t seq, const uint8_t* bins, size_t count) {
    auto buf = binaryFrameHeader(2, instanceShortId, seq, static_cast<uint32_t>(count));
    if (bins != nullptr && count > 0) std::memcpy(buf.data() + 16, bins, count);
    return buf;
}

uint8_t spectrumDbToByte(float db) {
    if (!(db > -100.0f)) return 0; // also NaN
    if (db >= 0.0f) return 255;
    return static_cast<uint8_t>((db + 100.0f) * (255.0f / 100.0f) + 0.5f);
}

std::vector<uint8_t> encodeLevelMeterFrame(uint32_t instanceShortId, uint32_t seq, const float* values, size_t count) {
    const uint32_t payloadBytes = static_cast<uint32_t>(count * sizeof(float));
    std::vector<uint8_t> buf(16 + payloadBytes);
    buf[0] = 0x4A; // 'J'
    buf[1] = 0x4D; // 'M'
    buf[2] = 1;    // Version
    buf[3] = 1;    // FrameType 1: Level/GR
    auto writeU32 = [&](size_t off, uint32_t v) {
        buf[off + 0] = static_cast<uint8_t>(v & 0xFFu);
        buf[off + 1] = static_cast<uint8_t>((v >> 8) & 0xFFu);
        buf[off + 2] = static_cast<uint8_t>((v >> 16) & 0xFFu);
        buf[off + 3] = static_cast<uint8_t>((v >> 24) & 0xFFu);
    };
    writeU32(4, instanceShortId);
    writeU32(8, seq);
    writeU32(12, payloadBytes);
    // float32 little-endian regardless of host byte order
    for (size_t i = 0; values != nullptr && i < count; ++i) {
        uint32_t bits = 0;
        std::memcpy(&bits, &values[i], sizeof(bits));
        writeU32(16 + i * 4, bits);
    }
    return buf;
}

} // namespace jmremote
