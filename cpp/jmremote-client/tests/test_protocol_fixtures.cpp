// Conformance tests against protocol/fixtures (the single source of truth, ADR-06).
//
//  - every valid/hub-to-plugin fixture decodes, with each decoded field checked;
//  - every invalid/hub-to-plugin fixture is rejected and invokes no callback;
//  - the plugin -> hub encoders reproduce every valid/plugin-to-hub fixture (compared as parsed
//    JSON) and cannot produce the shapes in invalid/plugin-to-hub;
//  - encodeLevelMeterFrame reproduces binary/valid level frames byte for byte.
//
// New fixtures must be accompanied by expectations here: a fixture without one fails the test.

#include "Json.h"
#include "Protocol.h"
#include "TestHarness.h"
#include "TestLocale.h"

#include "jmremote/Client.h"
#include "jmremote/Types.h"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <functional>
#include <limits>
#include <map>
#include <set>
#include <sstream>
#include <string>
#include <vector>

namespace jmremote {
namespace detail {
std::string homeOutsideContainer(const std::string& home);
} // namespace detail
} // namespace jmremote

#ifndef JMREMOTE_PROTOCOL_DIR
#error "JMREMOTE_PROTOCOL_DIR must point at the JmRemote protocol/ directory"
#endif

namespace fs = std::filesystem;
using namespace jmremote::detail;

namespace {

const std::string kInstanceId = "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f";

fs::path protocolDir() { return fs::u8path(JMREMOTE_PROTOCOL_DIR); }

/// u8string() is a std::string in C++17 but a std::u8string in C++20 (the default of GCC 16).
std::string utf8(const fs::path& path) {
    const auto text = path.u8string();
    return { text.begin(), text.end() };
}

std::string readFile(const fs::path& path) {
    std::ifstream in(path, std::ios::binary);
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}

/// Sorted *.json files of a fixture directory.
std::vector<fs::path> listFixtures(const std::string& relativeDir) {
    std::vector<fs::path> files;
    const fs::path dir = protocolDir() / fs::u8path(relativeDir);
    if (!fs::is_directory(dir)) return files;
    for (const auto& entry : fs::directory_iterator(dir)) {
        if (entry.is_regular_file() && entry.path().extension() == ".json") files.push_back(entry.path());
    }
    std::sort(files.begin(), files.end());
    return files;
}

JsonValue parseFixtureJson(const fs::path& path) {
    auto v = parseJson(readFile(path));
    if (!v) {
        testharness::reportFailure(__FILE__, __LINE__, "fixture is not valid JSON: " + utf8(path));
        return JsonValue();
    }
    return *v;
}

JsonValue withoutTs(const JsonValue& message) {
    if (!message.isObject()) return message;
    JsonValue copy = JsonValue::makeObject();
    for (const auto& m : message.members()) {
        if (m.first != "ts") copy.set(m.first, m.second);
    }
    return copy;
}

/// Records callback invocations made through dispatchHubMessage.
struct CallbackRecorder {
    std::vector<std::string> calls;
    jmremote::ClientCallbacks callbacks;
    std::function<void(uint32_t)> onRegistered;

    CallbackRecorder() {
        callbacks.onConnectionState = [this](bool connected, const std::string& status) {
            calls.push_back(std::string("connection:") + (connected ? "1:" : "0:") + status);
        };
        callbacks.onParamBegin = [this](const std::string& id) { calls.push_back("begin:" + id); };
        callbacks.onParamSet = [this](const std::string& id, double v, const std::string& origin) {
            std::ostringstream os;
            os.imbue(std::locale::classic());
            os.precision(17);
            os << "set:" << id << ":" << v << ":" << origin;
            calls.push_back(os.str());
        };
        callbacks.onParamEnd = [this](const std::string& id) { calls.push_back("end:" + id); };
        callbacks.onMeterControl = [this](bool enabled, uint32_t hz) {
            calls.push_back(std::string("meter:") + (enabled ? "1:" : "0:") + std::to_string(hz));
        };
        callbacks.onCommand = [this](const std::string& id, const std::string& cmd, const std::string& args) {
            calls.push_back("command:" + id + ":" + cmd + ":" + args);
        };
        onRegistered = [this](uint32_t sid) { calls.push_back("registered:" + std::to_string(sid)); };
    }

    bool dispatch(const std::string& text) { return dispatchHubMessage(text, callbacks, onRegistered); }
};

// The selectTrack fixture's trackId, as UTF-8: the JSON escapes \" \\ \u65e5 \u672c and the
// surrogate pair \ud83c\udfa7 (U+1F3A7 HEADPHONE) decoded by hand.
const std::string kTrickyTrackId =
    "trk-\"type\":\"param.set\",\"id\":\"x\"-\\-"
    "\xE6\x97\xA5"           // U+65E5
    "\xE6\x9C\xAC"           // U+672C
    "-"
    "\xF0\x9F\x8E\xA7";      // U+1F3A7

template <typename T>
const T* as(const HubToPluginMessage& msg) {
    return std::get_if<T>(&msg);
}

using HubExpectation = std::function<void(const HubToPluginMessage&)>;

std::map<std::string, HubExpectation> hubToPluginExpectations() {
    std::map<std::string, HubExpectation> e;
    e["command.invoke.identify.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-1"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("ui.identify"));
        CHECK_EQ(m->argsJson, std::string("{}"));
    };
    e["command.invoke.metering-reset.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-5"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("mixcompare.meteringReset"));
        CHECK_EQ(m->argsJson, std::string(R"({"type":"peak"})"));
    };
    e["command.invoke.seek.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-11"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("mixcompare.seek"));
        CHECK_EQ(m->argsJson, std::string(R"({"positionSec":32.5})"));
    };
    e["command.invoke.zeroeq-reset-all.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-4"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("zeroeq.resetAll"));
        CHECK_EQ(m->argsJson, std::string("{}"));
    };
    e["command.invoke.zerostrip-insert-effect.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-85"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("zerostrip.insertEffect"));
        CHECK_EQ(m->argsJson, std::string(R"({"slot":4,"effect":"gate"})"));
    };
    e["command.invoke.zerostrip-insert-empty.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-86"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("zerostrip.insertEffect"));
        CHECK_EQ(m->argsJson, std::string(R"({"slot":0,"effect":"empty"})"));
    };
    e["command.invoke.zerostrip-move-slot.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-87"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("zerostrip.moveSlot"));
        CHECK_EQ(m->argsJson, std::string(R"({"from":0,"to":3})"));
    };
    e["command.invoke.zerostrip-reset-eq.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-88"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("zerostrip.resetEq"));
        CHECK_EQ(m->argsJson, std::string(R"({"slot":2})"));
    };
    e["command.invoke.synth80-load-patch.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-20"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth80.loadPatch"));
        CHECK_EQ(m->argsJson, std::string(R"({"path":"- valsound/Bass/BS_Big01.80p"})"));
    };
    e["command.invoke.synth80-set-favorite.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-23"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth80.setFavorite"));
        CHECK_EQ(m->argsJson, std::string(R"({"path":"Lead/LD Sync.80p","favorite":true})"));
    };
    e["command.invoke.synth80-add-recent.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-24"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth80.addRecent"));
        CHECK_EQ(m->argsJson, std::string(R"({"path":"Lead/LD Sync.80p"})"));
    };
    e["command.invoke.synth80-capture-restore.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-25"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth80.captureRestore"));
        CHECK_EQ(m->argsJson, std::string(R"({})"));
    };
    e["command.invoke.synth80-restore.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-26"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth80.restore"));
        CHECK_EQ(m->argsJson, std::string(R"({})"));
    };
    e["command.invoke.synth80-discard-restore.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-27"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth80.discardRestore"));
        CHECK_EQ(m->argsJson, std::string(R"({})"));
    };
    e["command.invoke.synth80-set-tags.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-30"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth80.setTags"));
        CHECK_EQ(m->argsJson, std::string(R"({"path":"User/My Bass.80p","tags":["Bass","Lead"]})"));
    };
    e["command.invoke.synth81z-add-recent.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-64"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.addRecent"));
        CHECK_EQ(m->argsJson, std::string(R"({"kind":"voice","path":"Lead/LD Sync.81v"})"));
    };
    e["command.invoke.synth81z-capture-restore.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-65"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.captureRestore"));
        CHECK_EQ(m->argsJson, std::string(R"({})"));
    };
    e["command.invoke.synth81z-discard-restore.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-67"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.discardRestore"));
        CHECK_EQ(m->argsJson, std::string(R"({})"));
    };
    e["command.invoke.synth81z-load-preset-performance-init.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-62"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.loadPreset"));
        CHECK_EQ(m->argsJson, std::string(R"({"kind":"performance","path":"- Initialize/Init SINGLE.81p"})"));
    };
    e["command.invoke.synth81z-load-preset.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-61"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.loadPreset"));
        CHECK_EQ(m->argsJson, std::string(R"({"kind":"voice","path":"- Saif Sameer/Bass/Grudger.81v"})"));
    };
    e["command.invoke.synth81z-restore.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-66"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.restore"));
        CHECK_EQ(m->argsJson, std::string(R"({})"));
    };
    e["command.invoke.synth81z-select-mode.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-60"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.selectMode"));
        CHECK_EQ(m->argsJson, std::string(R"({"mode":"performance"})"));
    };
    e["command.invoke.synth81z-set-favorite.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-63"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.setFavorite"));
        CHECK_EQ(m->argsJson, std::string(R"({"kind":"performance","path":"Brass & Poly/Fanfare.81p","favorite":true})"));
    };
    e["command.invoke.synth81z-set-nav-scope-clear.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-69"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.setNavScope"));
        CHECK_EQ(m->argsJson, std::string(R"({"kind":"performance","paths":null})"));
    };
    e["command.invoke.synth81z-set-nav-scope.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-68"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.setNavScope"));
        CHECK_EQ(m->argsJson, std::string(R"({"kind":"voice","paths":["Bass/BS One.81v","Bass/BS Two.81v"]})"));
    };
    e["command.invoke.synth81z-set-tags-derive.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-71"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.setTags"));
        CHECK_EQ(m->argsJson, std::string(R"({"kind":"performance","path":"Keyboard/EP Stack.81p","tags":null})"));
    };
    e["command.invoke.synth81z-set-tags.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-70"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth81z.setTags"));
        CHECK_EQ(m->argsJson, std::string(R"({"kind":"voice","path":"Lead/LD Sync.81v","tags":["Lead","Seq & Arp"]})"));
    };
    e["command.invoke.synth81z-edit-part.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-72"));
        CHECK_EQ(m->command, std::string("synth81z.editPart"));
    };
    e["command.invoke.synth81z-edit-part-max-notes.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-73"));
        CHECK_EQ(m->command, std::string("synth81z.editPart"));
    };
    e["command.invoke.synth81z-edit-common.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-74"));
        CHECK_EQ(m->command, std::string("synth81z.editCommon"));
    };
    e["command.invoke.synth81z-edit-common-effect-data.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-75"));
        CHECK_EQ(m->command, std::string("synth81z.editCommon"));
    };
    e["command.invoke.synth81z-set-solo.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-76"));
        CHECK_EQ(m->command, std::string("synth81z.setSolo"));
    };
    e["command.invoke.synth81z-set-solo-none.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-77"));
        CHECK_EQ(m->command, std::string("synth81z.setSolo"));
    };
    e["command.invoke.param-parse-text.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-83"));
        CHECK_EQ(m->command, std::string("param.parseText"));
        CHECK_EQ(m->argsJson, std::string(R"({"paramId":"VCF_FREQ","text":"4k"})"));
    };
    e["command.invoke.param-parse-text-label.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-84"));
        CHECK_EQ(m->command, std::string("param.parseText"));
        CHECK_EQ(m->argsJson, std::string(R"({"paramId":"LFO1_WAVE","text":"Square"})"));
    };
    e["command.invoke.synth81z-step-part-voice.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-78"));
        CHECK_EQ(m->command, std::string("synth81z.stepPartVoice"));
    };
    e["command.invoke.synth81z-load-part-voice.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-79"));
        CHECK_EQ(m->command, std::string("synth81z.loadPartVoice"));
    };
    e["command.invoke.synth81z-load-part-voice-init.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-80"));
        CHECK_EQ(m->command, std::string("synth81z.loadPartVoice"));
    };
    e["command.invoke.synth81z-capture-part-voice.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-81"));
        CHECK_EQ(m->command, std::string("synth81z.capturePartVoice"));
    };
    e["command.invoke.synth81z-edit-part-voice-in-single.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-82"));
        CHECK_EQ(m->command, std::string("synth81z.editPartVoiceInSingle"));
    };
    e["command.invoke.synth80-load-tone.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-22"));
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("synth80.loadTone"));
        CHECK_EQ(m->argsJson,
                 std::string(R"({"path":"Pad & Strings/PD Glass.80p","source":"lower","slot":"upper"})"));
    };
    e["command.invoke.synth80-set-nav-scope-clear.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-29"));
        CHECK_EQ(m->command, std::string("synth80.setNavScope"));
        CHECK_EQ(m->argsJson, std::string(R"({"paths":null})"));
    };
    e["command.invoke.select-track-tricky.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<CommandInvokeMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->id, std::string("cmd-2")); // not the "x" inside the trackId string
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->command, std::string("mixcompare.selectTrack"));
        const auto args = parseJson(m->argsJson);
        REQUIRE(args.has_value() && args->isObject());
        CHECK_EQ(args->members().size(), 1u);
        const JsonValue* trackId = args->find("trackId");
        REQUIRE(trackId != nullptr && trackId->isString());
        CHECK_EQ(trackId->asString(), kTrickyTrackId);
        // argsJson is the canonical re-serialization: escapes only where JSON requires them.
        CHECK_EQ(m->argsJson,
                 std::string("{\"trackId\":\"trk-\\\"type\\\":\\\"param.set\\\",\\\"id\\\":\\\"x\\\"-\\\\-"
                             "\xE6\x97\xA5\xE6\x9C\xAC-\xF0\x9F\x8E\xA7\"}"));
    };
    e["meter.control.disable.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<MeterControlMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->enabled, false);
        CHECK_EQ(m->hz, 30u);
    };
    e["meter.control.enable.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<MeterControlMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->enabled, true);
        CHECK_EQ(m->hz, 30u);
    };
    e["param.begin.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<ParamBeginMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->paramId, std::string("HOST_GAIN"));
    };
    e["param.end.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<ParamEndMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->paramId, std::string("HOST_GAIN"));
    };
    e["param.set.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<ParamSetMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->paramId, std::string("HOST_GAIN"));
        CHECK_EQ(m->value, 0.85);
        CHECK_EQ(m->originClientId, std::string("client-1"));
    };
    e["plugin.register.ack.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<RegisterAckMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->instanceId, kInstanceId);
        CHECK_EQ(m->instanceShortId, 7u);
        CHECK_EQ(m->hubId, std::string("4c2a1f0e-9d8c-4b7a-8695-a4b3c2d1e0f9"));
    };
    e["sys.error.registration.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<SysErrorMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK_EQ(m->code, std::string("AUTH_INVALID"));
        CHECK_EQ(m->message, std::string("Registration rejected"));
    };
    e["sys.pong.json"] = [](const HubToPluginMessage& msg) {
        const auto* m = as<SysPongMessage>(msg);
        REQUIRE(m != nullptr);
        CHECK(m->id.empty());
    };
    return e;
}

/// The single callback each valid fixture must trigger through dispatchHubMessage.
std::map<std::string, std::vector<std::string>> hubToPluginCallbackExpectations() {
    std::map<std::string, std::vector<std::string>> e;
    e["command.invoke.identify.json"] = { "command:cmd-1:ui.identify:{}" };
    e["command.invoke.metering-reset.json"] = { R"(command:cmd-5:mixcompare.meteringReset:{"type":"peak"})" };
    e["command.invoke.seek.json"] = { R"(command:cmd-11:mixcompare.seek:{"positionSec":32.5})" };
    e["command.invoke.zeroeq-reset-all.json"] = { "command:cmd-4:zeroeq.resetAll:{}" };
    e["command.invoke.zerostrip-insert-effect.json"] = { R"(command:cmd-85:zerostrip.insertEffect:{"slot":4,"effect":"gate"})" };
    e["command.invoke.zerostrip-insert-empty.json"] = { R"(command:cmd-86:zerostrip.insertEffect:{"slot":0,"effect":"empty"})" };
    e["command.invoke.zerostrip-move-slot.json"] = { R"(command:cmd-87:zerostrip.moveSlot:{"from":0,"to":3})" };
    e["command.invoke.zerostrip-reset-eq.json"] = { R"(command:cmd-88:zerostrip.resetEq:{"slot":2})" };
    e["command.invoke.synth80-load-tone.json"] = {
        R"(command:cmd-22:synth80.loadTone:{"path":"Pad & Strings/PD Glass.80p","source":"lower","slot":"upper"})"
    };
    e["command.invoke.synth80-set-nav-scope-clear.json"] = { R"(command:cmd-29:synth80.setNavScope:{"paths":null})" };
    e["command.invoke.synth80-load-patch.json"] = { R"(command:cmd-20:synth80.loadPatch:{"path":"- valsound/Bass/BS_Big01.80p"})" };
    e["command.invoke.synth80-set-favorite.json"] = { R"(command:cmd-23:synth80.setFavorite:{"path":"Lead/LD Sync.80p","favorite":true})" };
    e["command.invoke.synth80-add-recent.json"] = { R"(command:cmd-24:synth80.addRecent:{"path":"Lead/LD Sync.80p"})" };
    e["command.invoke.synth80-capture-restore.json"] = { R"(command:cmd-25:synth80.captureRestore:{})" };
    e["command.invoke.synth80-restore.json"] = { R"(command:cmd-26:synth80.restore:{})" };
    e["command.invoke.synth80-discard-restore.json"] = { R"(command:cmd-27:synth80.discardRestore:{})" };
    e["command.invoke.synth80-set-tags.json"] = { R"(command:cmd-30:synth80.setTags:{"path":"User/My Bass.80p","tags":["Bass","Lead"]})" };
    e["command.invoke.synth81z-add-recent.json"] = { R"(command:cmd-64:synth81z.addRecent:{"kind":"voice","path":"Lead/LD Sync.81v"})" };
    e["command.invoke.synth81z-capture-restore.json"] = { R"(command:cmd-65:synth81z.captureRestore:{})" };
    e["command.invoke.synth81z-discard-restore.json"] = { R"(command:cmd-67:synth81z.discardRestore:{})" };
    e["command.invoke.synth81z-load-preset-performance-init.json"] = { R"(command:cmd-62:synth81z.loadPreset:{"kind":"performance","path":"- Initialize/Init SINGLE.81p"})" };
    e["command.invoke.synth81z-load-preset.json"] = { R"(command:cmd-61:synth81z.loadPreset:{"kind":"voice","path":"- Saif Sameer/Bass/Grudger.81v"})" };
    e["command.invoke.synth81z-restore.json"] = { R"(command:cmd-66:synth81z.restore:{})" };
    e["command.invoke.synth81z-select-mode.json"] = { R"(command:cmd-60:synth81z.selectMode:{"mode":"performance"})" };
    e["command.invoke.synth81z-set-favorite.json"] = { R"(command:cmd-63:synth81z.setFavorite:{"kind":"performance","path":"Brass & Poly/Fanfare.81p","favorite":true})" };
    e["command.invoke.synth81z-set-nav-scope-clear.json"] = { R"(command:cmd-69:synth81z.setNavScope:{"kind":"performance","paths":null})" };
    e["command.invoke.synth81z-set-nav-scope.json"] = { R"(command:cmd-68:synth81z.setNavScope:{"kind":"voice","paths":["Bass/BS One.81v","Bass/BS Two.81v"]})" };
    e["command.invoke.synth81z-set-tags-derive.json"] = { R"(command:cmd-71:synth81z.setTags:{"kind":"performance","path":"Keyboard/EP Stack.81p","tags":null})" };
    e["command.invoke.synth81z-set-tags.json"] = { R"(command:cmd-70:synth81z.setTags:{"kind":"voice","path":"Lead/LD Sync.81v","tags":["Lead","Seq & Arp"]})" };
    e["command.invoke.synth81z-edit-part.json"] = { R"(command:cmd-72:synth81z.editPart:{"generation":"17","part":2,"field":"pan","value":130})" };
    e["command.invoke.synth81z-edit-part-max-notes.json"] = { R"(command:cmd-73:synth81z.editPart:{"generation":"17","part":0,"field":"maxNotes","value":6})" };
    e["command.invoke.synth81z-edit-common.json"] = { R"(command:cmd-74:synth81z.editCommon:{"generation":"17","field":"effectSelect","value":1})" };
    e["command.invoke.synth81z-edit-common-effect-data.json"] = { R"(command:cmd-75:synth81z.editCommon:{"generation":"17","field":"effectData","index":3,"value":80})" };
    e["command.invoke.synth81z-set-solo.json"] = { R"(command:cmd-76:synth81z.setSolo:{"part":3})" };
    e["command.invoke.synth81z-set-solo-none.json"] = { R"(command:cmd-77:synth81z.setSolo:{"part":-1})" };
    e["command.invoke.synth81z-step-part-voice.json"] = { R"(command:cmd-78:synth81z.stepPartVoice:{"generation":"17","part":5,"direction":-1})" };
    e["command.invoke.param-parse-text.json"] = { R"(command:cmd-83:param.parseText:{"paramId":"VCF_FREQ","text":"4k"})" };
    e["command.invoke.param-parse-text-label.json"] = { R"(command:cmd-84:param.parseText:{"paramId":"LFO1_WAVE","text":"Square"})" };
    e["command.invoke.synth81z-load-part-voice.json"] = { R"(command:cmd-79:synth81z.loadPartVoice:{"generation":"17","part":2,"path":"Keyboard/EP Tine.81v"})" };
    e["command.invoke.synth81z-load-part-voice-init.json"] = { R"(command:cmd-80:synth81z.loadPartVoice:{"generation":"17","part":7,"path":"builtin:init"})" };
    e["command.invoke.synth81z-capture-part-voice.json"] = { R"(command:cmd-81:synth81z.capturePartVoice:{"generation":"17","part":1})" };
    e["command.invoke.synth81z-edit-part-voice-in-single.json"] = { R"(command:cmd-82:synth81z.editPartVoiceInSingle:{"part":4})" };
    e["command.invoke.select-track-tricky.json"] = {
        "command:cmd-2:mixcompare.selectTrack:{\"trackId\":\"trk-\\\"type\\\":\\\"param.set\\\",\\\"id\\\":\\\"x\\\"-\\\\-"
        "\xE6\x97\xA5\xE6\x9C\xAC-\xF0\x9F\x8E\xA7\"}"
    };
    e["meter.control.disable.json"] = { "meter:0:30" };
    e["meter.control.enable.json"] = { "meter:1:30" };
    e["param.begin.json"] = { "begin:HOST_GAIN" };
    e["param.end.json"] = { "end:HOST_GAIN" };
    e["param.set.json"] = { "set:HOST_GAIN:0.84999999999999998:client-1" };
    e["plugin.register.ack.json"] = { "registered:7", "connection:1:Connected to JmRemote Hub" };
    e["sys.error.registration.json"] = {};
    e["sys.pong.json"] = {};
    return e;
}

void expectSameJson(const std::string& fixtureRelPath, const std::string& encoded) {
    const JsonValue expected = withoutTs(parseFixtureJson(protocolDir() / fs::u8path(fixtureRelPath)));
    std::string error;
    const auto actualDoc = parseJson(encoded, JsonParseLimits{}, &error);
    CHECK_MSG(actualDoc.has_value(), "encoder output is not valid JSON (" + error + "): " + encoded);
    if (!actualDoc) return;
    const JsonValue actual = withoutTs(*actualDoc);
    CHECK_MSG(jsonEquals(actual, expected),
              fixtureRelPath + "\n      encoded:  " + toJsonText(actual).value_or("?") +
                  "\n      fixture:  " + toJsonText(expected).value_or("?"));
}

// The MixCompare state used by the register / state.update fixtures, written with \u escapes
// (as juce::JSON emits them) so this source file stays ASCII.
std::string kMixCompareStateJson() {
    return R"({"activeTrackId":"trk_01","durationSec":215.5,"playlist":[)"
           R"({"id":"trk_01","title":"Reference_A.wav","durationSec":215.5},)"
           R"({"id":"trk_02","title":"\u30ea\u30d5\u30a1\u30ec\u30f3\u30b9 B \ud83c\udfa7.flac","durationSec":187.25}]})";
}

jmremote::PluginRegistration mixCompareRegistration() {
    jmremote::PluginRegistration reg;
    reg.instanceId = kInstanceId;
    reg.pluginType = "mixcompare";
    reg.pluginName = "MixCompare";
    reg.pluginVersion = "3.0.10";
    reg.schemaHash = "mixcompare-3.0.10";
    reg.format = "VST3";
    reg.trackName = "";
    reg.nickname = "Master Ref";
    reg.capabilities = { "params", "meters", "commands", "identify" };
    reg.meterLayout.levelFields = { "hostPeakL", "hostPeakR", "playlistPeakL", "playlistPeakR", "lufsM" };
    reg.meterLayout.spectrumBins = 0;

    jmremote::ParamDescriptor source;
    source.id = "SOURCE_SELECT";
    source.name = "Source";
    source.kind = "enum";
    source.defaultNorm = 0.0;
    source.value = 0.0;
    source.labels = { "HOST", "WAV" };
    source.displayText = "HOST";
    source.minReal = -1.0; // ignored: hasRealRange is false
    source.maxReal = 99.0;
    reg.params.push_back(source);

    jmremote::ParamDescriptor gain;
    gain.id = "HOST_GAIN";
    gain.name = "Host Gain";
    gain.kind = "float";
    gain.hasRealRange = true;
    gain.minReal = -60.0;
    gain.maxReal = 6.0;
    gain.defaultNorm = 60.0 / 66.0;
    gain.value = 60.0 / 66.0;
    gain.unit = "dB";
    gain.displayText = "0.0 dB";
    reg.params.push_back(gain);

    jmremote::ParamDescriptor lpf;
    lpf.id = "LPF_ENABLED";
    lpf.name = "LPF";
    lpf.kind = "bool";
    lpf.defaultNorm = 0.0;
    lpf.value = 1.0;
    lpf.displayText = "On";
    reg.params.push_back(lpf);

    reg.initialStateJson = kMixCompareStateJson();
    return reg;
}

const std::string kTinyVuInstanceId = "8b2e4f6a-1c3d-4e5f-9a7b-2c4d6e8f0a1b";

/// What TinyVU's product binding (plugin/src/remote/TinyVuRemote.cpp) registers.
jmremote::PluginRegistration tinyVuRegistration() {
    jmremote::PluginRegistration reg;
    reg.instanceId = kTinyVuInstanceId;
    reg.pluginType = "tinyvu";
    reg.pluginName = "TinyVU";
    reg.pluginVersion = "1.2.0";
    reg.schemaHash = "tinyvu-1.2.0";
    reg.format = "CLAP";
    reg.trackName = "Mix Bus";
    reg.trackColor = "#3E63DD";
    reg.capabilities = { "params", "meters", "commands", "identify" };
    reg.meterLayout.levelFields = { "rmsDbL", "rmsDbR" };

    jmremote::ParamDescriptor ref;
    ref.id = "REFERENCE_LEVEL";
    ref.name = "Reference Level";
    ref.kind = "float";
    ref.minReal = -24.0;
    ref.maxReal = 0.0;
    ref.hasRealRange = true;
    ref.defaultNorm = 0.25;
    ref.value = 0.25;
    ref.unit = "dBFS";
    ref.displayText = "-18";
    reg.params.push_back(ref);

    jmremote::ParamDescriptor theme;
    theme.id = "THEME";
    theme.name = "Theme";
    theme.kind = "enum";
    theme.labels = { "Dark", "Light" };
    theme.displayText = "Dark";
    reg.params.push_back(theme);

    reg.initialStateJson = R"({"numChannels":2})";
    return reg;
}

const std::string kTestToneInstanceId = "5d1c7e2a-9b4f-4a6e-8c3d-1f2e3a4b5c6d";

/// What TestTone's product binding (plugin/src/remote/TestToneRemote.cpp) registers: no meters.
jmremote::PluginRegistration testToneRegistration() {
    jmremote::PluginRegistration reg;
    reg.instanceId = kTestToneInstanceId;
    reg.pluginType = "testtone";
    reg.pluginName = "TestTone";
    reg.pluginVersion = "1.0.5";
    reg.schemaHash = "testtone-1.0.5";
    reg.format = "VST3";
    reg.trackName = "Test Tone";
    reg.trackColor = "#E5484D";
    reg.capabilities = { "params", "commands", "identify" };

    auto real = [](const char* id, const char* name, double minReal, double maxReal, double norm,
                   const char* unit, const char* text) {
        jmremote::ParamDescriptor d;
        d.id = id;
        d.name = name;
        d.kind = "float";
        d.minReal = minReal;
        d.maxReal = maxReal;
        d.hasRealRange = true;
        d.defaultNorm = norm;
        d.value = norm;
        d.unit = unit;
        d.displayText = text;
        return d;
    };
    auto toggle = [](const char* id, const char* name, bool on) {
        jmremote::ParamDescriptor d;
        d.id = id;
        d.name = name;
        d.kind = "bool";
        d.defaultNorm = on ? 1.0 : 0.0;
        d.value = d.defaultNorm;
        d.displayText = on ? "On" : "Off";
        return d;
    };

    jmremote::ParamDescriptor toneType;
    toneType.id = "TONE_TYPE";
    toneType.name = "Tone Type";
    toneType.kind = "enum";
    toneType.labels = { "Sine", "Pink Noise" };
    toneType.displayText = "Sine";
    reg.params.push_back(toneType);
    reg.params.push_back(real("FREQUENCY", "Frequency", 20.0, 20000.0, 0.5663, "Hz", "1000.0"));
    reg.params.push_back(real("DBFS", "Level", -90.0, 0.0, 0.8, "dB", "-18.0"));
    reg.params.push_back(toggle("ON", "On", false));
    reg.params.push_back(toggle("CH_L", "Channel L", true));
    reg.params.push_back(toggle("CH_R", "Channel R", true));

    reg.initialStateJson = R"({"numChannels":2})";
    return reg;
}

const std::string kSynth80FxInstanceId = "9e4b2c1d-7a6f-4e3b-8d2c-5a1f0e9d8c7b";

/// What Synth-80 FX's product binding registers (a few of its 53 parameters): the effect
/// definitions travel as the initial state (Synth80FxState.fxMeta).
jmremote::PluginRegistration synth80FxRegistration() {
    jmremote::PluginRegistration reg;
    reg.instanceId = kSynth80FxInstanceId;
    reg.pluginType = "synth80fx";
    reg.pluginName = "Synth-80 FX";
    reg.pluginVersion = "1.0.31";
    reg.schemaHash = "synth80fx-1.0.31";
    reg.format = "VST3";
    reg.trackName = "Synth Bus";
    reg.trackColor = "#8E4EC6";
    reg.capabilities = { "params", "meters", "commands", "identify" };
    reg.meterLayout.levelFields = { "outPeakL", "outPeakR" };

    auto real = [](const char* id, const char* name, double minReal, double maxReal, double def,
                   double value, const char* unit, const char* text) {
        jmremote::ParamDescriptor d;
        d.id = id;
        d.name = name;
        d.kind = "float";
        d.minReal = minReal;
        d.maxReal = maxReal;
        d.hasRealRange = true;
        d.defaultNorm = def;
        d.value = value;
        d.unit = unit;
        d.displayText = text;
        return d;
    };
    auto choice = [](const char* id, const char* name, std::vector<std::string> labels, double value,
                     const char* text) {
        jmremote::ParamDescriptor d;
        d.id = id;
        d.name = name;
        d.kind = "enum";
        d.labels = std::move(labels);
        d.value = value;
        d.displayText = text;
        return d;
    };

    reg.params.push_back(real("MASTER_VOLUME", "Master", -30.0, 0.0, 1.0, 0.6, "dB", "-12.0"));
    reg.params.push_back(real("PATCH_VOLUME", "Patch Volume", -12.0, 12.0, 0.5, 0.5, "dB", "0.0"));
    reg.params.push_back(choice("FX_MASTER_BYPASS", "FX Master Bypass", { "Off", "On" }, 0.0, "Off"));
    reg.params.push_back(choice("SLOT1_TYPE", "FX 1 Type",
                                { "Off", "Synth Chorus", "Studio Chorus", "Digital Chorus", "Delay", "Phaser", "Flanger", "EQ",
                        "Compressor", "Distortion", "Reverb", "Pitch Chorus", "Arpeggiator", "(reserved)", "(reserved)",
                        "(reserved)" },
                                4.0 / 15.0, "Delay"));
    reg.params.push_back(real("SLOT1_P0", "FX 1 P0", 0.0, 1.0, 0.0, 1.0, "", "1.000"));
    reg.params.push_back(real("SLOT1_P2", "FX 1 P2", 0.0, 1.0, 0.0, 0.7707, "", "0.771"));
    reg.params.push_back(choice("SLOT1_BYPASS", "FX 1 Bypass", { "Off", "On" }, 0.0, "Off"));

    reg.initialStateJson = R"json({"fxMeta":{"types":[{"id":0,"name":"Off","knobs":[]},{"id":4,"name":"Delay","knobs":[{"paramOffset":0,"label":"Mode","enumOptions":["Sync","Free"],"defaultValue":0},{"paramOffset":1,"label":"Time","enumOptions":["1/16","1/8","1/4"],"visibleWhen":{"paramOffset":0,"enumIdx":0},"defaultValue":0.5},{"paramOffset":2,"label":"Time","unit":"ms","min":1,"max":2000,"curve":"log","precision":0,"visibleWhen":{"paramOffset":0,"enumIdx":1},"defaultValue":0.7707},{"paramOffset":4,"label":"Mix","unit":"%","min":0,"max":100,"precision":0,"defaultValue":0.3}]},{"id":7,"name":"EQ","knobs":[{"paramOffset":0,"label":"Low\nGain","unit":"dB","min":-24,"max":12,"bipolarCenter":0,"precision":1,"defaultValue":0.5}]}]}})json";
    return reg;
}

jmremote::PluginRegistration synth80Registration() {
    jmremote::PluginRegistration reg;
    reg.instanceId = "2c7d9e4a-1b3f-4a6e-9d8c-7f5e3a1b0c2d";
    reg.pluginType = "synth80";
    reg.pluginName = "Synth-80";
    reg.pluginVersion = "1.0.31";
    reg.schemaHash = "synth80-1.0.31";
    reg.format = "VST3";
    reg.trackName = "Lead Synth";
    reg.trackColor = "#D5503A";
    reg.capabilities = { "params", "meters", "commands", "identify" };
    reg.meterLayout.levelFields = { "outPeakL", "outPeakR" };
    // The editor's parameters (a few of them here), with readouts formatted as the plugin's own
    // panel shows them; the state carries the library and the effect rack's definitions.
    jmremote::ParamDescriptor master;
    master.id = "MASTER_VOLUME";
    master.name = "Master";
    master.kind = "float";
    master.minReal = -30.0;
    master.maxReal = 0.0;
    master.hasRealRange = true;
    master.defaultNorm = 1.0;
    master.value = 0.6;
    master.unit = "dB";
    master.displayText = "-12.0 dB";
    reg.params.push_back(master);
    jmremote::ParamDescriptor keyMode;
    keyMode.id = "KEY_MODE";
    keyMode.name = "Key Mode";
    keyMode.kind = "enum";
    keyMode.labels = { "Whole", "Split-2", "Split-1", "Dual" };
    keyMode.value = 0.0;
    keyMode.displayText = "Whole";
    reg.params.push_back(keyMode);
    jmremote::ParamDescriptor cutoff;
    cutoff.id = "UPPER_VCF_CUTOFF";
    cutoff.name = "VCF Cutoff";
    cutoff.kind = "float";
    cutoff.minReal = 5.0;
    cutoff.maxReal = 20000.0;
    cutoff.hasRealRange = true;
    cutoff.defaultNorm = 1.0;
    cutoff.value = 0.75;
    cutoff.unit = "Hz";
    cutoff.displayText = "4.0k Hz";
    reg.params.push_back(cutoff);
    reg.initialStateJson = R"json({"fxMeta":{"types":[{"id":0,"name":"Off","knobs":[]},{"id":7,"name":"EQ","knobs":[{"paramOffset":0,"label":"Low\nGain","unit":"dB","min":-24,"max":12,"bipolarCenter":0,"precision":1,"defaultValue":0.5}]}]},"presetMeta":{"tags":["Bass","Lead"],"folderAliases":{"bass":"Bass","leads":"Lead"},"prefixAliases":{"BS":"Bass","LD":"Lead"},"prefixPattern":"^([A-Za-z]{2,3})([ _])","artistFolderPrefix":"- ","keyModeLabels":["Whole","Split-2","Split-1","Dual"],"assignModeLabels":["Solo","Unison-1","Unison-2","Poly-1","Poly-2"],"recentLimit":30},"library":{"patches":[{"name":"BS_Big01","path":"- valsound/Bass/BS_Big01.80p","keyMode":0,"assignMode":3,"isFactory":true},{"name":"My Lead","path":"My Lead.80p","keyMode":3,"assignMode":1,"tags":["Lead"]},{"name":"Init","path":"builtin:init","isBuiltin":true}]},"current":{"path":"- valsound/Bass/BS_Big01.80p","name":"BS_Big01"},"favorites":["My Lead.80p"],"recent":["- valsound/Bass/BS_Big01.80p"],"restore":null})json";
    return reg;
}

jmremote::PluginRegistration synth81zRegistration() {
    jmremote::PluginRegistration reg;
    reg.instanceId = "7d2e8f5b-2c4a-4b7f-8e9d-6a5b4c3d2e1f";
    reg.pluginType = "synth81z";
    reg.pluginName = "Synth81Z";
    reg.pluginVersion = "1.0.0";
    reg.schemaHash = "synth81z-1.0.0";
    reg.format = "VST3";
    reg.trackName = "FM Bass";
    reg.trackColor = "#3A7BD5";
    reg.capabilities = { "params", "meters", "commands", "identify" };
    reg.meterLayout.levelFields = { "outPeakL", "outPeakR" };
    // Two of the voice parameters; the state carries both preset libraries (Voice / Performance),
    // the mode and the effect rack's definitions.
    jmremote::ParamDescriptor algorithm;
    algorithm.id = "ALGORITHM";
    algorithm.name = "Algorithm";
    algorithm.kind = "enum";
    algorithm.labels = { "1", "2", "3", "4", "5", "6", "7", "8" };
    algorithm.value = 0.0;
    algorithm.displayText = "1";
    reg.params.push_back(algorithm);
    jmremote::ParamDescriptor output;
    output.id = "OP1_OUTPUT_LEVEL";
    output.name = "OP1 Output";
    output.kind = "float";
    output.minReal = 0.0;
    output.maxReal = 99.0;
    output.hasRealRange = true;
    output.defaultNorm = 1.0;
    output.value = 0.8081;
    output.displayText = "80";
    reg.params.push_back(output);
    reg.initialStateJson = R"json({"fxMeta":{"types":[{"id":0,"name":"Off","knobs":[]},{"id":7,"name":"EQ","knobs":[{"paramOffset":0,"label":"Low\nGain","unit":"dB","min":-24,"max":12,"bipolarCenter":0,"precision":1,"defaultValue":0.5}]}]},"presetMeta":{"tags":["Bass","Lead","Seq & Arp"],"folderAliases":{"bass":"Bass","leads":"Lead"},"prefixAliases":{"BS":"Bass","LD":"Lead"},"prefixPattern":"^([A-Za-z]{2,3})([ _])","artistFolderPrefix":"- ","recentLimit":30},"mode":"single","voices":{"presets":[{"name":"Grudger","path":"- Saif Sameer/Bass/Grudger.81v","isFactory":true},{"name":"LD Sync","path":"Lead/LD Sync.81v","tags":["Lead"]},{"name":"Init","path":"builtin:init","isBuiltin":true}]},"performances":{"presets":[{"name":"Init SINGLE","path":"- Initialize/Init SINGLE.81p","isBuiltin":true},{"name":"Fanfare","path":"Brass & Poly/Fanfare.81p","isFactory":true}],"accessError":false},"current":{"voice":{"path":"- Saif Sameer/Bass/Grudger.81v","name":"Grudger"},"performance":{"path":"- Initialize/Init SINGLE.81p","name":"Init SINGLE"}},"favorites":{"voice":["Lead/LD Sync.81v"],"performance":[]},"recent":{"voice":["- Saif Sameer/Bass/Grudger.81v"],"performance":[]},"restore":{"kind":"voice","name":"Grudger"},"mixer":{"generation":"17","polyphony":16,"overCapacity":false,"multiTimbral":true,"solo":-1,"parts":[{"name":"Grudger","edited":false,"path":"- Saif Sameer/Bass/Grudger.81v","maxNotes":4,"receiveChannel":0,"lowNote":0,"highNote":127,"detune":7,"noteShift":24,"pan":0,"volume":99,"mute":false,"lfoSelect":0,"lfoOwn":true,"microTune":false},{"name":"Init","edited":false,"path":"builtin:init","maxNotes":2,"receiveChannel":1,"lowNote":36,"highNote":59,"detune":7,"noteShift":12,"pan":-40,"volume":90,"mute":false,"lfoSelect":1,"lfoOwn":false,"microTune":false},{"name":"EP Tine","edited":true,"path":"Keyboard/EP Tine.81v","maxNotes":2,"receiveChannel":16,"lowNote":0,"highNote":127,"detune":9,"noteShift":24,"pan":40,"volume":85,"mute":false,"lfoSelect":0,"lfoOwn":true,"microTune":false},{"name":"Pad Warm","edited":false,"path":null,"maxNotes":0,"receiveChannel":16,"lowNote":0,"highNote":127,"detune":7,"noteShift":24,"pan":0,"volume":99,"mute":true,"lfoSelect":0,"lfoOwn":true,"microTune":false},{"name":"Init","edited":false,"path":"builtin:init","maxNotes":0,"receiveChannel":16,"lowNote":0,"highNote":127,"detune":7,"noteShift":24,"pan":0,"volume":99,"mute":false,"lfoSelect":0,"lfoOwn":true,"microTune":false},{"name":"Init","edited":false,"path":"builtin:init","maxNotes":0,"receiveChannel":16,"lowNote":0,"highNote":127,"detune":7,"noteShift":24,"pan":0,"volume":99,"mute":false,"lfoSelect":0,"lfoOwn":true,"microTune":false},{"name":"Init","edited":false,"path":"builtin:init","maxNotes":0,"receiveChannel":16,"lowNote":0,"highNote":127,"detune":7,"noteShift":24,"pan":0,"volume":99,"mute":false,"lfoSelect":0,"lfoOwn":true,"microTune":false},{"name":"Init","edited":false,"path":"builtin:init","maxNotes":0,"receiveChannel":16,"lowNote":0,"highNote":127,"detune":7,"noteShift":24,"pan":0,"volume":99,"mute":false,"lfoSelect":0,"lfoOwn":true,"microTune":false}],"common":{"microTuneTable":2,"microTuneKey":0,"assignMode":0,"effectSelect":1,"effectData":[20,24,3,60,0,0,50,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49,49]}}})json";
    return reg;
}

} // namespace

namespace {

const std::string kLocalSecret = "3f9a1c0e7b2d4f6a8c1e3b5d7f9a2c4e6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a";

/// Encodes every plugin -> hub fixture and returns the fixture file names that were covered.
std::set<std::string> checkAllPluginToHubEncoders() {
    std::set<std::string> covered;
    auto fixture = [&](const std::string& name) {
        covered.insert(name);
        return "fixtures/valid/plugin-to-hub/" + name;
    };

    {
        const auto encoded = encodePluginRegister(mixCompareRegistration(), kLocalSecret);
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("plugin.register.mixcompare.json"), *encoded);
    }
    {
        auto reg = mixCompareRegistration();
        reg.trackName = "Vocal";
        reg.trackColor = "#E5484D"; // any case in, lower case out
        const auto encoded = encodePluginRegister(reg, kLocalSecret);
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("plugin.register.with-track.json"), *encoded);
    }
    {
        const auto encoded = encodeTrackUpdate(kInstanceId, "Lead Vocal", "#30a46c");
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("track.update.json"), *encoded);
    }
    {
        const auto encoded = encodeTrackUpdate(kInstanceId, "Bus 2", "");
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("track.update.no-color.json"), *encoded);
    }
    {
        const auto encoded = encodeParamUpdates(
            kInstanceId, { { "HOST_GAIN", 0.85, "-3.9 dB" }, { "LPF_ENABLED", 0.0, "Off" } }, "");
        CHECK_EQ(encoded.size(), 1u);
        if (encoded.size() == 1) {
            expectSameJson(fixture("param.update.daw.json"), encoded[0]);
            CHECK(encoded[0].find("originClientId") == std::string::npos); // omitted, never null
        }
    }
    {
        const auto encoded = encodeParamUpdates(kInstanceId, { { "HOST_GAIN", 0.5, "-27.0 dB" } }, "client-1");
        CHECK_EQ(encoded.size(), 1u);
        if (encoded.size() == 1) expectSameJson(fixture("param.update.remote-origin.json"), encoded[0]);
    }
    {
        const auto encoded = encodeStateUpdate(kInstanceId, kMixCompareStateJson());
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("state.update.mixcompare.json"), *encoded);
    }
    {
        const auto encoded = encodePluginRegister(tinyVuRegistration(), kLocalSecret);
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("plugin.register.tinyvu.json"), *encoded);
    }
    {
        const auto encoded = encodeStateUpdate(kTinyVuInstanceId, R"({"numChannels":1})");
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("state.update.tinyvu.json"), *encoded);
    }
    {
        const auto encoded = encodePluginRegister(testToneRegistration(), kLocalSecret);
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("plugin.register.testtone.json"), *encoded);
    }
    {
        const auto encoded = encodeStateUpdate(kTestToneInstanceId, R"({"numChannels":1})");
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("state.update.testtone.json"), *encoded);
    }
    {
        const auto encoded = encodePluginRegister(synth80FxRegistration(), kLocalSecret);
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("plugin.register.synth80fx.json"), *encoded);
    }
    {
        const auto encoded = encodePluginRegister(synth80Registration(), kLocalSecret);
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("plugin.register.synth80.json"), *encoded);
    }
    {
        const auto encoded = encodePluginRegister(synth81zRegistration(), kLocalSecret);
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("plugin.register.synth81z.json"), *encoded);
    }
    {
        const auto encoded = encodeCommandResult("cmd-3", true, R"({"selected":true})", "");
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("command.result.ok.json"), *encoded);
    }
    {
        const auto encoded = encodeCommandResult("cmd-4", false, "{}", "INVALID_PAYLOAD");
        CHECK(encoded.has_value());
        if (encoded) expectSameJson(fixture("command.result.error.json"), *encoded);
    }
    expectSameJson(fixture("sys.ping.json"), encodeSysPing());
    return covered;
}

std::vector<uint8_t> hexToBytes(const std::string& hex) {
    std::vector<uint8_t> out;
    for (size_t i = 0; i + 1 < hex.size(); i += 2) {
        out.push_back(static_cast<uint8_t>(std::stoul(hex.substr(i, 2), nullptr, 16)));
    }
    return out;
}

} // namespace

// ---- hub -> plugin ----------------------------------------------------------------------------

TEST_CASE(hub_to_plugin_valid_fixtures_decode) {
    const auto files = listFixtures("fixtures/valid/hub-to-plugin");
    REQUIRE(!files.empty());
    auto expectations = hubToPluginExpectations();
    std::set<std::string> seen;
    for (const auto& file : files) {
        const std::string name = utf8(file.filename());
        seen.insert(name);
        HubDecodeStatus status = HubDecodeStatus::Invalid;
        const auto msg = decodeHubMessage(readFile(file), &status);
        CHECK_MSG(msg.has_value() && status == HubDecodeStatus::Ok, "failed to decode " + name);
        if (!msg) continue;
        const auto it = expectations.find(name);
        CHECK_MSG(it != expectations.end(), "no expectation for new fixture " + name + " (add one)");
        if (it != expectations.end()) it->second(*msg);
    }
    for (const auto& entry : expectations) {
        CHECK_MSG(seen.count(entry.first) == 1, "expected fixture is missing: " + entry.first);
    }
    testharness::note(std::to_string(files.size()) + " valid hub-to-plugin fixtures");
}

TEST_CASE(hub_to_plugin_valid_fixtures_invoke_the_right_callback) {
    const auto files = listFixtures("fixtures/valid/hub-to-plugin");
    REQUIRE(!files.empty());
    const auto expectations = hubToPluginCallbackExpectations();
    for (const auto& file : files) {
        const std::string name = utf8(file.filename());
        CallbackRecorder rec;
        CHECK_MSG(rec.dispatch(readFile(file)), "dispatch rejected " + name);
        const auto it = expectations.find(name);
        CHECK_MSG(it != expectations.end(), "no callback expectation for new fixture " + name + " (add one)");
        if (it == expectations.end()) continue;
        CHECK_MSG(rec.calls == it->second, name + ": got " + std::to_string(rec.calls.size()) + " call(s)" +
                                               (rec.calls.empty() ? std::string() : ", first: " + rec.calls[0]));
    }
}

TEST_CASE(hub_to_plugin_invalid_fixtures_are_rejected) {
    const auto files = listFixtures("fixtures/invalid/hub-to-plugin");
    REQUIRE(!files.empty());
    for (const auto& file : files) {
        const std::string name = utf8(file.filename());
        const std::string text = readFile(file);
        HubDecodeStatus status = HubDecodeStatus::Ok;
        CHECK_MSG(!decodeHubMessage(text, &status).has_value(), "accepted invalid fixture " + name);
        CHECK_MSG(status == HubDecodeStatus::Invalid, name + " should be Invalid, not ignored as unknown");
        CallbackRecorder rec;
        CHECK_MSG(!rec.dispatch(text), "dispatch accepted " + name);
        CHECK_MSG(rec.calls.empty(), "callback invoked for invalid fixture " + name + ": " +
                                         (rec.calls.empty() ? std::string() : rec.calls[0]));
    }
    testharness::note(std::to_string(files.size()) + " invalid hub-to-plugin fixtures");
}

TEST_CASE(hub_decoder_tolerates_unknown_types_and_fields) {
    HubDecodeStatus status = HubDecodeStatus::Ok;
    CHECK(!decodeHubMessage(R"({"v":1,"type":"future.message","payload":{"x":1}})", &status).has_value());
    CHECK(status == HubDecodeStatus::UnknownType);
    CallbackRecorder rec;
    CHECK(!rec.dispatch(R"({"v":1,"type":"future.message","payload":{}})"));
    CHECK(rec.calls.empty());

    // Unknown envelope and payload fields are ignored.
    const auto msg = decodeHubMessage(
        R"({"v":1,"type":"param.set","extra":[1,{"a":null}],"payload":{"instanceId":"i","paramId":"P",)"
        R"("value":1,"originClientId":"c","future":"x"}})");
    REQUIRE(msg.has_value());
    const auto* set = std::get_if<ParamSetMessage>(&*msg);
    REQUIRE(set != nullptr);
    CHECK_EQ(set->value, 1.0);

    // Integer-valued numbers written with a fraction are integers in JSON Schema terms.
    const auto meter = decodeHubMessage(R"({"v":1.0,"type":"meter.control","payload":{"instanceId":"i","enabled":true,"hz":3e1}})");
    REQUIRE(meter.has_value());
    CHECK_EQ(std::get<MeterControlMessage>(*meter).hz, 30u);
}

TEST_CASE(hub_decoder_rejects_schema_violations) {
    const std::string base = R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":0.5,"originClientId":"c"}})";
    CHECK(decodeHubMessage(base).has_value());

    const char* const bad[] = {
        // envelope
        R"([])",
        R"("param.set")",
        R"({"type":"param.begin","payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":"1","type":"param.begin","payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1.5,"type":"param.begin","payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"type":7,"payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"type":"param.begin"})",
        R"({"v":1,"type":"param.begin","payload":[]})",
        R"({"v":1,"type":"param.begin","id":"","payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"type":"param.begin","id":7,"payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"type":"param.begin","id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"type":"param.begin","ts":-1,"payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"type":"param.begin","ts":1.5,"payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"type":"param.begin","ts":"0","payload":{"instanceId":"i","paramId":"P"}})",
        R"({"v":1,"type":"param.begin","type":"param.end","payload":{"instanceId":"i","paramId":"P"}})",
        // param.begin / end
        R"({"v":1,"type":"param.begin","payload":{"instanceId":"i"}})",
        R"({"v":1,"type":"param.end","payload":{"instanceId":"i","paramId":""}})",
        R"({"v":1,"type":"param.end","payload":{"paramId":"P"}})",
        // param.set
        R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":"0.5","originClientId":"c"}})",
        R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":-0.01,"originClientId":"c"}})",
        R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":1.0000001,"originClientId":"c"}})",
        R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":null,"originClientId":"c"}})",
        R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":0.5}})",
        R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":0.5,"originClientId":""}})",
        R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":0.5,"originClientId":null}})",
        // meter.control
        R"({"v":1,"type":"meter.control","payload":{"instanceId":"i","enabled":1,"hz":30}})",
        R"({"v":1,"type":"meter.control","payload":{"instanceId":"i","enabled":true,"hz":0}})",
        R"({"v":1,"type":"meter.control","payload":{"instanceId":"i","enabled":true,"hz":31}})",
        R"({"v":1,"type":"meter.control","payload":{"instanceId":"i","enabled":true,"hz":15.5}})",
        R"({"v":1,"type":"meter.control","payload":{"instanceId":"i","enabled":true}})",
        // plugin.register.ack
        R"({"v":1,"type":"plugin.register.ack","payload":{"instanceId":"i","instanceShortId":0,"hubId":"h"}})",
        R"({"v":1,"type":"plugin.register.ack","payload":{"instanceId":"i","instanceShortId":4294967296,"hubId":"h"}})",
        R"({"v":1,"type":"plugin.register.ack","payload":{"instanceId":"i","instanceShortId":7}})",
        // command.invoke
        R"({"v":1,"type":"command.invoke","payload":{"instanceId":"i","command":"ui.identify","args":{}}})",
        R"({"v":1,"type":"command.invoke","id":"c","payload":{"instanceId":"i","command":"ui.identify"}})",
        R"({"v":1,"type":"command.invoke","id":"c","payload":{"instanceId":"i","command":"ui.identify","args":[]}})",
        R"({"v":1,"type":"command.invoke","id":"c","payload":{"instanceId":"i","command":"","args":{}}})",
        R"({"v":1,"type":"command.invoke","id":"c","payload":{"command":"ui.identify","args":{}}})",
        // sys.*
        R"({"v":1,"type":"sys.pong","payload":null})",
        R"({"v":1,"type":"sys.error","payload":{"message":"x"}})",
    };
    for (const char* text : bad) {
        HubDecodeStatus status = HubDecodeStatus::Ok;
        CHECK_MSG(!decodeHubMessage(text, &status).has_value(), std::string("accepted: ") + text);
        CHECK_MSG(status == HubDecodeStatus::Invalid, std::string("not Invalid: ") + text);
        CallbackRecorder rec;
        rec.dispatch(text);
        CHECK_MSG(rec.calls.empty(), std::string("callback for: ") + text);
    }

    // Boundaries that are valid.
    CHECK(decodeHubMessage(R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":0,"originClientId":"c"}})").has_value());
    CHECK(decodeHubMessage(R"({"v":1,"type":"param.set","payload":{"instanceId":"i","paramId":"P","value":1,"originClientId":"c"}})").has_value());
    CHECK(decodeHubMessage(R"({"v":1,"type":"plugin.register.ack","payload":{"instanceId":"i","instanceShortId":4294967295,"hubId":"h"}})").has_value());
    CHECK(decodeHubMessage(R"({"v":1,"type":"meter.control","payload":{"instanceId":"i","enabled":false,"hz":1}})").has_value());
    CHECK(decodeHubMessage(R"({"v":1,"type":"param.begin","id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","ts":0,"payload":{"instanceId":"i","paramId":"P"}})").has_value());
}

// ---- plugin -> hub ----------------------------------------------------------------------------

TEST_CASE(plugin_to_hub_encoders_match_fixtures) {
    const auto covered = checkAllPluginToHubEncoders();
    const auto files = listFixtures("fixtures/valid/plugin-to-hub");
    REQUIRE(!files.empty());
    for (const auto& file : files) {
        const std::string name = utf8(file.filename());
        CHECK_MSG(covered.count(name) == 1, "no encoder test for new fixture " + name + " (add one)");
    }
}

TEST_CASE(plugin_to_hub_encoders_match_fixtures_under_comma_locale) {
    std::string localeName;
    const auto comma = testharness::findCommaDecimalLocale(&localeName);
    if (!comma) {
        testharness::note("SKIPPED: no locale with a ',' decimal separator is installed");
        return;
    }
    testharness::note("using global locale " + localeName);
    testharness::ScopedGlobalLocale scoped(*comma);
    checkAllPluginToHubEncoders();

    const auto update = encodeParamUpdates(kInstanceId, { { "HOST_GAIN", 0.85, "-3,9 dB" } }, "");
    REQUIRE(update.size() == 1u);
    CHECK(update[0].find("\"value\":0.85,") != std::string::npos);
    CHECK(update[0].find("0,85") == std::string::npos);
}

TEST_CASE(encoders_cannot_produce_invalid_plugin_to_hub_shapes) {
    // invalid/plugin-to-hub/param.update.empty-changes.json
    CHECK(encodeParamUpdates(kInstanceId, {}, "").empty());
    // invalid/plugin-to-hub/param.update.nan-literal.json
    const double nan = std::numeric_limits<double>::quiet_NaN();
    const double inf = std::numeric_limits<double>::infinity();
    CHECK(encodeParamUpdates(kInstanceId, { { "HOST_GAIN", nan, "nan dB" } }, "").empty());
    CHECK(encodeParamUpdates(kInstanceId, { { "HOST_GAIN", inf, "" }, { "X", -inf, "" } }, "").empty());
    {
        const auto mixed = encodeParamUpdates(kInstanceId, { { "A", nan, "" }, { "B", 0.25, "b" } }, "");
        REQUIRE(mixed.size() == 1u);
        const auto doc = parseJson(mixed[0]);
        REQUIRE(doc.has_value());
        const auto& changes = doc->find("payload")->find("changes")->items();
        REQUIRE(changes.size() == 1u);
        CHECK_EQ(changes[0].find("id")->asString(), std::string("B"));
    }
    // invalid/plugin-to-hub/param.update.out-of-range.json: values are clamped into [0, 1].
    {
        const auto clamped = encodeParamUpdates(kInstanceId, { { "A", 2.0, "" }, { "B", -0.5, "" } }, "");
        REQUIRE(clamped.size() == 1u);
        const auto doc = parseJson(clamped[0]);
        REQUIRE(doc.has_value());
        const auto& changes = doc->find("payload")->find("changes")->items();
        REQUIRE(changes.size() == 2u);
        CHECK_EQ(changes[0].find("value")->asNumber(), 1.0);
        CHECK_EQ(changes[1].find("value")->asNumber(), 0.0);
    }
    // invalid/plugin-to-hub/param.update.decimal-comma.json: see the comma-locale test above.

    // invalid/plugin-to-hub/track.update.color-uppercase.json: colours go out in lower case.
    {
        const auto out = encodeTrackUpdate(kInstanceId, "Vocal", "#E5484D");
        REQUIRE(out.has_value());
        CHECK(out->find("\"trackColor\":\"#e5484d\"") != std::string::npos);
    }
    // Anything that is not #rrggbb means "no colour": the field is left out, never invalid.
    for (const std::string& bad : { std::string("red"), std::string("#e5484"), std::string("#e5484d00"),
                                    std::string("e5484d"), std::string("#gg0000"), std::string(" #e5484d") }) {
        const auto out = encodeTrackUpdate(kInstanceId, "Vocal", bad);
        REQUIRE(out.has_value());
        CHECK_MSG(out->find("trackColor") == std::string::npos, bad);
        auto reg = mixCompareRegistration();
        reg.trackColor = bad;
        const auto regOut = encodePluginRegister(reg, kLocalSecret);
        REQUIRE(regOut.has_value());
        CHECK_MSG(regOut->find("trackColor") == std::string::npos, bad);
    }
    // invalid/plugin-to-hub/track.update.name-too-long.json: names are cut to 128 code points.
    {
        const auto out = encodeTrackUpdate(kInstanceId, std::string(129, 'x'), "");
        REQUIRE(out.has_value());
        const auto doc = parseJson(*out);
        REQUIRE(doc.has_value());
        CHECK_EQ(doc->find("payload")->find("trackName")->asString().size(), 128u);
    }
    // invalid/plugin-to-hub/track.update.missing-track-name.json: trackName is always present.
    {
        const auto out = encodeTrackUpdate(kInstanceId, "", "#e5484d");
        REQUIRE(out.has_value());
        const auto doc = parseJson(*out);
        REQUIRE(doc.has_value());
        const auto* name = doc->find("payload")->find("trackName");
        REQUIRE(name != nullptr);
        CHECK_EQ(name->asString(), std::string());
    }
    CHECK(!encodeTrackUpdate("", "Vocal", "#e5484d").has_value());

    // Every invalid/plugin-to-hub fixture must be one the hub rejects; make sure none of them
    // is byte-identical to something our encoders produce for the matching input.
    for (const auto& file : listFixtures("fixtures/invalid/plugin-to-hub")) {
        const std::string text = readFile(file);
        for (const auto& produced : encodeParamUpdates(kInstanceId, { { "HOST_GAIN", 0.85, "-3.9 dB" } }, "")) {
            CHECK(produced != text);
        }
    }
}

TEST_CASE(param_update_options_and_splitting) {
    // originClientId is omitted when empty or not a valid ClientId, never null.
    for (const std::string& origin : { std::string(), std::string(65, 'c') }) {
        const auto out = encodeParamUpdates(kInstanceId, { { "A", 0.5, "x" } }, origin);
        REQUIRE(out.size() == 1u);
        CHECK(out[0].find("originClientId") == std::string::npos);
        CHECK(out[0].find("null") == std::string::npos);
    }
    // Changes with invalid ids are dropped; an invalid instanceId produces nothing.
    CHECK(encodeParamUpdates(kInstanceId, { { "", 0.5, "" } }, "").empty());
    CHECK(encodeParamUpdates(kInstanceId, { { std::string(65, 'p'), 0.5, "" } }, "").empty());
    CHECK(encodeParamUpdates(kInstanceId, { { "bad\xFF", 0.5, "" } }, "").empty());
    CHECK(encodeParamUpdates("", { { "A", 0.5, "" } }, "").empty());

    // More than 512 changes are split into several schema-valid messages.
    std::vector<jmremote::ParamChange> many;
    for (int i = 0; i < 1000; ++i) many.push_back({ "P" + std::to_string(i), (i % 100) / 100.0, "t" });
    const auto out = encodeParamUpdates(kInstanceId, many, "client-1");
    REQUIRE(out.size() == 2u);
    size_t total = 0;
    for (const auto& text : out) {
        const auto doc = parseJson(text);
        REQUIRE(doc.has_value());
        const auto& changes = doc->find("payload")->find("changes")->items();
        CHECK(changes.size() <= kMaxParamChangesPerMessage);
        CHECK_EQ(doc->find("payload")->find("originClientId")->asString(), std::string("client-1"));
        total += changes.size();
    }
    CHECK_EQ(total, 1000u);

    // displayText is sanitized and truncated to 64 code points.
    std::string longText;
    for (int i = 0; i < 70; ++i) longText += "\xE6\x97\xA5";
    const auto text = encodeParamUpdates(kInstanceId, { { "A", 0.5, longText + "\xFF" } }, "");
    REQUIRE(text.size() == 1u);
    const auto doc = parseJson(text[0]);
    REQUIRE(doc.has_value());
    const auto& display = doc->find("payload")->find("changes")->items()[0].find("displayText")->asString();
    CHECK_EQ(utf8Length(display), 64u);
    CHECK_EQ(display, longText.substr(0, 64 * 3));
}

TEST_CASE(register_keeps_a_large_product_whole) {
    // ZeroStrip: more than 500 parameters and close to 200 meter fields. None may be cut off.
    auto reg = mixCompareRegistration();
    const auto prototype = reg.params.at(0);
    reg.params.clear();
    for (int i = 0; i < 600; ++i) {
        reg.params.push_back(prototype);
        reg.params.back().id = "PARAM_" + std::to_string(i);
    }
    reg.meterLayout.levelFields.clear();
    for (int i = 0; i < 200; ++i) reg.meterLayout.levelFields.push_back("field" + std::to_string(i));
    const auto out = encodePluginRegister(reg, kLocalSecret);
    REQUIRE(out.has_value());
    const auto doc = parseJson(*out);
    REQUIRE(doc.has_value());
    CHECK_EQ(doc->find("payload")->find("params")->items().size(), 600u);
    CHECK_EQ(doc->find("payload")->find("meterLayout")->find("levelFields")->items().size(), 200u);
}

TEST_CASE(register_sanitizes_caller_data) {
    // Required identity fields.
    {
        auto reg = mixCompareRegistration();
        reg.pluginType = "MixCompare"; // pattern ^[a-z0-9][a-z0-9-]*$
        CHECK(!encodePluginRegister(reg, kLocalSecret).has_value());
        reg.pluginType = "-mix";
        CHECK(!encodePluginRegister(reg, kLocalSecret).has_value());
        reg.pluginType = "mix-compare2";
        CHECK(encodePluginRegister(reg, kLocalSecret).has_value());
        reg.instanceId.clear();
        CHECK(!encodePluginRegister(reg, kLocalSecret).has_value());
    }
    CHECK(!encodePluginRegister(mixCompareRegistration(), "not-a-token").has_value());
    CHECK(!encodePluginRegister(mixCompareRegistration(), std::string(64, 'A')).has_value());

    auto encodeAndParse = [](const jmremote::PluginRegistration& reg) -> JsonValue {
        const auto text = encodePluginRegister(reg, kLocalSecret);
        if (!text) return JsonValue();
        auto doc = parseJson(*text); // must also satisfy the default size / depth limits
        return doc ? *doc : JsonValue();
    };

    // initialState must be a JSON object; anything else becomes {}.
    for (const std::string& bad : { std::string(), std::string("not json"), std::string("[1,2]"),
                                   std::string("{\"a\":NaN}"), std::string("{\"a\":1,\"a\":2}"),
                                   std::string("{\"a\":1} trailing"), std::string("\"str\"") }) {
        auto reg = mixCompareRegistration();
        reg.initialStateJson = bad;
        const JsonValue doc = encodeAndParse(reg);
        REQUIRE(doc.isObject());
        const JsonValue* state = doc.find("payload")->find("initialState");
        REQUIRE(state != nullptr);
        CHECK_MSG(state->isObject() && state->members().empty(), "initialState fallback for: " + bad);
    }

    // initialState is embedded two levels deep, so it may nest at most 30 levels itself.
    auto nested = [](int depth) {
        std::string s;
        for (int i = 0; i < depth; ++i) s += "{\"a\":";
        s += "1";
        for (int i = 0; i < depth; ++i) s += "}";
        return s;
    };
    {
        auto reg = mixCompareRegistration();
        reg.initialStateJson = nested(30);
        const JsonValue doc = encodeAndParse(reg);
        REQUIRE(doc.isObject());
        CHECK(!doc.find("payload")->find("initialState")->members().empty());
        reg.initialStateJson = nested(31);
        const JsonValue doc2 = encodeAndParse(reg);
        REQUIRE(doc2.isObject());
        CHECK(doc2.find("payload")->find("initialState")->members().empty());
    }

    // Params: invalid ids / kinds are dropped, ranges and numbers sanitized, optional fields omitted.
    {
        auto reg = mixCompareRegistration();
        reg.params.clear();
        jmremote::ParamDescriptor p;
        p.id = "OK";
        p.name = std::string(200, 'n');
        p.kind = "float";
        p.hasRealRange = true;
        p.minReal = std::numeric_limits<double>::quiet_NaN();
        p.maxReal = 1.0;
        p.defaultNorm = std::numeric_limits<double>::infinity();
        p.value = 1.5;
        p.unit = "";
        p.displayText = "\xFF";
        reg.params.push_back(p);
        jmremote::ParamDescriptor badKind = p;
        badKind.id = "BAD_KIND";
        badKind.kind = "int";
        reg.params.push_back(badKind);
        jmremote::ParamDescriptor badId = p;
        badId.id = "";
        reg.params.push_back(badId);
        reg.capabilities.assign(40, "c");
        reg.meterLayout.levelFields = { "L", "", std::string(40, 'f') };
        reg.meterLayout.spectrumBins = 1000;

        const JsonValue doc = encodeAndParse(reg);
        REQUIRE(doc.isObject());
        const JsonValue& payload = *doc.find("payload");
        const auto& params = payload.find("params")->items();
        REQUIRE(params.size() == 1u);
        const JsonValue& d = params[0];
        CHECK_EQ(d.find("id")->asString(), std::string("OK"));
        CHECK_EQ(d.find("name")->asString().size(), 128u);
        CHECK(d.find("minReal") == nullptr);
        CHECK(d.find("maxReal") == nullptr);
        CHECK(d.find("unit") == nullptr);
        CHECK(d.find("labels") == nullptr);
        CHECK_EQ(d.find("defaultNorm")->asNumber(), 0.0);
        CHECK_EQ(d.find("value")->asNumber(), 1.0);
        CHECK_EQ(d.find("displayText")->asString(), std::string("\xEF\xBF\xBD"));
        CHECK_EQ(payload.find("capabilities")->items().size(), 32u);
        const auto& fields = payload.find("meterLayout")->find("levelFields")->items();
        REQUIRE(fields.size() == 3u);
        CHECK_EQ(fields[0].asString(), std::string("L"));
        CHECK_EQ(fields[1].asString(), std::string("#1"));
        CHECK_EQ(fields[2].asString().size(), 32u);
        CHECK_EQ(payload.find("meterLayout")->find("spectrumBins")->asNumber(), 256.0);
    }
}

TEST_CASE(state_update_and_command_result_validate_raw_json) {
    // state.update is only produced for a JSON object patch.
    for (const std::string& bad : { std::string(), std::string("null"), std::string("[]"), std::string("{"),
                                   std::string("{\"a\":0,5}"), std::string("{\"a\":Infinity}") }) {
        CHECK_MSG(!encodeStateUpdate(kInstanceId, bad).has_value(), "state.update for: " + bad);
    }
    CHECK(encodeStateUpdate(kInstanceId, "{}").has_value());
    CHECK(encodeStateUpdate(kInstanceId, " {\"activeTrackId\":\"t\"} ").has_value());
    CHECK(!encodeStateUpdate("", "{}").has_value());

    // command.result: data falls back to {}, unknown error codes become INVALID_PAYLOAD.
    {
        const auto text = encodeCommandResult("cmd-9", true, "not json", "");
        REQUIRE(text.has_value());
        const auto doc = parseJson(*text);
        REQUIRE(doc.has_value());
        CHECK(doc->find("payload")->find("data")->isObject());
        CHECK(doc->find("payload")->find("error") == nullptr);
    }
    {
        const auto text = encodeCommandResult("cmd-9", false, "", "Something went wrong");
        REQUIRE(text.has_value());
        const auto doc = parseJson(*text);
        REQUIRE(doc.has_value());
        CHECK_EQ(doc->find("payload")->find("error")->asString(), std::string("INVALID_PAYLOAD"));
        CHECK(doc->find("payload")->find("data")->members().empty());
    }
    {
        const auto text = encodeCommandResult("cmd-9", false, "{}", "COMMAND_FORBIDDEN");
        REQUIRE(text.has_value());
        CHECK(text->find("\"error\":\"COMMAND_FORBIDDEN\"") != std::string::npos);
    }
    CHECK(!encodeCommandResult("", true, "{}", "").has_value());
    CHECK(!encodeCommandResult(std::string(65, 'x'), true, "{}", "").has_value());
}

// ---- binary meter frames ----------------------------------------------------------------------

TEST_CASE(level_meter_frames_match_binary_fixtures) {
    const auto files = listFixtures("fixtures/binary/valid");
    REQUIRE(!files.empty());
    std::set<std::string> checked;
    for (const auto& file : files) {
        const std::string name = utf8(file.filename());
        const JsonValue fixture = parseFixtureJson(file);
        const JsonValue* expect = fixture.find("expect");
        const JsonValue* hex = fixture.find("hex");
        REQUIRE_MSG(expect != nullptr && hex != nullptr && hex->isString(), name);
        if (expect->find("frameType")->asNumber() != 1.0) continue; // only level frames are produced by the plugin

        std::vector<float> levels;
        for (const auto& v : expect->find("levels")->items()) levels.push_back(static_cast<float>(v.asNumber()));
        const auto shortId = static_cast<uint32_t>(expect->find("instanceShortId")->asNumber());
        const auto seq = static_cast<uint32_t>(expect->find("seq")->asNumber());
        const auto frame = jmremote::encodeLevelMeterFrame(shortId, seq, levels.data(), levels.size());
        const auto expected = hexToBytes(hex->asString());
        CHECK_MSG(frame == expected, "frame bytes differ for " + name);
        CHECK_EQ(frame.size(), 16u + static_cast<size_t>(expect->find("payloadBytes")->asNumber()));
        checked.insert(name);
    }
    CHECK(checked.count("level-5ch.json") == 1);
    CHECK(checked.count("level-seq-max.json") == 1);
}

TEST_CASE(spectrum_frames_match_binary_fixtures) {
    const auto files = listFixtures("fixtures/binary/valid");
    std::set<std::string> checked;
    for (const auto& file : files) {
        const std::string name = utf8(file.filename());
        const JsonValue fixture = parseFixtureJson(file);
        const JsonValue* expect = fixture.find("expect");
        if (expect->find("frameType")->asNumber() != 2.0) continue;

        std::vector<uint8_t> bins;
        for (const auto& v : expect->find("spectrum")->items()) bins.push_back(static_cast<uint8_t>(v.asNumber()));
        const auto shortId = static_cast<uint32_t>(expect->find("instanceShortId")->asNumber());
        const auto seq = static_cast<uint32_t>(expect->find("seq")->asNumber());
        const auto frame = jmremote::encodeSpectrumFrame(shortId, seq, bins.data(), bins.size());
        CHECK_MSG(frame == hexToBytes(fixture.find("hex")->asString()), "frame bytes differ for " + name);
        checked.insert(name);
    }
    CHECK(checked.count("spectrum-512.json") == 1);
}

TEST_CASE(spectrum_db_to_byte_is_linear_over_minus_100_to_0) {
    CHECK_EQ(static_cast<int>(jmremote::spectrumDbToByte(-100.0f)), 0);
    CHECK_EQ(static_cast<int>(jmremote::spectrumDbToByte(-200.0f)), 0);
    CHECK_EQ(static_cast<int>(jmremote::spectrumDbToByte(0.0f)), 255);
    CHECK_EQ(static_cast<int>(jmremote::spectrumDbToByte(6.0f)), 255);
    CHECK_EQ(static_cast<int>(jmremote::spectrumDbToByte(-50.0f)), 128);
    CHECK_EQ(static_cast<int>(jmremote::spectrumDbToByte(std::numeric_limits<float>::quiet_NaN())), 0);
}

// ---- hub.json discovery -----------------------------------------------------------------------

namespace {

struct ScopedEnv {
    std::string name;
    bool hadValue = false;
    std::string oldValue;

    ScopedEnv(std::string n, const std::string& value) : name(std::move(n)) {
        if (const char* old = std::getenv(name.c_str())) {
            hadValue = true;
            oldValue = old;
        }
        set(value.c_str());
    }
    ~ScopedEnv() { set(hadValue ? oldValue.c_str() : nullptr); }

    void set(const char* value) {
#ifdef _WIN32
        _putenv_s(name.c_str(), value != nullptr ? value : "");
#else
        if (value != nullptr) setenv(name.c_str(), value, 1);
        else unsetenv(name.c_str());
#endif
    }
};

} // namespace

TEST_CASE(home_outside_a_sandbox_container) {
    using jmremote::detail::homeOutsideContainer;
    CHECK_EQ(homeOutsideContainer("/Users/me/Library/Containers/com.apple.garageband10/Data"), std::string("/Users/me"));
    CHECK_EQ(homeOutsideContainer("/Volumes/Ext/me/Library/Containers/a.b/Data"), std::string("/Volumes/Ext/me"));
    // Not a container: unchanged.
    for (const char* home : { "/Users/me", "/tmp/product-tests", "", "/Users/me/Library/Containers",
                              "/Users/me/Library/Group Containers/x", "/Library/Containers/a.b/Data" }) {
        CHECK_EQ(homeOutsideContainer(home), std::string(home));
    }
}

TEST_CASE(discover_local_hub_parses_hub_json) {
    const fs::path root = fs::temp_directory_path() / "jmremote-client-tests";
#ifdef _WIN32
    const char* envName = "LOCALAPPDATA";
    const fs::path hubDir = root / "JmRemote";
#elif defined(__APPLE__)
    const char* envName = "HOME";
    const fs::path hubDir = root / "Library" / "Application Support" / "JmRemote";
#else
    const char* envName = "XDG_RUNTIME_DIR";
    const fs::path hubDir = root / "jmremote";
#endif
    std::error_code ec;
    fs::create_directories(hubDir, ec);
    REQUIRE(!ec);
    ScopedEnv env(envName, root.string());

    auto writeHubJson = [&](const std::string& content) {
        std::ofstream out(hubDir / "hub.json", std::ios::binary | std::ios::trunc);
        out << content;
    };
    const std::string secret = std::string(64, 'a');

    {
        writeHubJson(R"({"pid":123,"loopbackPort":18765,"localSecret":")" + secret +
                     R"(","lanUrl":"http://192.168.1.10:8765"})");
        jmremote::HubDiscoveryInfo info;
        CHECK(jmremote::discoverLocalHub(info));
        CHECK_EQ(info.loopbackPort, static_cast<uint16_t>(18765));
        CHECK_EQ(info.localSecret, secret);
        CHECK_EQ(info.lanUrl, std::string("http://192.168.1.10:8765"));
    }
    {
        // Key order does not matter, a BOM is tolerated, lanUrl is optional.
        writeHubJson("\xEF\xBB\xBF" R"({"localSecret":")" + secret + R"(","loopbackPort":18770})");
        jmremote::HubDiscoveryInfo info;
        CHECK(jmremote::discoverLocalHub(info));
        CHECK_EQ(info.loopbackPort, static_cast<uint16_t>(18770));
        CHECK(info.lanUrl.empty());
    }
#ifdef __APPLE__
    {
        // A sandboxed host: HOME is its container, the hub's file is in the user's own home.
        const fs::path container = root / "Library" / "Containers" / "com.example.host" / "Data";
        fs::create_directories(container, ec);
        REQUIRE(!ec);
        ScopedEnv sandboxed("HOME", container.string());
        jmremote::HubDiscoveryInfo info;
        CHECK(jmremote::discoverLocalHub(info));
        CHECK_EQ(info.loopbackPort, static_cast<uint16_t>(18770));
    }
#endif
    for (const std::string& bad : {
             std::string(R"({"loopbackPort":0,"localSecret":"s"})"),
             std::string(R"({"loopbackPort":65536,"localSecret":"s"})"),
             std::string(R"({"loopbackPort":18765.5,"localSecret":"s"})"),
             std::string(R"({"loopbackPort":"18765","localSecret":"s"})"),
             std::string(R"({"loopbackPort":18765,"localSecret":""})"),
             std::string(R"({"loopbackPort":18765})"),
             std::string(R"({"loopbackPort":18765,"localSecret":"s")"),
             std::string(R"({"note":"\"loopbackPort\":1","localSecret":"s"})"),
         }) {
        writeHubJson(bad);
        jmremote::HubDiscoveryInfo info;
        CHECK_MSG(!jmremote::discoverLocalHub(info), "accepted hub.json: " + bad);
    }
    fs::remove_all(root, ec);
}

int main() { return testharness::runAll(); }
