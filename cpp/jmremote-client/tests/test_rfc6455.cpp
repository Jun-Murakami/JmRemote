#include "jmremote/Types.h"

// Keep assert() active in Release builds too: this file is a test.
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>

#include <array>
#include <cstring>
#include <iostream>
#include <string>

namespace jmremote::detail {
std::array<uint8_t, 20> sha1(const uint8_t* data, size_t len);
std::string base64Encode(const uint8_t* data, size_t len);
std::vector<uint8_t> buildMaskedClientFrame(uint8_t opcode, const uint8_t* payload, size_t len, const uint8_t maskKey[4]);
} // namespace jmremote::detail

int main() {
    // 1. RFC 6455 Sec-WebSocket-Accept canonical test vector
    const std::string key = "dGhlIHNhbXBsZSBub25jZQ==";
    const std::string concat = key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    auto hash = jmremote::detail::sha1(reinterpret_cast<const uint8_t*>(concat.data()), concat.size());
    auto accept = jmremote::detail::base64Encode(hash.data(), hash.size());
    assert(accept == "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");

    // 2. Masked client frame encoding
    const uint8_t mask[4] = { 0x37, 0xFA, 0x21, 0x3D };
    const std::string hello = "Hello";
    auto frame = jmremote::detail::buildMaskedClientFrame(
        0x1, reinterpret_cast<const uint8_t*>(hello.data()), hello.size(), mask);
    assert(frame.size() == 2 + 4 + 5);
    assert(frame[0] == 0x81);
    assert(frame[1] == (0x80 | 5));
    for (size_t i = 0; i < hello.size(); ++i) {
        assert((frame[6 + i] ^ mask[i & 3]) == static_cast<uint8_t>(hello[i]));
    }

    // 3. Protocol-v1 Binary Meter Frame header
    const float levels[2] = { 0.5f, 0.75f };
    auto bin = jmremote::encodeLevelMeterFrame(7, 123, levels, 2);
    assert(bin.size() == 16 + 8);
    assert(bin[0] == 0x4A && bin[1] == 0x4D);
    assert(bin[2] == 1 && bin[3] == 1);
    uint32_t sid = 0, seq = 0, pbytes = 0;
    std::memcpy(&sid, bin.data() + 4, 4);
    std::memcpy(&seq, bin.data() + 8, 4);
    std::memcpy(&pbytes, bin.data() + 12, 4);
    assert(sid == 7 && seq == 123 && pbytes == 8);

    std::cout << "All jmremote-client RFC 6455 & protocol tests passed!\n";
    return 0;
}
