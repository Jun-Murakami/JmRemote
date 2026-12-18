#include "jmremote/Client.h"

#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <mutex>
#include <queue>
#include <random>
#include <sstream>
#include <thread>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
using SocketFd = SOCKET;
static constexpr SocketFd kInvalidSocket = INVALID_SOCKET;
#else
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
using SocketFd = int;
static constexpr SocketFd kInvalidSocket = -1;
#endif

namespace jmremote {
namespace detail {
std::array<uint8_t, 20> sha1(const uint8_t* data, size_t len);
std::string base64Encode(const uint8_t* data, size_t len);
std::vector<uint8_t> buildMaskedClientFrame(uint8_t opcode, const uint8_t* payload, size_t len, const uint8_t maskKey[4]);
} // namespace detail

namespace {

void closeSocket(SocketFd s) {
    if (s == kInvalidSocket) return;
#ifdef _WIN32
    closesocket(s);
#else
    close(s);
#endif
}

bool sendAll(SocketFd s, const uint8_t* data, size_t len) {
    size_t sent = 0;
    while (sent < len) {
        int n = static_cast<int>(::send(s, reinterpret_cast<const char*>(data + sent), static_cast<int>(len - sent), 0));
        if (n <= 0) return false;
        sent += static_cast<size_t>(n);
    }
    return true;
}

bool recvExact(SocketFd s, uint8_t* buf, size_t len) {
    size_t got = 0;
    while (got < len) {
        int n = static_cast<int>(::recv(s, reinterpret_cast<char*>(buf + got), static_cast<int>(len - got), 0));
        if (n <= 0) return false;
        got += static_cast<size_t>(n);
    }
    return true;
}

// Minimal JSON string field extractor (sufficient for flat protocol-v1 messages)
bool extractJsonString(const std::string& json, const std::string& key, std::string& out) {
    const std::string needle = "\"" + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return false;
    pos = json.find(':', pos + needle.size());
    if (pos == std::string::npos) return false;
    pos = json.find('"', pos + 1);
    if (pos == std::string::npos) return false;
    ++pos;
    std::string res;
    while (pos < json.size()) {
        char c = json[pos++];
        if (c == '\\' && pos < json.size()) {
            char next = json[pos++];
            switch (next) {
                case '"': res.push_back('"'); break;
                case '\\': res.push_back('\\'); break;
                case 'n': res.push_back('\n'); break;
                case 'r': res.push_back('\r'); break;
                case 't': res.push_back('\t'); break;
                default: res.push_back(next); break;
            }
        } else if (c == '"') {
            out = std::move(res);
            return true;
        } else {
            res.push_back(c);
        }
    }
    return false;
}

bool extractJsonNumber(const std::string& json, const std::string& key, double& out) {
    const std::string needle = "\"" + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return false;
    pos = json.find(':', pos + needle.size());
    if (pos == std::string::npos) return false;
    ++pos;
    while (pos < json.size() && (json[pos] == ' ' || json[pos] == '\t')) ++pos;
    char* endPtr = nullptr;
    double v = std::strtod(json.c_str() + pos, &endPtr);
    if (endPtr == json.c_str() + pos) return false;
    out = v;
    return true;
}

bool extractJsonBool(const std::string& json, const std::string& key, bool& out) {
    const std::string needle = "\"" + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return false;
    pos = json.find(':', pos + needle.size());
    if (pos == std::string::npos) return false;
    ++pos;
    while (pos < json.size() && (json[pos] == ' ' || json[pos] == '\t')) ++pos;
    if (json.compare(pos, 4, "true") == 0) {
        out = true;
        return true;
    }
    if (json.compare(pos, 5, "false") == 0) {
        out = false;
        return true;
    }
    return false;
}

bool extractJsonObjectRaw(const std::string& json, const std::string& key, std::string& out) {
    const std::string needle = "\"" + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return false;
    pos = json.find(':', pos + needle.size());
    if (pos == std::string::npos) return false;
    pos = json.find('{', pos + 1);
    if (pos == std::string::npos) return false;
    int depth = 0;
    bool inStr = false;
    size_t start = pos;
    for (; pos < json.size(); ++pos) {
        char c = json[pos];
        if (c == '"' && (pos == 0 || json[pos - 1] != '\\')) inStr = !inStr;
        if (inStr) continue;
        if (c == '{') ++depth;
        else if (c == '}') {
            --depth;
            if (depth == 0) {
                out = json.substr(start, pos - start + 1);
                return true;
            }
        }
    }
    return false;
}

std::string buildRegisterJson(const PluginRegistration& reg, const std::string& localSecret) {
    std::ostringstream oss;
    oss << "{\"v\":1,\"type\":\"plugin.register\",\"payload\":{"
        << "\"minV\":1,\"maxV\":1,"
        << "\"localSecret\":\"" << escapeJsonString(localSecret) << "\","
        << "\"instanceId\":\"" << escapeJsonString(reg.instanceId) << "\","
        << "\"pluginType\":\"" << escapeJsonString(reg.pluginType) << "\","
        << "\"pluginName\":\"" << escapeJsonString(reg.pluginName) << "\","
        << "\"pluginVersion\":\"" << escapeJsonString(reg.pluginVersion) << "\","
        << "\"schemaHash\":\"" << escapeJsonString(reg.schemaHash) << "\","
        << "\"format\":\"" << escapeJsonString(reg.format) << "\","
        << "\"trackName\":\"" << escapeJsonString(reg.trackName) << "\","
        << "\"nickname\":\"" << escapeJsonString(reg.nickname) << "\","
        << "\"capabilities\":[";
    for (size_t i = 0; i < reg.capabilities.size(); ++i) {
        if (i > 0) oss << ",";
        oss << "\"" << escapeJsonString(reg.capabilities[i]) << "\"";
    }
    oss << "],\"meterLayout\":{\"levelFields\":[";
    for (size_t i = 0; i < reg.meterLayout.levelFields.size(); ++i) {
        if (i > 0) oss << ",";
        oss << "\"" << escapeJsonString(reg.meterLayout.levelFields[i]) << "\"";
    }
    oss << "],\"spectrumBins\":" << reg.meterLayout.spectrumBins << "},\"params\":[";
    for (size_t i = 0; i < reg.params.size(); ++i) {
        const auto& p = reg.params[i];
        if (i > 0) oss << ",";
        oss << "{\"id\":\"" << escapeJsonString(p.id) << "\","
            << "\"name\":\"" << escapeJsonString(p.name) << "\","
            << "\"kind\":\"" << escapeJsonString(p.kind) << "\",";
        if (p.hasRealRange) {
            oss << "\"minReal\":" << p.minReal << ",\"maxReal\":" << p.maxReal << ",";
        }
        oss << "\"defaultNorm\":" << p.defaultNorm << ","
            << "\"value\":" << p.value << ","
            << "\"displayText\":\"" << escapeJsonString(p.displayText) << "\"";
        if (!p.unit.empty()) {
            oss << ",\"unit\":\"" << escapeJsonString(p.unit) << "\"";
        }
        if (!p.labels.empty()) {
            oss << ",\"labels\":[";
            for (size_t j = 0; j < p.labels.size(); ++j) {
                if (j > 0) oss << ",";
                oss << "\"" << escapeJsonString(p.labels[j]) << "\"";
            }
            oss << "]";
        }
        oss << "}";
    }
    oss << "],\"initialState\":" << (reg.initialStateJson.empty() ? "{}" : reg.initialStateJson)
        << "}}";
    return oss.str();
}

} // namespace

bool discoverLocalHub(HubDiscoveryInfo& outInfo) {
    std::string path;
#ifdef _WIN32
    char* localBuf = nullptr;
    size_t localLen = 0;
    if (_dupenv_s(&localBuf, &localLen, "LOCALAPPDATA") == 0 && localBuf != nullptr) {
        path = std::string(localBuf) + "\\JmRemote\\hub.json";
        std::free(localBuf);
    }
#elif defined(__APPLE__)
    if (const char* home = std::getenv("HOME")) {
        path = std::string(home) + "/Library/Application Support/JmRemote/hub.json";
    }
#else
    if (const char* xdg = std::getenv("XDG_RUNTIME_DIR")) {
        path = std::string(xdg) + "/jmremote/hub.json";
    } else if (const char* home = std::getenv("HOME")) {
        path = std::string(home) + "/.local/state/jmremote/hub.json";
    }
#endif
    if (path.empty()) return false;
    std::ifstream ifs(path);
    if (!ifs.is_open()) return false;
    std::ostringstream ss;
    ss << ifs.rdbuf();
    const std::string content = ss.str();

    double portNum = 0;
    std::string secret;
    std::string lanUrl;
    if (!extractJsonNumber(content, "loopbackPort", portNum) ||
        !extractJsonString(content, "localSecret", secret)) {
        return false;
    }
    extractJsonString(content, "lanUrl", lanUrl);
    outInfo.loopbackPort = static_cast<uint16_t>(portNum);
    outInfo.localSecret = std::move(secret);
    outInfo.lanUrl = std::move(lanUrl);
    return true;
}

struct Client::Impl {
    PluginRegistration reg;
    ClientCallbacks callbacks;

    std::atomic<bool> running{ false };
    std::atomic<bool> connected{ false };
    std::atomic<uint32_t> shortId{ 0 };
    std::atomic<uint32_t> meterSeq{ 0 };

    std::mutex sockMutex;
    SocketFd sock = kInvalidSocket;

    std::mutex sendMutex;
    std::queue<std::pair<uint8_t, std::vector<uint8_t>>> sendQueue;

    std::thread workerThread;
    std::mt19937 rng{ std::random_device{}() };

    Impl() {
#ifdef _WIN32
        WSADATA wsa{};
        WSAStartup(MAKEWORD(2, 2), &wsa);
#endif
    }

    ~Impl() {
        stop();
#ifdef _WIN32
        WSACleanup();
#endif
    }

    void enqueueFrame(uint8_t opcode, std::vector<uint8_t> payload) {
        std::lock_guard<std::mutex> lk(sendMutex);
        // Cap queue to prevent unbounded growth (drop oldest meter frame if full)
        if (sendQueue.size() >= 128) {
            if (opcode == 0x2) return;
            sendQueue.pop();
        }
        sendQueue.emplace(opcode, std::move(payload));
    }

    void enqueueText(const std::string& txt) {
        enqueueFrame(0x1, std::vector<uint8_t>(txt.begin(), txt.end()));
    }

    bool flushSendQueue(SocketFd s) {
        std::queue<std::pair<uint8_t, std::vector<uint8_t>>> local;
        {
            std::lock_guard<std::mutex> lk(sendMutex);
            std::swap(local, sendQueue);
        }
        while (!local.empty()) {
            auto item = std::move(local.front());
            local.pop();
            uint8_t mask[4];
            uint32_t r = rng();
            std::memcpy(mask, &r, 4);
            auto frame = detail::buildMaskedClientFrame(item.first, item.second.data(), item.second.size(), mask);
            if (!sendAll(s, frame.data(), frame.size())) {
                return false;
            }
        }
        return true;
    }

    bool performHandshake(SocketFd s, uint16_t port) {
        uint8_t keyBytes[16];
        for (int i = 0; i < 4; ++i) {
            uint32_t r = rng();
            std::memcpy(keyBytes + i * 4, &r, 4);
        }
        const std::string keyB64 = detail::base64Encode(keyBytes, 16);
        std::ostringstream req;
        req << "GET /plugin HTTP/1.1\r\n"
            << "Host: 127.0.0.1:" << port << "\r\n"
            << "Upgrade: websocket\r\n"
            << "Connection: Upgrade\r\n"
            << "Sec-WebSocket-Key: " << keyB64 << "\r\n"
            << "Sec-WebSocket-Version: 13\r\n\r\n";
        const std::string reqStr = req.str();
        if (!sendAll(s, reinterpret_cast<const uint8_t*>(reqStr.data()), reqStr.size())) {
            return false;
        }

        // Read HTTP response header until \r\n\r\n
        std::string resp;
        char ch = 0;
        while (resp.size() < 4096) {
            int n = static_cast<int>(::recv(s, &ch, 1, 0));
            if (n <= 0) return false;
            resp.push_back(ch);
            if (resp.size() >= 4 && resp.compare(resp.size() - 4, 4, "\r\n\r\n") == 0) {
                break;
            }
        }
        if (resp.find("101") == std::string::npos) return false;

        // Verify Sec-WebSocket-Accept
        const std::string concat = keyB64 + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
        auto digest = detail::sha1(reinterpret_cast<const uint8_t*>(concat.data()), concat.size());
        const std::string expectedAccept = detail::base64Encode(digest.data(), digest.size());
        return resp.find(expectedAccept) != std::string::npos;
    }

    void handleIncomingText(const std::string& txt) {
        std::string msgType;
        if (!extractJsonString(txt, "type", msgType)) return;

        if (msgType == "plugin.register.ack") {
            double sid = 0;
            if (extractJsonNumber(txt, "instanceShortId", sid)) {
                shortId.store(static_cast<uint32_t>(sid));
            }
            connected.store(true);
            if (callbacks.onConnectionState) {
                callbacks.onConnectionState(true, "Connected to JmRemote Hub");
            }
        } else if (msgType == "param.begin") {
            std::string paramId;
            if (extractJsonString(txt, "paramId", paramId) && callbacks.onParamBegin) {
                callbacks.onParamBegin(paramId);
            }
        } else if (msgType == "param.set") {
            std::string paramId;
            std::string origin;
            double val = 0.0;
            extractJsonString(txt, "originClientId", origin);
            if (extractJsonString(txt, "paramId", paramId) && extractJsonNumber(txt, "value", val)) {
                if (std::isfinite(val) && val >= 0.0 && val <= 1.0 && callbacks.onParamSet) {
                    callbacks.onParamSet(paramId, val, origin);
                }
            }
        } else if (msgType == "param.end") {
            std::string paramId;
            if (extractJsonString(txt, "paramId", paramId) && callbacks.onParamEnd) {
                callbacks.onParamEnd(paramId);
            }
        } else if (msgType == "meter.control") {
            bool enabled = false;
            double hz = 30.0;
            extractJsonNumber(txt, "hz", hz);
            if (extractJsonBool(txt, "enabled", enabled) && callbacks.onMeterControl) {
                callbacks.onMeterControl(enabled, static_cast<uint32_t>(hz));
            }
        } else if (msgType == "command.invoke") {
            std::string cmdId;
            std::string command;
            std::string argsJson = "{}";
            extractJsonString(txt, "id", cmdId);
            extractJsonObjectRaw(txt, "args", argsJson);
            if (extractJsonString(txt, "command", command) && callbacks.onCommand) {
                callbacks.onCommand(cmdId, command, argsJson);
            }
        }
    }

    void runLoop() {
        while (running.load()) {
            HubDiscoveryInfo info;
            if (!discoverLocalHub(info)) {
                if (callbacks.onConnectionState) {
                    callbacks.onConnectionState(false, "JmRemote Hub is not running");
                }
                for (int i = 0; i < 20 && running.load(); ++i) {
                    std::this_thread::sleep_for(std::chrono::milliseconds(100));
                }
                continue;
            }

            SocketFd s = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
            if (s == kInvalidSocket) {
                std::this_thread::sleep_for(std::chrono::seconds(1));
                continue;
            }

            sockaddr_in addr{};
            addr.sin_family = AF_INET;
            addr.sin_port = htons(info.loopbackPort);
            inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr);

            if (::connect(s, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0 ||
                !performHandshake(s, info.loopbackPort)) {
                closeSocket(s);
                if (callbacks.onConnectionState) {
                    callbacks.onConnectionState(false, "Waiting for JmRemote Hub...");
                }
                for (int i = 0; i < 20 && running.load(); ++i) {
                    std::this_thread::sleep_for(std::chrono::milliseconds(100));
                }
                continue;
            }

            {
                std::lock_guard<std::mutex> lk(sockMutex);
                sock = s;
            }

            // Clear stale queued messages and send plugin.register
            {
                std::lock_guard<std::mutex> lk(sendMutex);
                std::queue<std::pair<uint8_t, std::vector<uint8_t>>> empty;
                std::swap(sendQueue, empty);
            }
            enqueueText(buildRegisterJson(reg, info.localSecret));

            auto lastPing = std::chrono::steady_clock::now();

            while (running.load()) {
                if (!flushSendQueue(s)) break;

                auto now = std::chrono::steady_clock::now();
                if (now - lastPing >= std::chrono::seconds(5)) {
                    enqueueText("{\"v\":1,\"type\":\"sys.ping\",\"payload\":{}}");
                    lastPing = now;
                }

                fd_set rfds;
                FD_ZERO(&rfds);
                FD_SET(s, &rfds);
                timeval tv{};
                tv.tv_sec = 0;
                tv.tv_usec = 20000; // 20ms poll interval
                int sel = ::select(static_cast<int>(s + 1), &rfds, nullptr, nullptr, &tv);
                if (sel < 0) break;
                if (sel == 0) continue;

                uint8_t hdr[2];
                if (!recvExact(s, hdr, 2)) break;
                const uint8_t opcode = hdr[0] & 0x0Fu;
                const bool masked = (hdr[1] & 0x80u) != 0;
                uint64_t payloadLen = hdr[1] & 0x7Fu;
                if (payloadLen == 126) {
                    uint8_t ext[2];
                    if (!recvExact(s, ext, 2)) break;
                    payloadLen = (static_cast<uint64_t>(ext[0]) << 8) | ext[1];
                } else if (payloadLen == 127) {
                    uint8_t ext[8];
                    if (!recvExact(s, ext, 8)) break;
                    payloadLen = 0;
                    for (int i = 0; i < 8; ++i) payloadLen = (payloadLen << 8) | ext[i];
                }
                if (payloadLen > 512 * 1024) break;

                uint8_t maskKey[4] = { 0, 0, 0, 0 };
                if (masked && !recvExact(s, maskKey, 4)) break;

                std::vector<uint8_t> payload(static_cast<size_t>(payloadLen));
                if (payloadLen > 0 && !recvExact(s, payload.data(), static_cast<size_t>(payloadLen))) {
                    break;
                }
                if (masked) {
                    for (size_t i = 0; i < payload.size(); ++i) payload[i] ^= maskKey[i & 3u];
                }

                if (opcode == 0x8) { // Close
                    break;
                } else if (opcode == 0x9) { // Ping -> Pong
                    enqueueFrame(0xA, std::move(payload));
                } else if (opcode == 0x1) { // Text
                    handleIncomingText(std::string(payload.begin(), payload.end()));
                }
            }

            connected.store(false);
            shortId.store(0);
            {
                std::lock_guard<std::mutex> lk(sockMutex);
                closeSocket(sock);
                sock = kInvalidSocket;
            }
            if (callbacks.onMeterControl) {
                callbacks.onMeterControl(false, 0);
            }
            if (callbacks.onConnectionState) {
                callbacks.onConnectionState(false, "Disconnected from JmRemote Hub");
            }
        }
    }

    void stop() {
        running.store(false);
        {
            std::lock_guard<std::mutex> lk(sockMutex);
            if (sock != kInvalidSocket) {
                closeSocket(sock);
                sock = kInvalidSocket;
            }
        }
        if (workerThread.joinable()) {
            workerThread.join();
        }
    }
};

Client::Client() : impl_(std::make_unique<Impl>()) {}
Client::~Client() = default;

void Client::start(PluginRegistration registration, ClientCallbacks callbacks) {
    impl_->stop();
    impl_->reg = std::move(registration);
    impl_->callbacks = std::move(callbacks);
    impl_->running.store(true);
    impl_->workerThread = std::thread([this]() { impl_->runLoop(); });
}

void Client::stop() {
    impl_->stop();
}

bool Client::isConnected() const {
    return impl_->connected.load();
}

uint32_t Client::instanceShortId() const {
    return impl_->shortId.load();
}

void Client::sendParamUpdates(const std::vector<ParamChange>& changes, const std::string& originClientId) {
    if (!impl_->connected.load() || changes.empty()) return;
    std::ostringstream oss;
    oss << "{\"v\":1,\"type\":\"param.update\",\"payload\":{"
        << "\"instanceId\":\"" << escapeJsonString(impl_->reg.instanceId) << "\",";
    if (originClientId.empty()) {
        oss << "\"originClientId\":null,";
    } else {
        oss << "\"originClientId\":\"" << escapeJsonString(originClientId) << "\",";
    }
    oss << "\"changes\":[";
    for (size_t i = 0; i < changes.size(); ++i) {
        if (i > 0) oss << ",";
        oss << "{\"id\":\"" << escapeJsonString(changes[i].id) << "\","
            << "\"value\":" << changes[i].value << ","
            << "\"displayText\":\"" << escapeJsonString(changes[i].displayText) << "\"}";
    }
    oss << "]}}";
    impl_->enqueueText(oss.str());
}

void Client::sendStateUpdateJson(const std::string& patchJson) {
    if (!impl_->connected.load()) return;
    std::ostringstream oss;
    oss << "{\"v\":1,\"type\":\"state.update\",\"payload\":{"
        << "\"instanceId\":\"" << escapeJsonString(impl_->reg.instanceId) << "\","
        << "\"patch\":" << (patchJson.empty() ? "{}" : patchJson) << "}}";
    impl_->enqueueText(oss.str());
}

void Client::sendCommandResult(const std::string& cmdId, bool ok, const std::string& dataJson, const std::string& error) {
    if (!impl_->connected.load()) return;
    std::ostringstream oss;
    oss << "{\"v\":1,\"type\":\"command.result\",\"id\":\"" << escapeJsonString(cmdId) << "\",\"payload\":{"
        << "\"ok\":" << (ok ? "true" : "false") << ","
        << "\"data\":" << (dataJson.empty() ? "{}" : dataJson);
    if (!error.empty()) {
        oss << ",\"error\":\"" << escapeJsonString(error) << "\"";
    }
    oss << "}}";
    impl_->enqueueText(oss.str());
}

void Client::sendLevelMeter(const float* values, size_t count) {
    const uint32_t sid = impl_->shortId.load();
    if (!impl_->connected.load() || sid == 0 || values == nullptr || count == 0) return;
    const uint32_t seq = ++impl_->meterSeq;
    impl_->enqueueFrame(0x2, encodeLevelMeterFrame(sid, seq, values, count));
}

} // namespace jmremote
