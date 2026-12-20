// IPlug2RemoteBridge / IPlug2RemoteSession against a stub of the iPlug2 API (tests/stub). No network:
// the hub's messages are fed in through the same queue the network thread uses, and the outgoing
// parameter changes are read before they would go to the client.

#include "IPlug2RemoteSession.h"
#include "IPlug2TrackInfo.h"
#include "TestHarness.h"

#include <cctype>
#include <optional>
#include <string>
#include <vector>

namespace jmremote {

struct IPlug2RemoteBridgeTestAccess {
    using Event = IPlug2RemoteBridge::Event;

    /// What setEnabled(true) does to the bridge's own state, without starting the client.
    static void prime(IPlug2RemoteBridge& b) {
        b.enabled_ = true;
        for (size_t i = 0; i < b.entries_.size(); ++i) {
            b.entries_[i].lastSentNorm = b.describe(i).value;
            b.entries_[i].hasSent = true;
        }
    }
    static void connection(IPlug2RemoteBridge& b, bool connected) {
        Event e;
        e.kind = Event::Kind::Connection;
        e.flag = connected;
        e.a = connected ? "Connected" : "Disconnected from JmRemote Hub";
        b.push(std::move(e));
    }
    static void begin(IPlug2RemoteBridge& b, const std::string& id) {
        Event e;
        e.kind = Event::Kind::ParamBegin;
        e.a = id;
        b.push(std::move(e));
    }
    static void set(IPlug2RemoteBridge& b, const std::string& id, double norm, const std::string& origin) {
        Event e;
        e.kind = Event::Kind::ParamSet;
        e.a = id;
        e.b = origin;
        e.value = norm;
        b.push(std::move(e));
    }
    static void end(IPlug2RemoteBridge& b, const std::string& id) {
        Event e;
        e.kind = Event::Kind::ParamEnd;
        e.a = id;
        b.push(std::move(e));
    }
    static void apply(IPlug2RemoteBridge& b) { b.applyQueuedEvents(); }
    static bool parseText(IPlug2RemoteBridge& b, const std::string& args, std::string& data, std::string& err) {
        return b.parseParamText(args, data, err);
    }
    static std::vector<std::pair<std::string, std::vector<ParamChange>>> changes(IPlug2RemoteBridge& b) {
        return b.collectParamChanges();
    }
};

struct IPlug2RemoteSessionTestAccess {
    static bool command(IPlug2RemoteSession& s, const std::string& cmd, std::string& data, std::string& err) {
        return s.handleCommand(cmd, "{}", data, err);
    }
};

} // namespace jmremote

using jmremote::IPlug2BridgeOptions;
using jmremote::IPlug2RemoteBridge;
using T = jmremote::IPlug2RemoteBridgeTestAccess;

namespace {

// 0: a gain in dB, 1: an enum, 2: a 0..1 generic value, 3: internal (not exposed)
struct FakePlugin : iplug::IPlugAPIBase {
    FakePlugin() : iplug::IPlugAPIBase(4) {
        GetParam(0)->InitDouble("Master", -12.0, -30.0, 0.0, "dB");
        GetParam(1)->InitEnum("FX 1 Type", 0, { "Off", "Synth Chorus", "Studio Chorus" });
        GetParam(2)->InitDouble("FX 1 P0", 0.25, 0.0, 1.0, "");
        GetParam(3)->InitDouble("Internal", 0.0, 0.0, 1.0, "");
    }
};

IPlug2BridgeOptions options() {
    IPlug2BridgeOptions o;
    o.exposedParams = { { "MASTER_VOLUME", 0 }, { "SLOT1_TYPE", 1 }, { "SLOT1_P0", 2 },
                        { "BAD_INDEX", 99 }, { "SLOT1_P0", 3 }, { "", 3 } };
    o.instanceId = "test-instance";
    return o;
}

std::string callsText(const FakePlugin& p) {
    std::string out;
    for (const auto& c : p.calls) {
        char buf[64];
        std::snprintf(buf, sizeof(buf), "%s:%d:%.3f ", c.what.c_str(), c.paramIdx, c.value);
        out += buf;
    }
    return out;
}

} // namespace

TEST_CASE(exposed_params_skip_bad_index_and_repeated_ids) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());
    CHECK_EQ(bridge.numExposedParams(), static_cast<size_t>(3));
    CHECK_EQ(bridge.instanceId(), std::string("test-instance"));
}

TEST_CASE(descriptors_follow_the_iparams) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());

    const auto master = bridge.describe(0);
    CHECK_EQ(master.id, std::string("MASTER_VOLUME"));
    CHECK_EQ(master.name, std::string("Master"));
    CHECK_EQ(master.kind, std::string("float"));
    CHECK_EQ(master.unit, std::string("dB"));
    CHECK(master.hasRealRange);
    CHECK_EQ(master.minReal, -30.0);
    CHECK_EQ(master.maxReal, 0.0);
    CHECK_EQ(master.value, 0.6);
    CHECK_EQ(master.defaultNorm, 0.6);
    CHECK_EQ(master.displayText, std::string("-12.0"));

    const auto type = bridge.describe(1);
    CHECK_EQ(type.kind, std::string("enum"));
    REQUIRE(type.labels.size() == 3);
    CHECK_EQ(type.labels[0], std::string("Off"));
    CHECK_EQ(type.labels[2], std::string("Studio Chorus"));
    CHECK(!type.hasRealRange);
    CHECK_EQ(type.displayText, std::string("Off"));
}

TEST_CASE(product_display_text_replaces_getdisplay) {
    FakePlugin plugin;
    IPlug2BridgeOptions opts = options();
    // As a product that formats readouts like its own editor (e.g. Synth-80's "4.0k Hz").
    opts.displayText = [](int paramIdx, const iplug::IParam& p) {
        return std::to_string(paramIdx) + ":" + std::to_string(static_cast<int>(p.Value())) + " dB";
    };
    IPlug2RemoteBridge bridge(plugin, "synth80", "Synth-80", "1.0.0", "VST3", opts);
    CHECK_EQ(bridge.describe(0).displayText, std::string("0:-12 dB"));
    T::prime(bridge);
    plugin.GetParam(0)->value_ = -6.0;
    const auto batches = T::changes(bridge);
    REQUIRE(batches.size() == 1);
    CHECK_EQ(batches[0].second[0].displayText, std::string("0:-6 dB"));
}

TEST_CASE(phone_gesture_drives_host_and_editor_in_order) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());
    T::prime(bridge);

    T::begin(bridge, "SLOT1_P0");
    T::begin(bridge, "SLOT1_P0"); // a second phone: the host sees one gesture
    T::set(bridge, "SLOT1_P0", 0.5, "phone-a");
    T::set(bridge, "SLOT1_P0", 1.5, "phone-a"); // clamped
    T::set(bridge, "NOT_EXPOSED", 0.5, "phone-a");
    T::end(bridge, "SLOT1_P0");
    T::end(bridge, "SLOT1_P0");
    CHECK(plugin.calls.empty()); // nothing touches the plugin before OnIdle
    T::apply(bridge);

    CHECK_EQ(callsText(plugin), std::string("begin:2:0.000 setUI:2:0.500 setDelegate:2:0.500 "
                                            "setUI:2:1.000 setDelegate:2:1.000 end:2:0.000 "));
    CHECK_EQ(plugin.GetParam(2)->value_, 1.0);
}

TEST_CASE(lost_connection_ends_open_gestures) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());
    T::prime(bridge);
    T::begin(bridge, "MASTER_VOLUME");
    T::begin(bridge, "SLOT1_TYPE");
    T::end(bridge, "SLOT1_TYPE");
    T::connection(bridge, false);
    T::apply(bridge);
    CHECK_EQ(callsText(plugin), std::string("begin:0:0.000 begin:1:0.000 end:1:0.000 end:0:0.000 "));
}

TEST_CASE(changes_are_sent_once_and_grouped_by_origin) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());
    T::prime(bridge);

    CHECK(T::changes(bridge).empty()); // the registration carried these values

    plugin.GetParam(0)->value_ = -6.0; // host automation / the plugin's own editor
    T::set(bridge, "SLOT1_TYPE", 1.0, "phone-a");
    T::apply(bridge);
    plugin.GetParam(3)->value_ = 0.5; // not exposed: never sent
    auto batches = T::changes(bridge);
    REQUIRE(batches.size() == 2);
    CHECK_EQ(batches[0].first, std::string(""));
    REQUIRE(batches[0].second.size() == 1);
    CHECK_EQ(batches[0].second[0].id, std::string("MASTER_VOLUME"));
    CHECK_EQ(batches[0].second[0].value, 0.8);
    CHECK_EQ(batches[0].second[0].displayText, std::string("-6.0"));
    CHECK_EQ(batches[1].first, std::string("phone-a"));
    REQUIRE(batches[1].second.size() == 1);
    CHECK_EQ(batches[1].second[0].id, std::string("SLOT1_TYPE"));
    CHECK_EQ(batches[1].second[0].displayText, std::string("Studio Chorus"));

    CHECK(T::changes(bridge).empty()); // sent once

    // A phone value that changed nothing does not tag a later host change with its origin.
    T::set(bridge, "SLOT1_P0", plugin.GetParam(2)->GetNormalized(), "phone-b");
    T::apply(bridge);
    CHECK(T::changes(bridge).empty());
    plugin.GetParam(2)->value_ = 0.75;
    batches = T::changes(bridge);
    REQUIRE(batches.size() == 1);
    CHECK_EQ(batches[0].first, std::string(""));
}

TEST_CASE(reconnection_sends_every_exposed_param_again) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());
    T::prime(bridge);
    T::connection(bridge, true);
    T::apply(bridge);
    const auto batches = T::changes(bridge);
    REQUIRE(batches.size() == 1);
    CHECK_EQ(batches[0].second.size(), static_cast<size_t>(3));
    CHECK(T::changes(bridge).empty());
}

TEST_CASE(stalled_idle_caps_queued_values_but_keeps_gestures) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());
    T::prime(bridge);
    T::begin(bridge, "SLOT1_P0");
    for (size_t i = 0; i < IPlug2RemoteBridge::kMaxQueuedParamSets + 100; ++i) T::set(bridge, "SLOT1_P0", 0.5, "");
    T::end(bridge, "SLOT1_P0");
    T::apply(bridge);
    size_t sets = 0;
    for (const auto& c : plugin.calls) sets += c.what == "setUI" ? 1 : 0;
    CHECK_EQ(sets, IPlug2RemoteBridge::kMaxQueuedParamSets);
    CHECK_EQ(plugin.calls.front().what, std::string("begin"));
    CHECK_EQ(plugin.calls.back().what, std::string("end"));
}

TEST_CASE(nothing_is_applied_while_off) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());
    T::set(bridge, "SLOT1_P0", 0.5, "");
    bridge.processIdle(); // not enabled
    CHECK(plugin.calls.empty());
}

TEST_CASE(random_instance_ids_are_uuid_v4) {
    const auto a = IPlug2RemoteBridge::newInstanceId();
    const auto b = IPlug2RemoteBridge::newInstanceId();
    CHECK(a != b);
    REQUIRE(a.size() == 36);
    CHECK(a[8] == '-' && a[13] == '-' && a[18] == '-' && a[23] == '-');
    CHECK(a[14] == '4');
    CHECK(a[19] == '8' || a[19] == '9' || a[19] == 'a' || a[19] == 'b');
    for (char c : a) CHECK(c == '-' || std::isxdigit(static_cast<unsigned char>(c)));
}

TEST_CASE(session_persists_instance_and_user_off) {
    FakePlugin plugin;
    jmremote::IPlug2RemoteSession::Product product;
    product.pluginType = "synth80fx";
    product.pluginName = "Synth-80 FX";
    product.pluginVersion = "1.0.0";
    jmremote::IPlug2RemoteSession session(plugin, product);

    CHECK(session.persistedState().isEmpty());
    CHECK(session.info().enabled);
    CHECK(!session.info().running);

    session.setUserEnabled(false);
    CHECK(!session.info().enabled);
    CHECK_EQ(session.info().status, std::string("Off"));
    CHECK(session.persistedState().userOff);

    jmremote::IPlug2RemoteSession::PersistedState restored;
    restored.instanceId = "from-state";
    restored.userOff = false;
    session.restorePersistedState(restored);
    CHECK_EQ(session.persistedState().instanceId, std::string("from-state"));
    CHECK(session.info().enabled);
    CHECK(!session.consumeIdentifyRequest());
}

TEST_CASE(identify_flashes_and_lets_the_plugin_open_its_editor) {
    FakePlugin plugin;
    jmremote::IPlug2RemoteSession::Product product;
    product.pluginType = "synth80fx";
    product.pluginName = "Synth-80 FX";
    product.pluginVersion = "1.0.0";
    int opened = 0;
    product.onIdentify = [&opened] { ++opened; };
    jmremote::IPlug2RemoteSession session(plugin, product);

    std::string data, err;
    CHECK(jmremote::IPlug2RemoteSessionTestAccess::command(session, "ui.identify", data, err));
    CHECK_EQ(data, std::string(R"({"identified":true})"));
    CHECK_EQ(opened, 1);
    CHECK(session.consumeIdentifyRequest());
    CHECK(!session.consumeIdentifyRequest()); // once

    data.clear();
    CHECK(!jmremote::IPlug2RemoteSessionTestAccess::command(session, "zeroeq.resetAll", data, err));
    CHECK_EQ(err, std::string("COMMAND_FORBIDDEN"));
    CHECK_EQ(opened, 1);
}

struct TrackPlugin {
    std::string trackName;
    void GetTrackName(WDL_String& s) { s.Set(trackName.c_str()); }
};

TEST_CASE(track_info_reads_the_name_and_formats_colours_like_juce) {
    CHECK_EQ(jmremote::trackColourToHex(0xFF3A7BD5u), std::string("#3a7bd5"));
    CHECK_EQ(jmremote::trackColourToHex(0x00FF0000u), std::string("#ff0000")); // alpha dropped
    CHECK(jmremote::trackColourToHex(0).empty());                               // no colour

    TrackPlugin plugin;
    plugin.trackName = "Lead Synth";
    const auto info = jmremote::readHostTrackInfo(plugin);
    CHECK_EQ(info.name, std::string("Lead Synth"));
    CHECK(info.color.empty()); // not a VST3 build
    TrackPlugin unnamed;
    CHECK(jmremote::readHostTrackInfo(unnamed).name.empty());
}

TEST_CASE(standalone_is_named_like_juce) {
    FakePlugin plugin;
    CHECK_EQ(jmremote::IPlug2RemoteSession::formatNameFor(plugin), std::string("Standalone"));
}

int main() { return testharness::runAll(); }

TEST_CASE(typed_text_reads_labels_numbers_and_units) {
    FakePlugin plugin;
    const iplug::IParam& db = *plugin.GetParam(0);   // -30..0 dB
    const iplug::IParam& kind = *plugin.GetParam(1); // Off / Synth Chorus / Studio Chorus
    const iplug::IParam& unit = *plugin.GetParam(2); // 0..1
    auto read = [](const iplug::IParam& p, const char* text) {
        const auto v = IPlug2RemoteBridge::parseTextDefault(p, text);
        return v ? *v : -1.0;
    };
    CHECK_EQ(read(db, "-6"), 0.8);
    CHECK_EQ(read(db, " -6 dB "), 0.8);
    CHECK_EQ(read(db, "+3"), 1.0);     // clamped
    CHECK_EQ(read(db, "-100dB"), 0.0); // clamped
    CHECK_EQ(read(kind, "studio chorus"), 1.0);
    CHECK_EQ(read(kind, "1"), 0.5); // a number is the enum's value
    CHECK_EQ(read(unit, ".25"), 0.25);
    CHECK_EQ(read(unit, "4k"), 1.0);
    CHECK_EQ(read(unit, "0.5k Hz"), 1.0);
    CHECK_EQ(read(unit, "abc"), -1.0);
    CHECK_EQ(read(unit, "1/8"), -1.0);
    CHECK_EQ(read(unit, "3 4"), -1.0);
    CHECK_EQ(read(unit, ""), -1.0);
    CHECK_EQ(read(unit, "-"), -1.0);
}

TEST_CASE(parse_text_answers_the_value_and_changes_nothing) {
    FakePlugin plugin;
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", options());
    T::prime(bridge);
    std::string data, err;
    CHECK(T::parseText(bridge, R"({"paramId":"MASTER_VOLUME","text":"-6 dB"})", data, err));
    CHECK(data.rfind(R"({"value":0.8)", 0) == 0 || data.rfind(R"({"value":0.79999)", 0) == 0);
    CHECK(plugin.calls.empty());
    CHECK_EQ(plugin.GetParam(0)->value_, -12.0);

    // Labels, keys in any order, escapes.
    CHECK(T::parseText(bridge, "{ \"text\" : \"Studio\\u0020Chorus\", \"paramId\": \"SLOT1_TYPE\" }", data, err));
    CHECK_EQ(data, std::string(R"({"value":1})"));

    CHECK(!T::parseText(bridge, R"({"paramId":"MASTER_VOLUME","text":"loud"})", data, err));
    CHECK_EQ(err, std::string("INVALID_ARGS"));
    const std::string cannotRead = R"({"message":"cannot read \"loud\""})";
    CHECK(data == cannotRead);
    CHECK(!T::parseText(bridge, R"({"paramId":"NOT_EXPOSED","text":"1"})", data, err));
    CHECK(!T::parseText(bridge, R"({"paramId":"MASTER_VOLUME"})", data, err));
    CHECK(!T::parseText(bridge, R"({"paramId":"MASTER_VOLUME","text":5})", data, err));
    CHECK(plugin.calls.empty());
}

TEST_CASE(product_reads_typed_text_its_own_way) {
    FakePlugin plugin;
    IPlug2BridgeOptions opts = options();
    // As a product showing 0..1 as a percentage.
    opts.parseText = [](int paramIdx, const iplug::IParam& p, const std::string& text) -> std::optional<double> {
        if (paramIdx != 2) return IPlug2RemoteBridge::parseTextDefault(p, text);
        double v = 0.0;
        if (!IPlug2RemoteBridge::parseNumber(text, v)) return std::nullopt;
        return v / 100.0;
    };
    IPlug2RemoteBridge bridge(plugin, "synth80fx", "Synth-80 FX", "1.0.0", "VST3", opts);
    T::prime(bridge);
    std::string data, err;
    CHECK(T::parseText(bridge, R"({"paramId":"SLOT1_P0","text":"40 %"})", data, err));
    CHECK_EQ(data, std::string(R"({"value":0.40000000000000002})"));
    CHECK(T::parseText(bridge, R"({"paramId":"MASTER_VOLUME","text":"-15"})", data, err));
    CHECK_EQ(data, std::string(R"({"value":0.5})"));
}
