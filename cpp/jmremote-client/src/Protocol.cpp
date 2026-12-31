#include "Protocol.h"

#include <algorithm>
#include <cmath>
#include <iterator>

namespace jmremote {
namespace detail {

namespace {

// Schema length limits (code points) — keep in sync with protocol/schema/messages.schema.json.
constexpr std::size_t kIdMaxLength = 64;           // MessageId, InstanceId, ParamId, ClientId, HubId
constexpr std::size_t kPluginTypeMaxLength = 32;
constexpr std::size_t kPluginNameMaxLength = 64;
constexpr std::size_t kPluginVersionMaxLength = 32;
constexpr std::size_t kSchemaHashMaxLength = 64;
constexpr std::size_t kFormatMaxLength = 16;
constexpr std::size_t kTrackNameMaxLength = 128;
constexpr std::size_t kNicknameMaxLength = 64;
constexpr std::size_t kCapabilityMaxLength = 32;
constexpr std::size_t kCapabilitiesMaxItems = 32;
constexpr std::size_t kLevelFieldMaxLength = 32;
constexpr std::size_t kLevelFieldsMaxItems = 256;
constexpr uint32_t kSpectrumBinsMax = 256;
constexpr std::size_t kParamsMaxItems = 1024;
constexpr std::size_t kParamNameMaxLength = 128;
constexpr std::size_t kUnitMaxLength = 16;
constexpr std::size_t kLabelMaxLength = 64;
constexpr std::size_t kLabelsMaxItems = 128;
constexpr std::size_t kDisplayTextMaxLength = 64;
constexpr std::size_t kSysErrorMessageMaxLength = 256;
constexpr uint32_t kMeterHzMin = 1;
constexpr uint32_t kMeterHzMax = 30;

// Raw JSON from the caller is embedded at depth 3 (envelope -> payload -> object).
constexpr int kEmbeddedObjectMaxDepth = kJsonMaxDepth - 2;

constexpr const char* kErrorCodes[] = {
    "AUTH_REQUIRED",      "AUTH_INVALID",  "AUTH_REJECTED",   "SESSION_CONFLICT",
    "INSTANCE_NOT_FOUND", "COMMAND_FORBIDDEN", "RATE_LIMITED", "INVALID_PAYLOAD",
};

// ---- decoding helpers ----

bool isIntegral(double d) { return std::isfinite(d) && std::floor(d) == d; }

/// Required (or optional, if present) string field with a code-point length range.
bool readString(const JsonValue& obj, std::string_view key, std::size_t minLen, std::size_t maxLen,
                std::string& out) {
    const JsonValue* v = obj.find(key);
    if (v == nullptr || !v->isString()) return false;
    const std::size_t len = utf8Length(v->asString());
    if (len < minLen || len > maxLen) return false;
    out = v->asString();
    return true;
}

bool readId(const JsonValue& obj, std::string_view key, std::string& out) {
    return readString(obj, key, 1, kIdMaxLength, out);
}

bool readInteger(const JsonValue& obj, std::string_view key, double minValue, double maxValue, double& out) {
    const JsonValue* v = obj.find(key);
    if (v == nullptr || !v->isNumber()) return false;
    const double d = v->asNumber();
    if (!isIntegral(d) || d < minValue || d > maxValue) return false;
    out = d;
    return true;
}

bool readNormalized(const JsonValue& obj, std::string_view key, double& out) {
    const JsonValue* v = obj.find(key);
    if (v == nullptr || !v->isNumber()) return false;
    const double d = v->asNumber();
    if (!std::isfinite(d) || d < 0.0 || d > 1.0) return false;
    out = d;
    return true;
}

bool readBool(const JsonValue& obj, std::string_view key, bool& out) {
    const JsonValue* v = obj.find(key);
    if (v == nullptr || !v->isBool()) return false;
    out = v->asBool();
    return true;
}

std::optional<HubToPluginMessage> decodeKnown(const std::string& type, const std::string& id,
                                              const JsonValue& payload) {
    if (type == "plugin.register.ack") {
        RegisterAckMessage m;
        m.id = id;
        double shortId = 0;
        if (!readId(payload, "instanceId", m.instanceId) ||
            !readInteger(payload, "instanceShortId", 1.0, 4294967295.0, shortId) ||
            !readId(payload, "hubId", m.hubId)) {
            return std::nullopt;
        }
        m.instanceShortId = static_cast<uint32_t>(shortId);
        return m;
    }
    if (type == "param.begin" || type == "param.end") {
        std::string instanceId;
        std::string paramId;
        if (!readId(payload, "instanceId", instanceId) || !readId(payload, "paramId", paramId)) {
            return std::nullopt;
        }
        if (type == "param.begin") return ParamBeginMessage{ id, std::move(instanceId), std::move(paramId) };
        return ParamEndMessage{ id, std::move(instanceId), std::move(paramId) };
    }
    if (type == "param.set") {
        ParamSetMessage m;
        m.id = id;
        if (!readId(payload, "instanceId", m.instanceId) || !readId(payload, "paramId", m.paramId) ||
            !readNormalized(payload, "value", m.value) || !readId(payload, "originClientId", m.originClientId)) {
            return std::nullopt;
        }
        return m;
    }
    if (type == "meter.control") {
        MeterControlMessage m;
        m.id = id;
        double hz = 0;
        if (!readId(payload, "instanceId", m.instanceId) || !readBool(payload, "enabled", m.enabled) ||
            !readInteger(payload, "hz", kMeterHzMin, kMeterHzMax, hz)) {
            return std::nullopt;
        }
        m.hz = static_cast<uint32_t>(hz);
        return m;
    }
    if (type == "command.invoke") {
        CommandInvokeMessage m;
        m.id = id;
        if (m.id.empty()) return std::nullopt; // id is required for command.invoke
        // The command whitelist and per-command args live in the schema and are enforced by the
        // hub; the client passes any command through so new commands need no client update.
        if (!readId(payload, "instanceId", m.instanceId) ||
            !readString(payload, "command", 1, static_cast<std::size_t>(-1), m.command)) {
            return std::nullopt;
        }
        const JsonValue* args = payload.find("args");
        if (args == nullptr || !args->isObject()) return std::nullopt;
        auto argsText = toJsonText(*args);
        if (!argsText) return std::nullopt;
        m.argsJson = std::move(*argsText);
        return m;
    }
    if (type == "sys.pong") {
        return SysPongMessage{ id };
    }
    if (type == "sys.error") {
        SysErrorMessage m;
        m.id = id;
        // The code is not checked against the ErrorCode enum so a newer hub's codes still
        // reach the client (receivers are tolerant, docs/02-protocol.md section 7).
        if (!readString(payload, "code", 1, kIdMaxLength, m.code) ||
            !readString(payload, "message", 0, kSysErrorMessageMaxLength, m.message)) {
            return std::nullopt;
        }
        return m;
    }
    return std::nullopt;
}

bool isKnownHubType(const std::string& type) {
    return type == "plugin.register.ack" || type == "param.begin" || type == "param.set" ||
           type == "param.end" || type == "meter.control" || type == "command.invoke" ||
           type == "sys.pong" || type == "sys.error";
}

// ---- encoding helpers ----

/// Valid identifier: well-formed UTF-8 (unchanged by sanitizing), 1..maxLen code points.
bool isValidId(const std::string& s, std::size_t maxLen = kIdMaxLength) {
    if (s.empty()) return false;
    if (sanitizeUtf8(s) != s) return false;
    return utf8Length(s) <= maxLen;
}

bool isValidPluginType(const std::string& s) {
    // ^[a-z0-9][a-z0-9-]*$, 1..32
    if (s.empty() || s.size() > kPluginTypeMaxLength) return false;
    for (std::size_t i = 0; i < s.size(); ++i) {
        const char c = s[i];
        const bool alnum = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9');
        if (!alnum && !(i > 0 && c == '-')) return false;
    }
    return true;
}

bool isValidToken256(const std::string& s) {
    // ^[0-9a-f]{64}$
    if (s.size() != 64) return false;
    return std::all_of(s.begin(), s.end(), [](char c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'); });
}

JsonValue boundedText(const std::string& s, std::size_t maxLen) {
    return JsonValue::makeString(truncateUtf8(sanitizeUtf8(s), maxLen));
}

std::optional<double> normalized(double d) {
    if (!std::isfinite(d)) return std::nullopt;
    return std::clamp(d, 0.0, 1.0);
}

/// Parses caller JSON that must be an object; nullopt otherwise. Empty text is not an object.
std::optional<JsonValue> parseEmbeddedObject(const std::string& json) {
    if (json.empty()) return std::nullopt;
    JsonParseLimits limits;
    limits.maxDepth = kEmbeddedObjectMaxDepth;
    auto doc = parseJson(json, limits);
    if (!doc || !doc->isObject()) return std::nullopt;
    return doc;
}

JsonValue envelope(const char* type) {
    JsonValue msg = JsonValue::makeObject();
    msg.set("v", JsonValue::makeNumber(1));
    msg.set("type", JsonValue::makeString(type));
    return msg;
}

std::optional<std::string> finish(const JsonValue& msg) {
    auto out = toJsonText(msg);
    if (!out || out->size() > kJsonMaxBytes) return std::nullopt;
    return out;
}

JsonValue stringArray(const std::vector<std::string>& items, std::size_t maxItems, std::size_t maxLen) {
    JsonValue arr = JsonValue::makeArray();
    const std::size_t n = std::min(items.size(), maxItems);
    for (std::size_t i = 0; i < n; ++i) arr.push(boundedText(items[i], maxLen));
    return arr;
}

std::optional<JsonValue> encodeParamDescriptor(const ParamDescriptor& p) {
    if (!isValidId(p.id)) return std::nullopt;
    if (p.kind != "float" && p.kind != "bool" && p.kind != "enum") return std::nullopt;

    JsonValue d = JsonValue::makeObject();
    d.set("id", JsonValue::makeString(p.id));
    d.set("name", boundedText(p.name, kParamNameMaxLength));
    d.set("kind", JsonValue::makeString(p.kind));
    if (p.hasRealRange && std::isfinite(p.minReal) && std::isfinite(p.maxReal)) {
        d.set("minReal", JsonValue::makeNumber(p.minReal));
        d.set("maxReal", JsonValue::makeNumber(p.maxReal));
    }
    d.set("defaultNorm", JsonValue::makeNumber(normalized(p.defaultNorm).value_or(0.0)));
    d.set("value", JsonValue::makeNumber(normalized(p.value).value_or(0.0)));
    if (!p.unit.empty()) d.set("unit", boundedText(p.unit, kUnitMaxLength));
    if (!p.labels.empty()) d.set("labels", stringArray(p.labels, kLabelsMaxItems, kLabelMaxLength));
    d.set("displayText", boundedText(p.displayText, kDisplayTextMaxLength));
    return d;
}

} // namespace

std::optional<HubToPluginMessage> decodeHubMessage(std::string_view text, HubDecodeStatus* status) {
    auto setStatus = [status](HubDecodeStatus s) {
        if (status != nullptr) *status = s;
    };
    setStatus(HubDecodeStatus::Invalid);

    const auto doc = parseJson(text);
    if (!doc || !doc->isObject()) return std::nullopt;

    const JsonValue* v = doc->find("v");
    if (v == nullptr || !v->isNumber() || v->asNumber() != 1.0) return std::nullopt;

    const JsonValue* type = doc->find("type");
    if (type == nullptr || !type->isString()) return std::nullopt;

    std::string id;
    if (doc->find("id") != nullptr && !readId(*doc, "id", id)) return std::nullopt;

    if (doc->find("ts") != nullptr) {
        double ts = 0;
        if (!readInteger(*doc, "ts", 0.0, 9007199254740991.0, ts)) return std::nullopt;
    }

    if (!isKnownHubType(type->asString())) {
        setStatus(HubDecodeStatus::UnknownType);
        return std::nullopt;
    }

    const JsonValue* payload = doc->find("payload");
    if (payload == nullptr || !payload->isObject()) return std::nullopt;

    auto msg = decodeKnown(type->asString(), id, *payload);
    if (msg) setStatus(HubDecodeStatus::Ok);
    return msg;
}

bool dispatchHubMessage(std::string_view text,
                        const ClientCallbacks& callbacks,
                        const std::function<void(uint32_t)>& onRegistered) {
    const auto msg = decodeHubMessage(text);
    if (!msg) return false;

    struct Visitor {
        const ClientCallbacks& cb;
        const std::function<void(uint32_t)>& onRegistered;

        void operator()(const RegisterAckMessage& m) const {
            if (onRegistered) onRegistered(m.instanceShortId);
            if (cb.onConnectionState) cb.onConnectionState(true, "Connected to JmRemote Hub");
        }
        void operator()(const ParamBeginMessage& m) const {
            if (cb.onParamBegin) cb.onParamBegin(m.paramId);
        }
        void operator()(const ParamSetMessage& m) const {
            if (cb.onParamSet) cb.onParamSet(m.paramId, m.value, m.originClientId);
        }
        void operator()(const ParamEndMessage& m) const {
            if (cb.onParamEnd) cb.onParamEnd(m.paramId);
        }
        void operator()(const MeterControlMessage& m) const {
            if (cb.onMeterControl) cb.onMeterControl(m.enabled, m.hz);
        }
        void operator()(const CommandInvokeMessage& m) const {
            if (cb.onCommand) cb.onCommand(m.id, m.command, m.argsJson);
        }
        void operator()(const SysPongMessage&) const {}
        void operator()(const SysErrorMessage&) const {}
    };
    std::visit(Visitor{ callbacks, onRegistered }, *msg);
    return true;
}

std::optional<std::string> encodePluginRegister(const PluginRegistration& reg, const std::string& localSecret) {
    if (!isValidId(reg.instanceId) || !isValidPluginType(reg.pluginType) || !isValidToken256(localSecret)) {
        return std::nullopt;
    }

    JsonValue payload = JsonValue::makeObject();
    payload.set("minV", JsonValue::makeNumber(1));
    payload.set("maxV", JsonValue::makeNumber(1));
    payload.set("localSecret", JsonValue::makeString(localSecret));
    payload.set("instanceId", JsonValue::makeString(reg.instanceId));
    payload.set("pluginType", JsonValue::makeString(reg.pluginType));
    payload.set("pluginName", boundedText(reg.pluginName, kPluginNameMaxLength));
    payload.set("pluginVersion", boundedText(reg.pluginVersion, kPluginVersionMaxLength));
    payload.set("schemaHash", boundedText(reg.schemaHash, kSchemaHashMaxLength));
    payload.set("format", boundedText(reg.format, kFormatMaxLength));
    payload.set("trackName", boundedText(reg.trackName, kTrackNameMaxLength));
    if (auto color = normalizeTrackColor(reg.trackColor)) payload.set("trackColor", JsonValue::makeString(*color));
    payload.set("nickname", boundedText(reg.nickname, kNicknameMaxLength));
    payload.set("capabilities", stringArray(reg.capabilities, kCapabilitiesMaxItems, kCapabilityMaxLength));

    JsonValue layout = JsonValue::makeObject();
    JsonValue levelFields = JsonValue::makeArray();
    const std::size_t fieldCount = std::min(reg.meterLayout.levelFields.size(), kLevelFieldsMaxItems);
    for (std::size_t i = 0; i < fieldCount; ++i) {
        const std::string& name = reg.meterLayout.levelFields[i];
        // levelFields items need minLength 1; keep the position (it indexes the float array).
        levelFields.push(name.empty() ? JsonValue::makeString("#" + std::to_string(i))
                                      : boundedText(name, kLevelFieldMaxLength));
    }
    layout.set("levelFields", std::move(levelFields));
    layout.set("spectrumBins", JsonValue::makeNumber(std::min(reg.meterLayout.spectrumBins, kSpectrumBinsMax)));
    payload.set("meterLayout", std::move(layout));

    JsonValue params = JsonValue::makeArray();
    for (const auto& p : reg.params) {
        if (params.items().size() >= kParamsMaxItems) break;
        if (auto d = encodeParamDescriptor(p)) params.push(std::move(*d));
    }
    payload.set("params", std::move(params));

    auto initialState = parseEmbeddedObject(reg.initialStateJson);
    payload.set("initialState", initialState ? std::move(*initialState) : JsonValue::makeObject());

    JsonValue msg = envelope("plugin.register");
    msg.set("payload", std::move(payload));
    return finish(msg);
}

std::vector<std::string> encodeParamUpdates(const std::string& instanceId,
                                            const std::vector<ParamChange>& changes,
                                            const std::string& originClientId) {
    std::vector<std::string> out;
    if (!isValidId(instanceId)) return out;
    const bool withOrigin = isValidId(originClientId);

    JsonValue batch = JsonValue::makeArray();
    auto flush = [&]() {
        if (batch.items().empty()) return;
        JsonValue payload = JsonValue::makeObject();
        payload.set("instanceId", JsonValue::makeString(instanceId));
        if (withOrigin) payload.set("originClientId", JsonValue::makeString(originClientId));
        payload.set("changes", std::move(batch));
        batch = JsonValue::makeArray();
        JsonValue msg = envelope("param.update");
        msg.set("payload", std::move(payload));
        if (auto encoded = finish(msg)) out.push_back(std::move(*encoded));
    };

    for (const auto& c : changes) {
        const auto value = normalized(c.value);
        if (!value || !isValidId(c.id)) continue;
        JsonValue item = JsonValue::makeObject();
        item.set("id", JsonValue::makeString(c.id));
        item.set("value", JsonValue::makeNumber(*value));
        item.set("displayText", boundedText(c.displayText, kDisplayTextMaxLength));
        batch.push(std::move(item));
        if (batch.items().size() >= kMaxParamChangesPerMessage) flush();
    }
    flush();
    return out;
}

std::optional<std::string> encodeStateUpdate(const std::string& instanceId, const std::string& patchJson) {
    if (!isValidId(instanceId)) return std::nullopt;
    auto patch = parseEmbeddedObject(patchJson);
    if (!patch) return std::nullopt;

    JsonValue payload = JsonValue::makeObject();
    payload.set("instanceId", JsonValue::makeString(instanceId));
    payload.set("patch", std::move(*patch));
    JsonValue msg = envelope("state.update");
    msg.set("payload", std::move(payload));
    return finish(msg);
}

std::optional<std::string> normalizeTrackColor(const std::string& color) {
    if (color.size() != 7 || color[0] != '#') return std::nullopt;
    std::string out = "#";
    for (std::size_t i = 1; i < 7; ++i) {
        const char c = color[i];
        if (c >= '0' && c <= '9') out += c;
        else if (c >= 'a' && c <= 'f') out += c;
        else if (c >= 'A' && c <= 'F') out += static_cast<char>(c - 'A' + 'a'); // locale-independent
        else return std::nullopt;
    }
    return out;
}

std::optional<std::string> encodeTrackUpdate(const std::string& instanceId,
                                             const std::string& trackName,
                                             const std::string& trackColor) {
    if (!isValidId(instanceId)) return std::nullopt;
    JsonValue payload = JsonValue::makeObject();
    payload.set("instanceId", JsonValue::makeString(instanceId));
    payload.set("trackName", boundedText(trackName, kTrackNameMaxLength));
    if (auto color = normalizeTrackColor(trackColor)) payload.set("trackColor", JsonValue::makeString(*color));
    JsonValue msg = envelope("track.update");
    msg.set("payload", std::move(payload));
    return finish(msg);
}

std::optional<std::string> encodeCommandResult(const std::string& cmdId,
                                               bool ok,
                                               const std::string& dataJson,
                                               const std::string& error) {
    if (!isValidId(cmdId)) return std::nullopt;

    JsonValue payload = JsonValue::makeObject();
    payload.set("ok", JsonValue::makeBool(ok));
    auto data = parseEmbeddedObject(dataJson);
    payload.set("data", data ? std::move(*data) : JsonValue::makeObject());
    if (!error.empty()) {
        const bool known = std::any_of(std::begin(kErrorCodes), std::end(kErrorCodes),
                                       [&](const char* code) { return error == code; });
        payload.set("error", JsonValue::makeString(known ? error : "INVALID_PAYLOAD"));
    }

    JsonValue msg = envelope("command.result");
    msg.set("id", JsonValue::makeString(cmdId));
    msg.set("payload", std::move(payload));
    return finish(msg);
}

std::string encodeSysPing() {
    return "{\"v\":1,\"type\":\"sys.ping\",\"payload\":{}}";
}

} // namespace detail
} // namespace jmremote
