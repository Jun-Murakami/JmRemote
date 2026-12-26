// The client's connection against a small fake hub in this process (macOS / Linux only):
// - a host with more than 1024 files open (DAWs do that) still registers, receives and reconnects;
// - a hub that keeps dropping the plugin before it is registered is not flooded with connections;
// - a hub that stops answering (or another program on its old port) is given up, and stop() does
//   not wait for it.
//
// hub.json goes to a temporary folder, so a hub running on this machine is never contacted.

#include "TestHarness.h"

#include "jmremote/Client.h"

#include <array>
#include <atomic>
#include <chrono>
#include <csignal>
#include <cstdint>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <functional>
#include <future>
#include <string>
#include <thread>
#include <vector>

#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/resource.h>
#include <sys/select.h> // FD_SETSIZE
#include <sys/socket.h>
#include <unistd.h>

namespace jmremote::detail {
std::array<uint8_t, 20> sha1(const uint8_t* data, size_t len);
std::string base64Encode(const uint8_t* data, size_t len);
} // namespace jmremote::detail

namespace {

using Clock = std::chrono::steady_clock;
using std::chrono::milliseconds;

const std::string kInstanceId = "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f";
constexpr uint32_t kShortId = 7;
constexpr size_t kMeterValues = 1024; // the largest meter frame there is

std::filesystem::path gHubDir; // where discoverLocalHub() looks, inside the temporary folder

long long msSince(Clock::time_point start) {
    return std::chrono::duration_cast<milliseconds>(Clock::now() - start).count();
}

bool waitUntil(const std::function<bool()>& condition, milliseconds timeout) {
    const auto start = Clock::now();
    while (!condition()) {
        if (Clock::now() - start >= timeout) return false;
        std::this_thread::sleep_for(milliseconds(5));
    }
    return true;
}

/// Keeps files open until every descriptor below FD_SETSIZE is taken: sockets opened later get
/// higher ones.
class ManyOpenFiles {
public:
    ManyOpenFiles() {
        rlimit limit{};
        ::getrlimit(RLIMIT_NOFILE, &limit);
        const rlim_t wanted = FD_SETSIZE + 256;
        if (limit.rlim_cur < wanted) {
            limit.rlim_cur = wanted;
            ::setrlimit(RLIMIT_NOFILE, &limit);
        }
        int fd = -1;
        while ((fd = ::open("/dev/null", O_RDONLY)) >= 0) {
            fds_.push_back(fd);
            if (fd >= FD_SETSIZE) break;
        }
        ok_ = fd >= FD_SETSIZE;
    }
    ~ManyOpenFiles() {
        for (int fd : fds_) ::close(fd);
    }
    ManyOpenFiles(const ManyOpenFiles&) = delete;
    ManyOpenFiles& operator=(const ManyOpenFiles&) = delete;

    bool ok() const { return ok_; }

private:
    std::vector<int> fds_;
    bool ok_ = false;
};

/// Serves one plugin at a time on a free loopback port, as published in hub.json.
class FakeHub {
public:
    ~FakeHub() { stop(); }

    enum class Mode {
        Register,        // like the real hub
        Drop,            // closes every connection as soon as plugin.register arrives
        SilentHandshake, // takes the connection and never answers
        StallMidFrame,   // registers the plugin, then sends the beginning of a frame only
    };
    std::atomic<Mode> mode{ Mode::Register }; // for connections from now on
    std::atomic<bool> dropPlugin{ false }; // closes the current connection once
    std::atomic<bool> stopReading{ false }; // leaves what a registered plugin sends in the socket
    std::atomic<int> connections{ 0 };
    std::atomic<int> paramUpdates{ 0 };
    std::atomic<int> meterFrames{ 0 };
    std::atomic<int> brokenFrames{ 0 };
    std::atomic<int> lowestSocket{ 1 << 30 };

    bool start() {
        listener_ = ::socket(AF_INET, SOCK_STREAM, 0);
        if (listener_ < 0) return false;
        sockaddr_in addr{};
        addr.sin_family = AF_INET;
        addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        socklen_t len = sizeof(addr);
        if (::bind(listener_, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0 ||
            ::listen(listener_, 16) != 0 ||
            ::getsockname(listener_, reinterpret_cast<sockaddr*>(&addr), &len) != 0) {
            ::close(listener_);
            listener_ = -1;
            return false;
        }
        running_ = true;
        thread_ = std::thread([this] { run(); });

        // Renamed into place: the client never sees half a file.
        const auto tmp = gHubDir / "hub.json.tmp";
        std::ofstream(tmp) << "{\"loopbackPort\":" << ntohs(addr.sin_port) << ",\"localSecret\":\""
                           << std::string(64, 'a') << "\",\"lanUrl\":\"\"}";
        std::filesystem::rename(tmp, gHubDir / "hub.json");
        return true;
    }

    /// Like a hub that quits: the connection ends and hub.json is gone.
    void stop() {
        if (!thread_.joinable()) return;
        std::filesystem::remove(gHubDir / "hub.json");
        running_ = false;
        thread_.join();
        ::close(listener_);
        listener_ = -1;
    }

private:
    int listener_ = -1;
    std::atomic<bool> running_{ false };
    std::thread thread_;

    static bool readable(int fd) {
        pollfd p{ fd, POLLIN, 0 };
        return ::poll(&p, 1, 10) > 0;
    }

    static bool readExact(int fd, void* data, size_t len) {
        auto* p = static_cast<char*>(data);
        while (len > 0) {
            const ssize_t n = ::recv(fd, p, len, 0);
            if (n <= 0) return false;
            p += n;
            len -= static_cast<size_t>(n);
        }
        return true;
    }

    static bool writeAll(int fd, const std::string& data) {
        size_t sent = 0;
        while (sent < data.size()) {
            const ssize_t n = ::send(fd, data.data() + sent, data.size() - sent, 0);
            if (n <= 0) return false;
            sent += static_cast<size_t>(n);
        }
        return true;
    }

    static bool sendText(int fd, const std::string& text) {
        std::string frame = "\x81";
        if (text.size() <= 125) {
            frame.push_back(static_cast<char>(text.size()));
        } else {
            frame.push_back(126);
            frame.push_back(static_cast<char>(text.size() >> 8));
            frame.push_back(static_cast<char>(text.size() & 0xFF));
        }
        return writeAll(fd, frame + text);
    }

    /// One masked frame from the client; its messages here are all shorter than 64 KiB.
    static bool readFrame(int fd, std::string& payload) {
        uint8_t head[2];
        if (!readExact(fd, head, 2)) return false;
        size_t len = head[1] & 0x7Fu;
        if (len == 126) {
            uint8_t ext[2];
            if (!readExact(fd, ext, 2)) return false;
            len = (static_cast<size_t>(ext[0]) << 8) | ext[1];
        }
        uint8_t mask[4];
        if (!readExact(fd, mask, 4)) return false;
        payload.assign(len, '\0');
        if (len > 0 && !readExact(fd, payload.data(), len)) return false;
        for (size_t i = 0; i < len; ++i) payload[i] = static_cast<char>(payload[i] ^ mask[i & 3u]);
        return true;
    }

    static bool handshake(int fd) {
        std::string request;
        while (request.find("\r\n\r\n") == std::string::npos) {
            char ch = 0;
            if (!readExact(fd, &ch, 1)) return false;
            request.push_back(ch);
        }
        const std::string name = "Sec-WebSocket-Key: ";
        const auto begin = request.find(name);
        if (begin == std::string::npos) return false;
        const auto valueAt = begin + name.size();
        const std::string accept =
            request.substr(valueAt, request.find("\r\n", valueAt) - valueAt) + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
        const auto digest = jmremote::detail::sha1(reinterpret_cast<const uint8_t*>(accept.data()), accept.size());
        return writeAll(fd, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                            "Sec-WebSocket-Accept: " +
                                jmremote::detail::base64Encode(digest.data(), digest.size()) + "\r\n\r\n");
    }

    void run() {
        while (running_) {
            if (!readable(listener_)) continue;
            const int fd = ::accept(listener_, nullptr, nullptr);
            if (fd < 0) continue;
            ++connections;
            if (fd < lowestSocket) lowestSocket = fd;
            serve(fd);
            ::close(fd);
        }
    }

    /// Says nothing until the client closes the connection.
    void holdSilently(int fd) {
        char ignored[4096];
        while (running_ && !dropPlugin) {
            if (readable(fd) && ::recv(fd, ignored, sizeof(ignored), 0) <= 0) return;
        }
    }

    void serve(int fd) {
        const Mode how = mode;
        dropPlugin = false;
        if (how == Mode::SilentHandshake) return holdSilently(fd);
        std::string message;
        if (!handshake(fd) || !readFrame(fd, message)) return;
        if (message.find("\"plugin.register\"") == std::string::npos || how == Mode::Drop) return;
        const std::string head = "{\"v\":1,\"ts\":1,\"type\":\"";
        const std::string instance = "\",\"payload\":{\"instanceId\":\"" + kInstanceId + "\",";
        if (!sendText(fd, head + "plugin.register.ack" + instance + "\"instanceShortId\":" + std::to_string(kShortId) +
                              ",\"hubId\":\"4c2a1f0e-9d8c-4b7a-8695-a4b3c2d1e0f9\"}}") ||
            !sendText(fd, head + "param.set" + instance +
                              "\"paramId\":\"HOST_GAIN\",\"value\":0.25,\"originClientId\":\"client-1\"}}")) {
            return;
        }
        if (how == Mode::StallMidFrame) {
            if (writeAll(fd, "\x81\x7E\x01")) holdSilently(fd); // half of the length
            return;
        }
        while (running_ && !dropPlugin) {
            if (stopReading) {
                std::this_thread::sleep_for(milliseconds(5));
                continue;
            }
            if (!readable(fd)) continue;
            if (!readFrame(fd, message)) return;
            if (message.compare(0, 2, "JM") == 0 && message.size() == 16 + kMeterValues * sizeof(float)) ++meterFrames;
            else if (message.empty() || message.front() != '{' || message.back() != '}') ++brokenFrames;
            else if (message.find("\"param.update\"") != std::string::npos) ++paramUpdates;
        }
    }
};

/// A client that counts what it is told.
struct Plugin {
    std::atomic<int> registrations{ 0 };
    std::atomic<int> disconnects{ 0 };
    std::atomic<int> paramSets{ 0 };
    jmremote::Client client; // last: its thread ends before the counters go

    void start() {
        jmremote::PluginRegistration reg;
        reg.instanceId = kInstanceId;
        reg.pluginType = "testtone";
        reg.pluginName = "TestTone";
        jmremote::ClientCallbacks cb;
        cb.onConnectionState = [this](bool connected, const std::string& status) {
            if (connected) ++registrations;
            else if (status.find("Disconnected") != std::string::npos) ++disconnects;
        };
        cb.onParamSet = [this](const std::string& id, double value, const std::string&) {
            if (id == "HOST_GAIN" && value == 0.25) ++paramSets;
        };
        client.start(std::move(reg), std::move(cb));
    }
};

/// How long stop() takes. If it waits for the hub, the hub lets go after 2 s.
long long msToStop(Plugin& plugin, FakeHub& hub) {
    const auto start = Clock::now();
    auto stopped = std::async(std::launch::async, [&] { plugin.client.stop(); });
    if (stopped.wait_for(milliseconds(2000)) != std::future_status::ready) hub.dropPlugin = true;
    stopped.wait();
    return msSince(start);
}

} // namespace

TEST_CASE(more_than_1024_open_files) {
    ManyOpenFiles files;
    REQUIRE_MSG(files.ok(), "could not open enough files (ulimit -Hn too low?)");

    FakeHub hub;
    REQUIRE(hub.start());
    Plugin plugin;
    plugin.start();

    // Registers, receives and sends.
    CHECK(waitUntil([&] { return plugin.registrations == 1; }, milliseconds(3000)));
    CHECK_EQ(plugin.client.instanceShortId(), kShortId);
    CHECK(waitUntil([&] { return plugin.paramSets == 1; }, milliseconds(1000)));
    plugin.client.sendParamUpdates({ { "HOST_GAIN", 0.5, "" } });
    CHECK(waitUntil([&] { return hub.paramUpdates == 1; }, milliseconds(1000)));
    // The hub shares the client's descriptor table, so the client's sockets are up there too.
    CHECK_MSG(hub.lowestSocket >= FD_SETSIZE, "the sockets were not above FD_SETSIZE");
    CHECK_EQ(plugin.disconnects.load(), 0);

    // The connection drops.
    hub.dropPlugin = true;
    CHECK(waitUntil([&] { return plugin.registrations == 2 && plugin.paramSets == 2; }, milliseconds(1000)));

    // The hub restarts, on another port. The client looks for hub.json every 2 s.
    hub.stop();
    CHECK(waitUntil([&] { return !plugin.client.isConnected(); }, milliseconds(1000)));
    REQUIRE(hub.start());
    CHECK(waitUntil([&] { return plugin.registrations == 3 && plugin.paramSets == 3; }, milliseconds(4000)));
    CHECK_EQ(plugin.disconnects.load(), 2);
}

TEST_CASE(unregistered_disconnects_are_spaced_out) {
    FakeHub hub;
    hub.mode = FakeHub::Mode::Drop;
    REQUIRE(hub.start());
    Plugin plugin;
    plugin.start();

    std::this_thread::sleep_for(milliseconds(3000));
    const int attempts = hub.connections;
    CHECK_MSG(attempts >= 3 && attempts <= 8, std::to_string(attempts) + " connections in 3 s");
    CHECK_EQ(plugin.registrations.load(), 0);

    // Once the hub takes the plugin, it is in within the longest pause (2 s).
    hub.mode = FakeHub::Mode::Register;
    REQUIRE(waitUntil([&] { return plugin.registrations == 1; }, milliseconds(3000)));

    // After a registration there is no pause, however often the connection drops.
    for (int i = 2; i <= 5; ++i) {
        const auto dropped = Clock::now();
        hub.dropPlugin = true;
        REQUIRE(waitUntil([&] { return plugin.registrations == i; }, milliseconds(3000)));
        CHECK_MSG(msSince(dropped) < 500, std::to_string(msSince(dropped)) + " ms to reconnect");
    }
}

TEST_CASE(stop_does_not_wait_for_the_pause) {
    FakeHub hub;
    hub.mode = FakeHub::Mode::Drop;
    REQUIRE(hub.start());
    Plugin plugin;
    plugin.start();
    std::this_thread::sleep_for(milliseconds(1700)); // now in a pause of more than a second

    const auto ms = msToStop(plugin, hub);
    CHECK_MSG(ms < 500, std::to_string(ms) + " ms to stop");
}

TEST_CASE(stop_does_not_wait_for_a_handshake) {
    FakeHub hub;
    hub.mode = FakeHub::Mode::SilentHandshake;
    REQUIRE(hub.start());
    Plugin plugin;
    plugin.start();
    CHECK(waitUntil([&] { return hub.connections == 1; }, milliseconds(3000)));
    std::this_thread::sleep_for(milliseconds(100));

    const auto ms = msToStop(plugin, hub);
    CHECK_MSG(ms < 500, std::to_string(ms) + " ms to stop");
}

TEST_CASE(stop_does_not_wait_for_the_rest_of_a_frame) {
    FakeHub hub;
    hub.mode = FakeHub::Mode::StallMidFrame;
    REQUIRE(hub.start());
    Plugin plugin;
    plugin.start();
    CHECK(waitUntil([&] { return plugin.paramSets == 1; }, milliseconds(3000)));
    std::this_thread::sleep_for(milliseconds(100));

    const auto ms = msToStop(plugin, hub);
    CHECK_MSG(ms < 500, std::to_string(ms) + " ms to stop");
}

TEST_CASE(a_hub_that_stops_reading_for_a_while) {
    FakeHub hub;
    REQUIRE(hub.start());
    Plugin plugin;
    plugin.start();
    CHECK(waitUntil([&] { return plugin.registrations == 1; }, milliseconds(3000)));

    // Up to 26 MB in a second: more than the sockets buffer, so frames get stuck half sent.
    const auto sendTooMuch = [&] {
        const std::vector<float> levels(kMeterValues, 0.5f);
        for (int i = 0; i < 50; ++i) {
            for (int k = 0; k < 128; ++k) plugin.client.sendLevelMeter(levels.data(), levels.size());
            std::this_thread::sleep_for(milliseconds(20));
        }
    };
    hub.stopReading = true;
    sendTooMuch();
    hub.stopReading = false;

    // The rest follows, in one piece. (A full queue drops meter frames, so wait before the text.)
    CHECK(waitUntil([&] { return hub.meterFrames >= 128; }, milliseconds(3000)));
    std::this_thread::sleep_for(milliseconds(300));
    plugin.client.sendParamUpdates({ { "HOST_GAIN", 0.5, "" } });
    CHECK(waitUntil([&] { return hub.paramUpdates == 1; }, milliseconds(3000)));
    CHECK_EQ(hub.brokenFrames.load(), 0);
    CHECK_EQ(plugin.disconnects.load(), 0);

    // stop() does not wait for the hub to read on.
    hub.stopReading = true;
    sendTooMuch();
    const auto ms = msToStop(plugin, hub);
    CHECK_MSG(ms < 500, std::to_string(ms) + " ms to stop");
}

TEST_CASE(a_hub_that_stops_answering_is_given_up) {
    FakeHub hub;
    hub.mode = FakeHub::Mode::StallMidFrame;
    REQUIRE(hub.start());
    Plugin plugin;
    plugin.start();
    CHECK(waitUntil([&] { return plugin.registrations == 1; }, milliseconds(3000)));

    // In the middle of a frame: given up after 5 s, and tried again at once.
    hub.mode = FakeHub::Mode::SilentHandshake;
    CHECK(waitUntil([&] { return plugin.disconnects == 1 && hub.connections == 2; }, milliseconds(7000)));

    // In the handshake: given up after 5 s, and tried again after the usual 2 s.
    hub.mode = FakeHub::Mode::Register;
    CHECK(waitUntil([&] { return plugin.registrations == 2; }, milliseconds(9000)));

    const auto ms = msToStop(plugin, hub);
    CHECK_MSG(ms < 500, std::to_string(ms) + " ms to stop");
}

int main() {
    std::signal(SIGPIPE, SIG_IGN); // the fake hub may write to a client that is gone

    std::string dir = (std::filesystem::temp_directory_path() / "jmremote-test-XXXXXX").string();
    if (::mkdtemp(dir.data()) == nullptr) {
        std::cerr << "could not create a temporary folder\n";
        return 1;
    }
    ::setenv("HOME", dir.c_str(), 1);
    ::setenv("XDG_RUNTIME_DIR", dir.c_str(), 1);
#ifdef __APPLE__
    gHubDir = std::filesystem::path(dir) / "Library/Application Support/JmRemote";
#else
    gHubDir = std::filesystem::path(dir) / "jmremote";
#endif
    std::filesystem::create_directories(gHubDir);

    const int result = testharness::runAll();
    std::error_code ignored;
    std::filesystem::remove_all(dir, ignored);
    return result;
}
