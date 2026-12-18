#include "jmremote/Client.h"

#include <atomic>
#include <chrono>
#include <cmath>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_map>

namespace {
std::atomic<bool> gRunning{ true };
void handleSigInt(int) { gRunning.store(false); }

std::string formatDisplay(const std::string& id, double norm) {
    char buf[64];
    if (id == "SOURCE_SELECT") return norm >= 0.5 ? "WAV" : "HOST";
    if (id == "HOST_GAIN" || id == "PLAYLIST_GAIN") {
        double db = -60.0 + norm * 66.0;
        std::snprintf(buf, sizeof(buf), "%+.1f dB", db);
        return buf;
    }
    if (id == "LPF_ENABLED") return norm >= 0.5 ? "ON" : "OFF";
    if (id == "LPF_FREQ") {
        double hz = 80.0 * std::pow(20000.0 / 80.0, norm);
        if (hz >= 1000.0) std::snprintf(buf, sizeof(buf), "%.2f kHz", hz / 1000.0);
        else std::snprintf(buf, sizeof(buf), "%.0f Hz", hz);
        return buf;
    }
    if (id == "TRANSPORT_PLAYING") return norm >= 0.5 ? "PLAY" : "PAUSE";
    if (id == "TRANSPORT_LOOP_ENABLED") return norm >= 0.5 ? "ON" : "OFF";
    if (id == "TRANSPORT_SEEK_NORM") {
        int sec = static_cast<int>(std::round(norm * 214.0));
        std::snprintf(buf, sizeof(buf), "%d:%02d", sec / 60, sec % 60);
        return buf;
    }
    std::snprintf(buf, sizeof(buf), "%.0f%%", norm * 100.0);
    return buf;
}
} // namespace

// --rename-after-ms <n>: n ms after start, behave as if the DAW renamed and recoloured the
// track (Client::setTrackInfo -> track.update).
int main(int argc, char** argv) {
    long renameAfterMs = -1;
    for (int i = 1; i + 1 < argc; ++i) {
        if (std::string(argv[i]) == "--rename-after-ms") renameAfterMs = std::strtol(argv[i + 1], nullptr, 10);
    }
    std::signal(SIGINT, handleSigInt);
    std::cout << "=== Mock MixCompare C++ Plugin (JmRemote PoV) ===\n";

    std::mutex stateMtx;
    std::unordered_map<std::string, double> values = {
        { "SOURCE_SELECT", 0.0 },
        { "HOST_GAIN", 60.0 / 66.0 },
        { "PLAYLIST_GAIN", 60.0 / 66.0 },
        { "LPF_ENABLED", 0.0 },
        { "LPF_FREQ", 0.65 },
        { "TRANSPORT_PLAYING", 1.0 },
        { "TRANSPORT_LOOP_ENABLED", 1.0 },
        { "TRANSPORT_SEEK_NORM", 0.15 },
    };

    jmremote::PluginRegistration reg;
    reg.instanceId = "mock-mixcompare-cpp-001";
    reg.pluginType = "mixcompare";
    reg.pluginName = "MixCompare";
    reg.pluginVersion = "3.0.10";
    reg.schemaHash = "mixcompare-3.0.10";
    reg.format = "VST3 (Mock)";
    reg.trackName = "Master";
    reg.trackColor = "#3e63dd";
    reg.nickname = "";
    reg.capabilities = { "params", "meters", "commands", "identify" };
    reg.meterLayout.levelFields = { "hostPeakL", "hostPeakR", "playlistPeakL", "playlistPeakR", "lufsM" };
    reg.initialStateJson =
        "{\"activeTrackId\":\"trk_01\",\"durationSec\":214.0,\"playlist\":["
        "{\"id\":\"trk_01\",\"title\":\"Reference_Pop_Master.wav\",\"durationSec\":214.0},"
        "{\"id\":\"trk_02\",\"title\":\"Reference_Acoustic_24bit.wav\",\"durationSec\":188.5},"
        "{\"id\":\"trk_03\",\"title\":\"Client_RoughMix_v2.wav\",\"durationSec\":201.0}"
        "]}";

    auto addParam = [&](const std::string& id, const std::string& name, const std::string& kind,
                        double defNorm, bool hasRange = false, double minR = 0, double maxR = 1,
                        const std::string& unit = "") {
        jmremote::ParamDescriptor p;
        p.id = id;
        p.name = name;
        p.kind = kind;
        p.defaultNorm = defNorm;
        p.value = values[id];
        p.hasRealRange = hasRange;
        p.minReal = minR;
        p.maxReal = maxR;
        p.unit = unit;
        p.displayText = formatDisplay(id, p.value);
        reg.params.push_back(std::move(p));
    };

    addParam("SOURCE_SELECT", "Source", "bool", 0.0);
    addParam("HOST_GAIN", "Host Gain", "float", 60.0 / 66.0, true, -60.0, 6.0, "dB");
    addParam("PLAYLIST_GAIN", "WAV Gain", "float", 60.0 / 66.0, true, -60.0, 6.0, "dB");
    addParam("LPF_ENABLED", "LPF", "bool", 0.0);
    addParam("LPF_FREQ", "LPF Freq", "float", 0.65, true, 80.0, 20000.0, "Hz");
    addParam("TRANSPORT_PLAYING", "Play", "bool", 0.0);
    addParam("TRANSPORT_LOOP_ENABLED", "Loop", "bool", 0.0);
    addParam("TRANSPORT_SEEK_NORM", "Seek", "float", 0.0, true, 0.0, 1.0);

    std::atomic<bool> metersOn{ false };
    jmremote::Client client;

    jmremote::ClientCallbacks cbs;
    cbs.onConnectionState = [](bool conn, const std::string& status) {
        std::cout << "[Connection] " << (conn ? "ONLINE" : "OFFLINE") << " - " << status << "\n";
    };
    cbs.onParamBegin = [](const std::string& id) {
        std::cout << "[Gesture] BEGIN " << id << "\n";
    };
    cbs.onParamSet = [&](const std::string& id, double norm, const std::string& origin) {
        std::string text = formatDisplay(id, norm);
        {
            std::lock_guard<std::mutex> lk(stateMtx);
            values[id] = norm;
        }
        std::cout << "[Param] " << id << " = " << norm << " (" << text << ") from " << origin << "\n";
        client.sendParamUpdates({ { id, norm, text } }, origin);
    };
    cbs.onParamEnd = [](const std::string& id) {
        std::cout << "[Gesture] END   " << id << "\n";
    };
    cbs.onMeterControl = [&](bool enabled, uint32_t hz) {
        metersOn.store(enabled);
        std::cout << "[Meter] " << (enabled ? "ENABLED" : "DISABLED") << " (" << hz << " Hz)\n";
    };
    cbs.onCommand = [&](const std::string& cmdId, const std::string& cmd, const std::string& argsJson) {
        std::cout << "[Command] " << cmd << " args=" << argsJson << "\n";
        if (cmd == "ui.identify") {
            std::cout << "  >>> FLASH PLUGIN WINDOW BORDER <<<\n";
            client.sendCommandResult(cmdId, true, "{\"identified\":true}");
            return;
        }
        if (cmd == "mixcompare.selectTrack") {
            // Echo selected trackId back to all subscribers via state.update
            size_t pos = argsJson.find("\"trackId\"");
            if (pos != std::string::npos) {
                size_t q1 = argsJson.find('"', argsJson.find(':', pos) + 1);
                size_t q2 = (q1 != std::string::npos) ? argsJson.find('"', q1 + 1) : std::string::npos;
                if (q1 != std::string::npos && q2 != std::string::npos) {
                    std::string tid = argsJson.substr(q1 + 1, q2 - q1 - 1);
                    client.sendStateUpdateJson("{\"activeTrackId\":\"" + jmremote::escapeJsonString(tid) + "\"}");
                }
            }
            client.sendCommandResult(cmdId, true);
            return;
        }
        client.sendCommandResult(cmdId, false, "{}", "COMMAND_FORBIDDEN");
    };

    client.start(std::move(reg), std::move(cbs));
    std::cout << "Running... Press Ctrl+C to stop.\n";

    auto t0 = std::chrono::steady_clock::now();
    bool renamed = false;
    while (gRunning.load()) {
        if (!renamed && renameAfterMs >= 0 &&
            std::chrono::steady_clock::now() - t0 >= std::chrono::milliseconds(renameAfterMs)) {
            renamed = true;
            client.setTrackInfo("Master (renamed)", "#30A46C");
            std::cout << "Track renamed to \"Master (renamed)\" #30a46c\n";
        }
        if (metersOn.load() && client.isConnected()) {
            double t = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
            bool playing = false;
            {
                std::lock_guard<std::mutex> lk(stateMtx);
                playing = values["TRANSPORT_PLAYING"] >= 0.5;
            }
            float base = playing ? static_cast<float>(0.55 + 0.35 * std::fabs(std::sin(t * 3.1))) : 0.04f;
            float levels[5] = {
                base * 0.92f,
                base * 0.88f,
                base * 0.95f,
                base * 0.90f,
                playing ? -14.0f : -60.0f
            };
            client.sendLevelMeter(levels, 5);
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(33));
    }

    client.stop();
    return 0;
}
