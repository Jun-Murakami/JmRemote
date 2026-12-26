#include "jmremote/Client.h"

#include "Json.h"
#include "Protocol.h"

#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <locale>
#include <mutex>
#include <queue>
#include <random>
#include <sstream>
#include <string_view>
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

// Writing to a hub that just died must fail, not raise SIGPIPE: its default action would end the
// host. Linux takes a flag per send, macOS an option on the socket (openSocket), Windows has no
// such signal.
#ifdef MSG_NOSIGNAL
static constexpr int kSendFlags = MSG_NOSIGNAL;
#else
static constexpr int kSendFlags = 0;
#endif

namespace jmremote {
namespace detail {
std::array<uint8_t, 20> sha1(const uint8_t* data, size_t len);
std::string base64Encode(const uint8_t* data, size_t len);
std::vector<uint8_t> buildMaskedClientFrame(uint8_t opcode, const uint8_t* payload, size_t len, const uint8_t maskKey[4]);

// In a sandboxed host (GarageBand) HOME is the host's container,
// <home>/Library/Containers/<bundle id>/Data. The hub runs outside the sandbox and writes to the
// user's own home, so look there. Any other HOME stays as it is: the products' tests point it at a
// temporary folder to stay away from a running hub.
std::string homeOutsideContainer(const std::string& home) {
    const auto pos = home.find("/Library/Containers/");
    return pos == std::string::npos || pos == 0 ? home : home.substr(0, pos);
}
} // namespace detail

namespace {

SocketFd openSocket() {
    const SocketFd s = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
#ifdef SO_NOSIGPIPE
    if (s != kInvalidSocket) {
        const int on = 1;
        ::setsockopt(s, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof(on));
    }
#endif
    return s;
}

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
        int n = static_cast<int>(::send(s, reinterpret_cast<const char*>(data + sent), static_cast<int>(len - sent), kSendFlags));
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
        path = detail::homeOutsideContainer(home) + "/Library/Application Support/JmRemote/hub.json";
    }
#else
    // An empty XDG_RUNTIME_DIR counts as unset, as in the hub (user_state_dir).
    if (const char* xdg = std::getenv("XDG_RUNTIME_DIR"); xdg != nullptr && *xdg != '\0') {
        path = std::string(xdg) + "/jmremote/hub.json";
    } else if (const char* home = std::getenv("HOME")) {
        path = std::string(home) + "/.local/state/jmremote/hub.json";
    }
#endif
    if (path.empty()) return false;
    std::ifstream ifs(path, std::ios::binary);
    if (!ifs.is_open()) return false;
    std::ostringstream ss;
    ss << ifs.rdbuf();
    const std::string fileText = ss.str();
    std::string_view content = fileText;
    // Tolerate a UTF-8 BOM in case the file was touched by an editor.
    const std::string_view bom = "\xEF\xBB\xBF";
    if (content.substr(0, bom.size()) == bom) content.remove_prefix(bom.size());

    const auto doc = detail::parseJson(content);
    if (!doc || !doc->isObject()) return false;
    const detail::JsonValue* port = doc->find("loopbackPort");
    const detail::JsonValue* secret = doc->find("localSecret");
    const detail::JsonValue* lanUrl = doc->find("lanUrl");
    if (port == nullptr || !port->isNumber() || secret == nullptr || !secret->isString() || secret->asString().empty()) {
        return false;
    }
    const double portNum = port->asNumber();
    if (!(portNum >= 1.0 && portNum <= 65535.0) || std::floor(portNum) != portNum) return false;

    outInfo.loopbackPort = static_cast<uint16_t>(portNum);
    outInfo.localSecret = secret->asString();
    outInfo.lanUrl = (lanUrl != nullptr && lanUrl->isString()) ? lanUrl->asString() : std::string();
    return true;
}

struct Client::Impl {
    // reg is written by start() before the worker exists; afterwards only trackName /
    // trackColor change (setTrackInfo), under regMutex. Lock order: regMutex, then sendMutex.
    std::mutex regMutex;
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
        req.imbue(std::locale::classic()); // no digit grouping in the port, whatever the host's locale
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
        // Invalid messages and unknown types are dropped without invoking any callback.
        detail::dispatchHubMessage(txt, callbacks, [this](uint32_t sid) {
            shortId.store(sid);
            connected.store(true);
        });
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

            std::optional<std::string> registerJson;
            {
                std::lock_guard<std::mutex> rl(regMutex);
                registerJson = detail::encodePluginRegister(reg, info.localSecret);
            }
            if (!registerJson) {
                if (callbacks.onConnectionState) {
                    callbacks.onConnectionState(false, "Cannot register with JmRemote Hub (invalid registration data)");
                }
                for (int i = 0; i < 20 && running.load(); ++i) {
                    std::this_thread::sleep_for(std::chrono::milliseconds(100));
                }
                continue;
            }

            SocketFd s = openSocket();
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

            // Clear stale queued messages and send plugin.register. The registration is encoded
            // again under regMutex: a setTrackInfo() before this point is in it, one after it is
            // queued behind it as track.update.
            {
                std::lock_guard<std::mutex> rl(regMutex);
                if (auto latest = detail::encodePluginRegister(reg, info.localSecret)) registerJson = std::move(latest);
                std::lock_guard<std::mutex> lk(sendMutex);
                std::queue<std::pair<uint8_t, std::vector<uint8_t>>> empty;
                std::swap(sendQueue, empty);
                sendQueue.emplace(static_cast<uint8_t>(0x1), std::vector<uint8_t>(registerJson->begin(), registerJson->end()));
            }

            auto lastPing = std::chrono::steady_clock::now();

            while (running.load()) {
                if (!flushSendQueue(s)) break;

                auto now = std::chrono::steady_clock::now();
                if (now - lastPing >= std::chrono::seconds(5)) {
                    enqueueText(detail::encodeSysPing());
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
    {
        std::lock_guard<std::mutex> rl(impl_->regMutex);
        impl_->reg = std::move(registration);
    }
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
    for (auto& text : detail::encodeParamUpdates(impl_->reg.instanceId, changes, originClientId)) {
        impl_->enqueueText(text);
    }
}

void Client::sendStateUpdateJson(const std::string& patchJson) {
    if (!impl_->connected.load()) return;
    // A patch that is not a JSON object is not sent.
    if (auto text = detail::encodeStateUpdate(impl_->reg.instanceId, patchJson)) {
        impl_->enqueueText(*text);
    }
}

void Client::sendCommandResult(const std::string& cmdId, bool ok, const std::string& dataJson, const std::string& error) {
    if (!impl_->connected.load()) return;
    if (auto text = detail::encodeCommandResult(cmdId, ok, dataJson, error)) {
        impl_->enqueueText(*text);
    }
}

void Client::setTrackInfo(const std::string& trackName, const std::string& trackColor) {
    std::lock_guard<std::mutex> rl(impl_->regMutex);
    if (impl_->reg.trackName == trackName && impl_->reg.trackColor == trackColor) return;
    impl_->reg.trackName = trackName;
    impl_->reg.trackColor = trackColor;
    // Queued while running; a connection that is not up yet clears the queue and registers
    // with the new values instead.
    if (!impl_->running.load()) return;
    if (auto text = detail::encodeTrackUpdate(impl_->reg.instanceId, trackName, trackColor)) {
        impl_->enqueueText(*text);
    }
}

void Client::sendLevelMeter(const float* values, size_t count) {
    const uint32_t sid = impl_->shortId.load();
    if (!impl_->connected.load() || sid == 0 || values == nullptr || count == 0) return;
    if (count * sizeof(float) > detail::kMaxBinaryPayloadBytes) return; // the hub drops larger frames
    const uint32_t seq = ++impl_->meterSeq;
    impl_->enqueueFrame(0x2, encodeLevelMeterFrame(sid, seq, values, count));
}

void Client::sendSpectrum(const uint8_t* bins, size_t count) {
    const uint32_t sid = impl_->shortId.load();
    if (!impl_->connected.load() || sid == 0 || bins == nullptr || count == 0) return;
    if (count > detail::kMaxBinaryPayloadBytes) return; // the hub drops larger frames
    // One sequence for both frame types: the phone orders all meter frames by it.
    const uint32_t seq = ++impl_->meterSeq;
    impl_->enqueueFrame(0x2, encodeSpectrumFrame(sid, seq, bins, count));
}

} // namespace jmremote
