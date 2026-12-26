#include "jmremote/Client.h"

#include "Json.h"
#include "Protocol.h"

#include <array>
#include <atomic>
#include <cerrno>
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
static constexpr int kShutdownBoth = SD_BOTH;
#else
#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>
using SocketFd = int;
static constexpr SocketFd kInvalidSocket = -1;
static constexpr int kShutdownBoth = SHUT_RDWR;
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

// The client waits for the hub in steps of kWaitStepMs, so that stop() is never held up. In the
// middle of something (connect, handshake, a frame) it gives up after kPeerTimeout without progress:
// the hub hangs, or another program has its port now.
constexpr int kWaitStepMs = 20;
constexpr std::chrono::seconds kPeerTimeout{ 5 };

void closeSocket(SocketFd s) {
#ifdef _WIN32
    closesocket(s);
#else
    close(s);
#endif
}

// The socket never blocks: connect, send and recv return at once.
SocketFd openSocket() {
    const SocketFd s = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == kInvalidSocket) return s;
#ifdef SO_NOSIGPIPE
    const int on = 1;
    ::setsockopt(s, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof(on));
#endif
#ifdef _WIN32
    u_long nonBlocking = 1;
    const bool ok = ::ioctlsocket(s, FIONBIO, &nonBlocking) == 0;
#else
    const int flags = ::fcntl(s, F_GETFL, 0);
    const bool ok = flags >= 0 && ::fcntl(s, F_SETFL, flags | O_NONBLOCK) == 0;
#endif
    if (ok) return s;
    closeSocket(s);
    return kInvalidSocket;
}

// After a failed call: nothing is wrong, the socket is only not ready yet.
bool notReadyYet() {
#ifdef _WIN32
    return WSAGetLastError() == WSAEWOULDBLOCK;
#else
    return errno == EAGAIN || errno == EWOULDBLOCK || errno == EINPROGRESS || errno == EINTR;
#endif
}

enum class WaitFor { Read, Write }; // Write also: until a connect has finished

// One step of waiting: > 0 ready (or the connection has ended), 0 not yet, < 0 error.
int waitStep(SocketFd s, WaitFor what) {
#ifdef _WIN32
    // Winsock's fd_set is a list of sockets, so any socket value fits.
    fd_set ready;
    FD_ZERO(&ready);
    FD_SET(s, &ready);
    fd_set failed = ready; // where a connect that failed shows up
    timeval tv{};
    tv.tv_usec = kWaitStepMs * 1000;
    // The first argument is ignored.
    return what == WaitFor::Read ? ::select(0, &ready, nullptr, nullptr, &tv)
                                 : ::select(0, nullptr, &ready, &failed, &tv);
#else
    // Not select(): elsewhere fd_set only has room for descriptors below FD_SETSIZE (1024), and a
    // host with many files open gives out higher ones.
    pollfd p{};
    p.fd = s;
    p.events = what == WaitFor::Read ? POLLIN : POLLOUT;
    const int n = ::poll(&p, 1, kWaitStepMs);
    return n < 0 && errno == EINTR ? 0 : n;
#endif
}

// false: stopped, no progress for kPeerTimeout, or an error.
bool waitReady(SocketFd s, WaitFor what, const std::atomic<bool>& running) {
    const auto giveUp = std::chrono::steady_clock::now() + kPeerTimeout;
    while (running.load()) {
        const int ready = waitStep(s, what);
        if (ready != 0) return ready > 0;
        if (std::chrono::steady_clock::now() >= giveUp) return false;
    }
    return false;
}

bool connectTo(SocketFd s, const sockaddr_in& addr, const std::atomic<bool>& running) {
    if (::connect(s, reinterpret_cast<const sockaddr*>(&addr), sizeof(addr)) == 0) return true;
    if (!notReadyYet() || !waitReady(s, WaitFor::Write, running)) return false;
    int error = 0;
    socklen_t len = sizeof(error);
    return ::getsockopt(s, SOL_SOCKET, SO_ERROR, reinterpret_cast<char*>(&error), &len) == 0 && error == 0;
}

bool sendAll(SocketFd s, const uint8_t* data, size_t len, const std::atomic<bool>& running) {
    size_t sent = 0;
    while (sent < len) {
        int n = static_cast<int>(::send(s, reinterpret_cast<const char*>(data + sent), static_cast<int>(len - sent), kSendFlags));
        if (n > 0) {
            sent += static_cast<size_t>(n);
        } else if (n == 0 || !notReadyYet() || !waitReady(s, WaitFor::Write, running)) {
            return false;
        }
    }
    return true;
}

bool recvExact(SocketFd s, uint8_t* buf, size_t len, const std::atomic<bool>& running) {
    size_t got = 0;
    while (got < len) {
        int n = static_cast<int>(::recv(s, reinterpret_cast<char*>(buf + got), static_cast<int>(len - got), 0));
        if (n > 0) {
            got += static_cast<size_t>(n);
        } else if (n == 0 || !notReadyYet() || !waitReady(s, WaitFor::Read, running)) {
            return false;
        }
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

    // The worker's socket while it has one. Only the worker closes it: once closed, its number may
    // belong to one of the host's own files. stop() shuts it down, which ends a wait at once.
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
            if (!sendAll(s, frame.data(), frame.size(), running)) {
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
        if (!sendAll(s, reinterpret_cast<const uint8_t*>(reqStr.data()), reqStr.size(), running)) {
            return false;
        }

        // Read HTTP response header until \r\n\r\n
        std::string resp;
        uint8_t ch = 0;
        while (resp.size() < 4096) {
            if (!recvExact(s, &ch, 1, running)) return false;
            resp.push_back(static_cast<char>(ch));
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

    void closeSock() {
        std::lock_guard<std::mutex> lk(sockMutex);
        closeSocket(sock);
        sock = kInvalidSocket;
    }

    // Between two attempts; stop() ends it early.
    void pause(int tenthsOfASecond) {
        for (int i = 0; i < tenthsOfASecond && running.load(); ++i) {
            std::this_thread::sleep_for(std::chrono::milliseconds(100));
        }
    }

    void runLoop() {
        // Pause before the next attempt when a connection ended without a registration, in
        // tenths of a second. It doubles up to the 2 s of the other waits below; a registration resets it.
        int retryPause = 1;
        while (running.load()) {
            HubDiscoveryInfo info;
            if (!discoverLocalHub(info)) {
                if (callbacks.onConnectionState) {
                    callbacks.onConnectionState(false, "JmRemote Hub is not running");
                }
                pause(20);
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
                pause(20);
                continue;
            }

            SocketFd s = openSocket();
            if (s == kInvalidSocket) {
                pause(10);
                continue;
            }
            {
                std::lock_guard<std::mutex> lk(sockMutex);
                sock = s;
            }

            sockaddr_in addr{};
            addr.sin_family = AF_INET;
            addr.sin_port = htons(info.loopbackPort);
            inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr);

            if (!connectTo(s, addr, running) || !performHandshake(s, info.loopbackPort)) {
                closeSock();
                if (callbacks.onConnectionState) {
                    callbacks.onConnectionState(false, "Waiting for JmRemote Hub...");
                }
                pause(20);
                continue;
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

                const int ready = waitStep(s, WaitFor::Read);
                if (ready < 0) break;
                if (ready == 0) continue;

                uint8_t hdr[2];
                if (!recvExact(s, hdr, 2, running)) break;
                const uint8_t opcode = hdr[0] & 0x0Fu;
                const bool masked = (hdr[1] & 0x80u) != 0;
                uint64_t payloadLen = hdr[1] & 0x7Fu;
                if (payloadLen == 126) {
                    uint8_t ext[2];
                    if (!recvExact(s, ext, 2, running)) break;
                    payloadLen = (static_cast<uint64_t>(ext[0]) << 8) | ext[1];
                } else if (payloadLen == 127) {
                    uint8_t ext[8];
                    if (!recvExact(s, ext, 8, running)) break;
                    payloadLen = 0;
                    for (int i = 0; i < 8; ++i) payloadLen = (payloadLen << 8) | ext[i];
                }
                if (payloadLen > 512 * 1024) break;

                uint8_t maskKey[4] = { 0, 0, 0, 0 };
                if (masked && !recvExact(s, maskKey, 4, running)) break;

                std::vector<uint8_t> payload(static_cast<size_t>(payloadLen));
                if (payloadLen > 0 && !recvExact(s, payload.data(), static_cast<size_t>(payloadLen), running)) {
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

            const bool wasRegistered = connected.exchange(false);
            shortId.store(0);
            closeSock();
            if (callbacks.onMeterControl) {
                callbacks.onMeterControl(false, 0);
            }
            if (callbacks.onConnectionState) {
                callbacks.onConnectionState(false, "Disconnected from JmRemote Hub");
            }
            if (wasRegistered) {
                retryPause = 1; // and reconnect at once
            } else {
                pause(retryPause);
                retryPause = retryPause < 10 ? retryPause * 2 : 20;
            }
        }
    }

    void stop() {
        running.store(false);
        {
            std::lock_guard<std::mutex> lk(sockMutex);
            if (sock != kInvalidSocket) ::shutdown(sock, kShutdownBoth);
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
