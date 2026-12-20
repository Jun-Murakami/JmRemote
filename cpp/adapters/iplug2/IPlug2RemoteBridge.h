#pragma once

#include "IPlugAPIBase.h" // iplug::IPlugAPIBase / IParam (the consuming plugin provides iPlug2)
#include "jmremote/Client.h"

#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <iterator>
#include <mutex>
#include <optional>
#include <random>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace jmremote {

/// One parameter shown on the phone: the protocol id and the iPlug2 parameter index it maps to.
struct IPlug2ExposedParam {
    std::string id;    // protocol param id (1..64 code points), e.g. "MASTER_VOLUME"
    int paramIdx = -1; // index into the plugin's IParams
};

/// Product-specific choices for an IPlug2RemoteBridge (docs/04 §1 "3 層構造": the product binding
/// layer in the plugin repository decides these; the adapter stays product-agnostic).
struct IPlug2BridgeOptions {
    /// Parameters shown on the phone, in this order. iPlug2 parameters have no string ids, so the
    /// product must list them; anything not listed stays private (ids from the hub that are not
    /// listed are ignored). Entries with an index out of range or a repeated id are skipped.
    std::vector<IPlug2ExposedParam> exposedParams;
    /// Stable instance id, saved in the plugin state so a phone recognises the same plugin
    /// across reloads. Empty = a random id for this bridge's lifetime (see instanceId()).
    std::string instanceId;
    /// The text the phone shows for an exposed parameter (its readout), when the product formats
    /// values its own way (e.g. as its editor does). Empty = IParam::GetDisplay(). UI thread.
    std::function<std::string(int paramIdx, const iplug::IParam& param)> displayText;
    /// Reads the text typed into the phone's value box (the param.parseText command) as a
    /// normalized value, for a product whose readouts are not plain IParam values (its own units,
    /// curves or offsets). nullopt = the text cannot be read. Empty = parseTextDefault(). UI thread.
    std::function<std::optional<double>(int paramIdx, const iplug::IParam& param, const std::string& text)>
        parseText;
};

class IPlug2RemoteBridge;
struct IPlug2RemoteBridgeTestAccess; // unit tests only (cpp/adapters/iplug2/tests)

/**
 * iPlug2 adapter for JmRemote (header-only, no JUCE). The iPlug2 counterpart of JuceRemoteBridge.
 *
 * iPlug2 has no MessageManager: the network thread only appends what it receives to a small
 * mutex-protected queue, and the plugin drains it from its OnIdle() (iPlug2's idle timer, about
 * every 20 ms, on the UI thread) by calling processIdle(). Everything that touches the plugin
 * happens there:
 * - param.begin -> BeginInformHostOfParamChangeFromUI(idx)
 * - param.set   -> SendParameterValueFromUI(idx, norm) and SendParameterValueFromDelegate(idx,
 *                  norm, true) (SPVFD: an open WebView editor follows the phone)
 * - param.end   -> EndInformHostOfParamChangeFromUI(idx)
 *   A gesture still open when the hub connection drops or the remote is turned off is ended then,
 *   so the host never stays in "touch".
 * - Host / editor / automation changes reach the phones by polling: processIdle() reads the
 *   exposed IParams' normalized values (~30 Hz while connected) and sends the ones that changed,
 *   with GetDisplay() as displayText. Nothing runs on the audio thread; OnParamChange needs no hook.
 * - After every (re)connection all exposed parameters are sent once (the registration carries the
 *   values from the time the remote was turned on).
 *
 * Threads: construct, destroy and call everything on the UI thread (the thread that runs OnIdle),
 * except isConnected() / isMeterSubscribed() (any thread). Destroy the bridge before the plugin's
 * parameters go away (first thing in the plugin's destructor, after its OnIdle gate is closed).
 */
class IPlug2RemoteBridge {
public:
    using CommandHandler = std::function<bool(const std::string& command, const std::string& argsJson,
                                              std::string& outDataJson, std::string& outError)>;
    using MeterCallback = std::function<void(bool enabled, uint32_t hz)>;
    using ConnectionCallback = std::function<void(bool connected, const std::string& statusText)>;

    /// Parameter changes are sent at most this often (the JUCE bridge's 30 Hz).
    static constexpr int kParamSendIntervalMs = 33;
    /// param.set events kept while OnIdle does not run (anything else is never dropped).
    static constexpr size_t kMaxQueuedParamSets = 4096;

    IPlug2RemoteBridge(iplug::IPlugAPIBase& plugin,
                       std::string pluginType,
                       std::string pluginName,
                       std::string pluginVersion,
                       std::string formatName,
                       IPlug2BridgeOptions options = {})
        : plugin_(plugin),
          pluginType_(std::move(pluginType)),
          pluginName_(std::move(pluginName)),
          pluginVersion_(std::move(pluginVersion)),
          formatName_(std::move(formatName)) {
        instanceId_ = options.instanceId.empty() ? newInstanceId() : std::move(options.instanceId);
        displayTextFn_ = std::move(options.displayText);
        parseTextFn_ = std::move(options.parseText);
        const int numParams = plugin_.NParams();
        for (auto& exposed : options.exposedParams) {
            if (exposed.id.empty() || exposed.paramIdx < 0 || exposed.paramIdx >= numParams) continue;
            if (idToEntry_.count(exposed.id) != 0) continue;
            idToEntry_[exposed.id] = entries_.size();
            Entry entry;
            entry.id = std::move(exposed.id);
            entry.paramIdx = exposed.paramIdx;
            entries_.push_back(std::move(entry));
        }
    }

    ~IPlug2RemoteBridge() {
        // Joins the network thread: no callback runs after this, so the queue can go away.
        client_.stop();
    }

    IPlug2RemoteBridge(const IPlug2RemoteBridge&) = delete;
    IPlug2RemoteBridge& operator=(const IPlug2RemoteBridge&) = delete;

    void setCommandHandler(CommandHandler handler) { commandHandler_ = std::move(handler); }
    void setMeterSubscriptionCallback(MeterCallback cb) { meterCb_ = std::move(cb); }
    void setConnectionCallback(ConnectionCallback cb) { connectionCb_ = std::move(cb); }
    void setMeterLayout(MeterLayout layout) { meterLayout_ = std::move(layout); }
    void setNickname(std::string name) { nickname_ = std::move(name); }

    /// The DAW's track name and colour ("#rrggbb"), if the product learns them (iPlug2 has no
    /// common API for it). Used by every later registration and sent at once while running.
    void setTrackInfo(std::string trackName, std::string trackColor) {
        trackName_ = std::move(trackName);
        trackColor_ = std::move(trackColor);
        client_.setTrackInfo(trackName_, trackColor_);
    }

    /// Starts / stops the connection. Off also ends open gestures and drops what was queued.
    /// Start lazily (not from the plugin constructor: DAW scans create and drop instances).
    void setEnabled(bool enabled, const std::string& initialStateJson = "{}") {
        if (enabled == enabled_) return;
        enabled_ = enabled;
        if (!enabled) {
            client_.stop();
            {
                std::lock_guard<std::mutex> lock(queueMutex_);
                queue_.clear();
                queuedParamSets_ = 0;
            }
            endOpenGestures();
            connected_ = false;
            meterSubscribed_.store(false, std::memory_order_release);
            if (meterCb_) meterCb_(false, 0);
            return;
        }

        PluginRegistration reg;
        reg.instanceId = instanceId_;
        reg.pluginType = pluginType_;
        reg.pluginName = pluginName_;
        reg.pluginVersion = pluginVersion_;
        reg.schemaHash = pluginType_ + "-" + pluginVersion_;
        reg.format = formatName_;
        reg.trackName = trackName_;
        reg.trackColor = trackColor_;
        reg.nickname = nickname_;
        const bool hasMeters = !meterLayout_.levelFields.empty() || meterLayout_.spectrumBins > 0;
        reg.capabilities = hasMeters ? std::vector<std::string>{ "params", "meters", "commands", "identify" }
                                     : std::vector<std::string>{ "params", "commands", "identify" };
        reg.meterLayout = meterLayout_;
        reg.initialStateJson = initialStateJson;
        reg.params.reserve(entries_.size());
        for (size_t i = 0; i < entries_.size(); ++i) {
            reg.params.push_back(describe(i));
            entries_[i].lastSentNorm = reg.params.back().value;
            entries_[i].hasSent = true;
            entries_[i].pendingOrigin.clear();
        }
        lastParamSendMs_ = 0;
        client_.start(std::move(reg), makeCallbacks());
    }

    bool isEnabled() const { return enabled_; }
    /// The id this plugin instance registers with (persist it to keep it stable across reloads).
    const std::string& instanceId() const { return instanceId_; }
    bool isConnected() const { return client_.isConnected(); }
    bool isMeterSubscribed() const { return meterSubscribed_.load(std::memory_order_acquire); }

    void sendStateUpdateJson(const std::string& patchJson) {
        if (enabled_) client_.sendStateUpdateJson(patchJson);
    }

    void pushLevelMeterSnapshot(const float* values, size_t count) {
        if (enabled_ && isMeterSubscribed()) client_.sendLevelMeter(values, count);
    }

    /// FrameType 2 (Spectrum256): Pre 256 + Post 256 bytes from jmremote::spectrumDbToByte.
    void pushSpectrumSnapshot(const uint8_t* bins, size_t count) {
        if (enabled_ && isMeterSubscribed()) client_.sendSpectrum(bins, count);
    }

    /**
     * Call from the plugin's OnIdle (UI thread), after the plugin's own idle gate. Applies what the
     * network thread received, in arrival order (connection changes, gestures, values, meter
     * subscriptions, commands), then sends the exposed parameters that changed.
     */
    void processIdle() {
        if (!enabled_) return;
        applyQueuedEvents();
        if (!isConnected()) return;
        const auto now = nowMs();
        if (!resyncAll_ && lastParamSendMs_ != 0 && now - lastParamSendMs_ < kParamSendIntervalMs) return;
        lastParamSendMs_ = now;
        for (auto& batch : collectParamChanges()) client_.sendParamUpdates(batch.second, batch.first);
    }

    /// What the phone sees for the i-th exposed parameter (its value and text are the current ones).
    ParamDescriptor describe(size_t i) const {
        ParamDescriptor desc;
        const Entry& entry = entries_[i];
        const iplug::IParam* p = plugin_.GetParam(entry.paramIdx);
        desc.id = entry.id;
        desc.name = p->GetName();
        desc.defaultNorm = p->GetDefault(true);
        desc.value = p->GetNormalized();
        desc.displayText = textFor(entry.paramIdx, *p);
        switch (p->Type()) {
            case iplug::IParam::kTypeBool:
                desc.kind = "bool";
                break;
            case iplug::IParam::kTypeEnum: {
                desc.kind = "enum";
                // One label per value step (min..max), from the enum's display texts.
                const int first = static_cast<int>(p->GetMin());
                const int count = static_cast<int>(p->GetMax()) - first + 1;
                for (int v = first; v < first + count; ++v) {
                    const char* text = p->GetDisplayText(static_cast<double>(v));
                    desc.labels.push_back(text != nullptr && text[0] != '\0' ? std::string(text) : std::to_string(v));
                }
                break;
            }
            default:
                desc.kind = "float";
                desc.unit = p->GetLabel(); // e.g. "dB" (the protocol codec truncates to 16)
                desc.minReal = p->GetMin();
                desc.maxReal = p->GetMax();
                desc.hasRealRange = true;
                break;
        }
        return desc;
    }

    size_t numExposedParams() const { return entries_.size(); }

    /// A random RFC 4122 version 4 UUID ("xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx").
    static std::string newInstanceId() {
        std::random_device rd;
        std::mt19937_64 gen((static_cast<uint64_t>(rd()) << 32) ^ rd());
        uint8_t b[16];
        for (int i = 0; i < 16; i += 8) {
            const uint64_t r = gen();
            for (int k = 0; k < 8; ++k) b[i + k] = static_cast<uint8_t>(r >> (8 * k));
        }
        b[6] = static_cast<uint8_t>((b[6] & 0x0F) | 0x40);
        b[8] = static_cast<uint8_t>((b[8] & 0x3F) | 0x80);
        char out[37];
        std::snprintf(out, sizeof(out),
                      "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
                      b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13],
                      b[14], b[15]);
        return out;
    }

    /// The command a phone's value box sends ({"paramId", "text"} -> {"value"}); the bridge answers
    /// it itself. It only reads the text: the phone then sets the value like a drag.
    static constexpr const char* kParseTextCommand = "param.parseText";

    /// The default reading of typed text: an enum / bool label (any case), else a number in the
    /// IParam's own units with an optional "k" (x1000) and unit after it ("-6", "-6 dB", "4k",
    /// "4.0k Hz"), clamped to the range and normalized by IParam::ToNormalized (its shape).
    /// nullopt when it is neither. Products whose readouts differ call this as a fallback.
    static std::optional<double> parseTextDefault(const iplug::IParam& p, const std::string& text) {
        const std::string t = trimmed(text);
        if (t.empty()) return std::nullopt;
        const auto type = p.Type();
        const bool stepped = type == iplug::IParam::kTypeBool || type == iplug::IParam::kTypeInt ||
                             type == iplug::IParam::kTypeEnum;
        const double lo = std::min(p.GetMin(), p.GetMax());
        const double hi = std::max(p.GetMin(), p.GetMax());
        if (type == iplug::IParam::kTypeBool || type == iplug::IParam::kTypeEnum) {
            constexpr int kMaxLabels = 4096;
            int n = 0;
            for (double v = std::round(lo); v <= hi && n < kMaxLabels; v += 1.0, ++n) {
                const char* label = p.GetDisplayText(v);
                if (label != nullptr && *label != '\0' && equalsIgnoreCase(trimmed(label), t)) {
                    return clamp01(p.ToNormalized(v));
                }
            }
        }
        double v = 0.0;
        if (!parseNumber(t, v)) return std::nullopt;
        if (stepped) v = std::round(v);
        v = std::min(hi, std::max(lo, v));
        const double norm = p.ToNormalized(v);
        if (!std::isfinite(norm)) return std::nullopt;
        return clamp01(norm);
    }

    /// A number with an optional "k" / "K" (x1000) and an optional unit after it ("Hz", "dB",
    /// "%", ...). Anything else after the number ("1/8", "3 4") is not a number.
    static bool parseNumber(const std::string& text, double& out) {
        const std::string t = trimmed(text);
        size_t i = 0;
        if (i < t.size() && (t[i] == '+' || t[i] == '-')) ++i;
        const size_t digitsStart = i;
        bool digits = false;
        while (i < t.size() && std::isdigit(static_cast<unsigned char>(t[i]))) { ++i; digits = true; }
        if (i < t.size() && t[i] == '.') {
            ++i;
            while (i < t.size() && std::isdigit(static_cast<unsigned char>(t[i]))) { ++i; digits = true; }
        }
        if (!digits || i == digitsStart) return false;
        const std::string number = t.substr(0, i);
        char* end = nullptr;
        double v = std::strtod(number.c_str(), &end);
        if (end == nullptr || *end != '\0' || !std::isfinite(v)) return false;
        while (i < t.size() && t[i] == ' ') ++i;
        if (i < t.size() && (t[i] == 'k' || t[i] == 'K')) {
            v *= 1000.0;
            ++i;
        }
        // The rest may only be a unit: letters, '%' and spaces (no digits, no '/').
        for (; i < t.size(); ++i) {
            const unsigned char c = static_cast<unsigned char>(t[i]);
            if (!(std::isalpha(c) || c == '%' || c == ' ' || c >= 0x80)) return false;
        }
        out = v;
        return true;
    }

    static std::string displayText(const iplug::IParam& p) {
        WDL_String text;
        p.GetDisplay(text);
        return text.Get() != nullptr ? std::string(text.Get()) : std::string();
    }

private:
    friend struct IPlug2RemoteBridgeTestAccess;

    static double clamp01(double v) { return v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v); }

    static std::string trimmed(const std::string& s) {
        size_t a = 0, b = s.size();
        while (a < b && std::isspace(static_cast<unsigned char>(s[a]))) ++a;
        while (b > a && std::isspace(static_cast<unsigned char>(s[b - 1]))) --b;
        return s.substr(a, b - a);
    }

    static bool equalsIgnoreCase(const std::string& a, const std::string& b) {
        if (a.size() != b.size()) return false;
        for (size_t i = 0; i < a.size(); ++i) {
            if (std::tolower(static_cast<unsigned char>(a[i])) != std::tolower(static_cast<unsigned char>(b[i])))
                return false;
        }
        return true;
    }

    static void appendUtf8(std::string& out, uint32_t cp) {
        if (cp < 0x80) {
            out += static_cast<char>(cp);
        } else if (cp < 0x800) {
            out += static_cast<char>(0xC0 | (cp >> 6));
            out += static_cast<char>(0x80 | (cp & 0x3F));
        } else if (cp < 0x10000) {
            out += static_cast<char>(0xE0 | (cp >> 12));
            out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
            out += static_cast<char>(0x80 | (cp & 0x3F));
        } else {
            out += static_cast<char>(0xF0 | (cp >> 18));
            out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
            out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
            out += static_cast<char>(0x80 | (cp & 0x3F));
        }
    }

    /// A JSON string starting at json[i] (the opening quote); i ends after the closing quote.
    static bool readJsonString(const std::string& json, size_t& i, std::string& out) {
        if (i >= json.size() || json[i] != '"') return false;
        ++i;
        out.clear();
        auto hex4 = [&json](size_t at, uint32_t& v) {
            if (at + 4 > json.size()) return false;
            v = 0;
            for (size_t k = at; k < at + 4; ++k) {
                const char c = json[k];
                v <<= 4;
                if (c >= '0' && c <= '9') v |= static_cast<uint32_t>(c - '0');
                else if (c >= 'a' && c <= 'f') v |= static_cast<uint32_t>(c - 'a' + 10);
                else if (c >= 'A' && c <= 'F') v |= static_cast<uint32_t>(c - 'A' + 10);
                else return false;
            }
            return true;
        };
        while (i < json.size()) {
            const char c = json[i++];
            if (c == '"') return true;
            if (c != '\\') {
                out += c;
                continue;
            }
            if (i >= json.size()) return false;
            const char e = json[i++];
            switch (e) {
                case '"': out += '"'; break;
                case '\\': out += '\\'; break;
                case '/': out += '/'; break;
                case 'b': out += '\b'; break;
                case 'f': out += '\f'; break;
                case 'n': out += '\n'; break;
                case 'r': out += '\r'; break;
                case 't': out += '\t'; break;
                case 'u': {
                    uint32_t cp = 0;
                    if (!hex4(i, cp)) return false;
                    i += 4;
                    if (cp >= 0xD800 && cp <= 0xDBFF) {
                        uint32_t lowSurrogate = 0;
                        if (i + 6 > json.size() || json[i] != '\\' || json[i + 1] != 'u' || !hex4(i + 2, lowSurrogate) ||
                            lowSurrogate < 0xDC00 || lowSurrogate > 0xDFFF)
                            return false;
                        i += 6;
                        cp = 0x10000 + ((cp - 0xD800) << 10) + (lowSurrogate - 0xDC00);
                    }
                    appendUtf8(out, cp);
                    break;
                }
                default: return false;
            }
        }
        return false;
    }

    /// The string value of a top-level key in a flat JSON object (the hub has already checked
    /// the arguments against the schema; anything else makes this return false).
    static bool readJsonStringField(const std::string& json, const char* key, std::string& out) {
        size_t i = 0;
        auto ws = [&json, &i] { while (i < json.size() && std::isspace(static_cast<unsigned char>(json[i]))) ++i; };
        ws();
        if (i >= json.size() || json[i] != '{') return false;
        ++i;
        while (true) {
            ws();
            if (i < json.size() && json[i] == '}') return false;
            std::string k;
            if (!readJsonString(json, i, k)) return false;
            ws();
            if (i >= json.size() || json[i] != ':') return false;
            ++i;
            ws();
            if (i < json.size() && json[i] == '"') {
                std::string v;
                if (!readJsonString(json, i, v)) return false;
                if (k == key) {
                    out = std::move(v);
                    return true;
                }
            } else {
                // A number / true / false / null: skip it (objects and arrays are not expected).
                while (i < json.size() && json[i] != ',' && json[i] != '}') {
                    if (json[i] == '{' || json[i] == '[' || json[i] == '"') return false;
                    ++i;
                }
            }
            ws();
            if (i < json.size() && json[i] == ',') { ++i; continue; }
            return false;
        }
    }

    static std::string jsonQuoted(const std::string& s) {
        std::string out = "\"";
        for (const char ch : s) {
            const unsigned char c = static_cast<unsigned char>(ch);
            if (c == '"') out += "\\\"";
            else if (c == '\\') out += "\\\\";
            else if (c < 0x20) {
                char buf[8];
                std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                out += buf;
            } else out += ch;
        }
        return out + "\"";
    }

    static std::string messageJson(const std::string& message) { return "{\"message\":" + jsonQuoted(message) + "}"; }

    /// param.parseText: the typed text, read by the product (or parseTextDefault), as a normalized
    /// value. Nothing changes here: the phone sets it (param.begin / set / end), so its control
    /// decides what moves (e.g. Synth-80's Whole mode moves both tones).
    bool parseParamText(const std::string& argsJson, std::string& dataJson, std::string& err) {
        std::string paramId, text;
        if (!readJsonStringField(argsJson, "paramId", paramId) || !readJsonStringField(argsJson, "text", text)) {
            err = "INVALID_ARGS";
            dataJson = messageJson("paramId and text must be strings");
            return false;
        }
        const Entry* entry = findEntry(paramId);
        if (entry == nullptr) {
            err = "INVALID_ARGS";
            dataJson = messageJson("unknown parameter " + paramId);
            return false;
        }
        const int idx = entry->paramIdx;
        const iplug::IParam* p = plugin_.GetParam(idx);
        const std::optional<double> norm = parseTextFn_ ? parseTextFn_(idx, *p, text) : parseTextDefault(*p, text);
        if (!norm || !std::isfinite(*norm)) {
            err = "INVALID_ARGS";
            dataJson = messageJson("cannot read \"" + text + "\"");
            return false;
        }
        char value[40];
        std::snprintf(value, sizeof(value), "%.17g", clamp01(*norm));
        dataJson = std::string("{\"value\":") + value + "}";
        return true;
    }

    /// The product's text when it formats values itself, else IParam::GetDisplay().
    std::string textFor(int paramIdx, const iplug::IParam& p) const {
        return displayTextFn_ ? displayTextFn_(paramIdx, p) : displayText(p);
    }

    struct Entry {
        std::string id;
        int paramIdx = -1;
        double lastSentNorm = 0.0;
        bool hasSent = false;
        bool inGesture = false;
        std::string pendingOrigin; // the phone whose param.set this value came from
    };

    struct Event {
        enum class Kind { Connection, ParamBegin, ParamSet, ParamEnd, MeterControl, Command };
        Kind kind = Kind::Connection;
        std::string a; // param id | status text | command id
        std::string b; // origin client id | command name
        std::string c; // command args JSON
        double value = 0.0;
        bool flag = false;
        uint32_t hz = 0;
    };

    static int64_t nowMs() {
        return std::chrono::duration_cast<std::chrono::milliseconds>(
                   std::chrono::steady_clock::now().time_since_epoch())
            .count();
    }

    // ---- network thread -------------------------------------------------------------------------

    void push(Event&& e) {
        std::lock_guard<std::mutex> lock(queueMutex_);
        if (e.kind == Event::Kind::ParamSet) {
            if (queuedParamSets_ >= kMaxQueuedParamSets) return; // OnIdle stalled: keep gestures balanced
            ++queuedParamSets_;
        }
        queue_.push_back(std::move(e));
    }

    ClientCallbacks makeCallbacks() {
        ClientCallbacks cbs;
        cbs.onConnectionState = [this](bool connected, const std::string& status) {
            Event e;
            e.kind = Event::Kind::Connection;
            e.flag = connected;
            e.a = status;
            push(std::move(e));
        };
        cbs.onParamBegin = [this](const std::string& paramId) {
            Event e;
            e.kind = Event::Kind::ParamBegin;
            e.a = paramId;
            push(std::move(e));
        };
        cbs.onParamSet = [this](const std::string& paramId, double norm, const std::string& origin) {
            Event e;
            e.kind = Event::Kind::ParamSet;
            e.a = paramId;
            e.b = origin;
            e.value = norm;
            push(std::move(e));
        };
        cbs.onParamEnd = [this](const std::string& paramId) {
            Event e;
            e.kind = Event::Kind::ParamEnd;
            e.a = paramId;
            push(std::move(e));
        };
        cbs.onMeterControl = [this](bool on, uint32_t hz) {
            meterSubscribed_.store(on, std::memory_order_release);
            Event e;
            e.kind = Event::Kind::MeterControl;
            e.flag = on;
            e.hz = hz;
            push(std::move(e));
        };
        cbs.onCommand = [this](const std::string& cmdId, const std::string& cmd, const std::string& argsJson) {
            Event e;
            e.kind = Event::Kind::Command;
            e.a = cmdId;
            e.b = cmd;
            e.c = argsJson;
            push(std::move(e));
        };
        return cbs;
    }

    // ---- UI thread ------------------------------------------------------------------------------

    Entry* findEntry(const std::string& id) {
        const auto it = idToEntry_.find(id);
        return it != idToEntry_.end() ? &entries_[it->second] : nullptr;
    }

    void applyQueuedEvents() {
        {
            std::lock_guard<std::mutex> lock(queueMutex_);
            if (queue_.empty()) return;
            pending_.swap(queue_);
            queuedParamSets_ = 0;
        }
        for (const auto& e : pending_) {
            if (!enabled_) break; // a callback below turned the remote off: the rest is stale
            applyEvent(e);
        }
        pending_.clear();
    }

    void applyEvent(const Event& e) {
        switch (e.kind) {
            case Event::Kind::Connection:
                connected_ = e.flag;
                if (e.flag) {
                    resyncAll_ = true; // the hub kept nothing / has the registration's old values
                } else {
                    endOpenGestures();
                }
                if (connectionCb_) connectionCb_(e.flag, e.a);
                break;
            case Event::Kind::ParamBegin:
                if (Entry* entry = findEntry(e.a)) {
                    if (!entry->inGesture) {
                        entry->inGesture = true;
                        plugin_.BeginInformHostOfParamChangeFromUI(entry->paramIdx);
                    }
                }
                break;
            case Event::Kind::ParamSet:
                if (Entry* entry = findEntry(e.a)) {
                    const double norm = std::min(1.0, std::max(0.0, e.value));
                    entry->pendingOrigin = e.b;
                    // Host + DSP (SetParameterValue -> InformHostOfParamChange, OnParamChange,
                    // OnParamChangeUI); SPVFUI does not reach the WebView, SPVFD does.
                    plugin_.SendParameterValueFromUI(entry->paramIdx, norm);
                    plugin_.SendParameterValueFromDelegate(entry->paramIdx, norm, true);
                }
                break;
            case Event::Kind::ParamEnd:
                if (Entry* entry = findEntry(e.a)) {
                    if (entry->inGesture) {
                        entry->inGesture = false;
                        plugin_.EndInformHostOfParamChangeFromUI(entry->paramIdx);
                    }
                }
                break;
            case Event::Kind::MeterControl:
                if (meterCb_) meterCb_(e.flag, e.hz);
                break;
            case Event::Kind::Command: {
                std::string dataJson = "{}";
                std::string err;
                bool ok = false;
                if (e.b == kParseTextCommand) {
                    ok = parseParamText(e.c, dataJson, err);
                } else if (commandHandler_) {
                    ok = commandHandler_(e.b, e.c, dataJson, err);
                } else {
                    err = "COMMAND_FORBIDDEN";
                }
                client_.sendCommandResult(e.a, ok, dataJson, err);
                break;
            }
        }
    }

    void endOpenGestures() {
        for (auto& entry : entries_) {
            if (!entry.inGesture) continue;
            entry.inGesture = false;
            plugin_.EndInformHostOfParamChangeFromUI(entry.paramIdx);
        }
    }

    /// Exposed parameters whose value changed since they were last sent (all of them after a
    /// reconnection), grouped by the phone that set them ("" = host / editor / automation).
    std::vector<std::pair<std::string, std::vector<ParamChange>>> collectParamChanges() {
        std::vector<std::pair<std::string, std::vector<ParamChange>>> batches;
        const bool all = resyncAll_;
        resyncAll_ = false;
        for (auto& entry : entries_) {
            const iplug::IParam* p = plugin_.GetParam(entry.paramIdx);
            const double norm = p->GetNormalized();
            std::string origin;
            origin.swap(entry.pendingOrigin);
            if (!all && entry.hasSent && norm == entry.lastSentNorm) continue;
            entry.lastSentNorm = norm;
            entry.hasSent = true;
            ParamChange change;
            change.id = entry.id;
            change.value = norm;
            change.displayText = textFor(entry.paramIdx, *p);
            auto it = std::find_if(batches.begin(), batches.end(),
                                   [&origin](const auto& batch) { return batch.first == origin; });
            if (it == batches.end()) {
                batches.emplace_back(origin, std::vector<ParamChange>{});
                it = std::prev(batches.end());
            }
            it->second.push_back(std::move(change));
        }
        return batches;
    }

    iplug::IPlugAPIBase& plugin_;
    std::string instanceId_;
    std::string pluginType_;
    std::string pluginName_;
    std::string pluginVersion_;
    std::string formatName_;
    std::string nickname_;
    std::string trackName_;
    std::string trackColor_;
    MeterLayout meterLayout_;

    std::vector<Entry> entries_;
    std::unordered_map<std::string, size_t> idToEntry_;

    bool enabled_ = false;
    bool connected_ = false; // last connection event applied on the UI thread
    bool resyncAll_ = false;
    int64_t lastParamSendMs_ = 0;
    std::atomic<bool> meterSubscribed_{ false };

    std::mutex queueMutex_;
    std::vector<Event> queue_;   // network thread -> UI thread
    size_t queuedParamSets_ = 0; // guarded by queueMutex_
    std::vector<Event> pending_; // UI thread: the batch being applied

    CommandHandler commandHandler_;
    std::function<std::string(int, const iplug::IParam&)> displayTextFn_;
    std::function<std::optional<double>(int, const iplug::IParam&, const std::string&)> parseTextFn_;
    MeterCallback meterCb_;
    ConnectionCallback connectionCb_;
    Client client_; // last: stopped (thread joined) before the members above go away
};

} // namespace jmremote
