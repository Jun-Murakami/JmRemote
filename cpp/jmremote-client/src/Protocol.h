#pragma once

// Internal protocol-v1 codec for the /plugin channel (not part of the public API).
// The shapes follow protocol/schema/messages.schema.json (HubToPluginMessage /
// PluginToHubMessage); protocol/fixtures/ is the test oracle (tests/test_protocol_fixtures.cpp).
//
// Decoding (hub -> plugin) is strict about the fields we know and tolerant about the rest
// (docs/02-protocol.md section 7):
//   - the text must be one valid JSON object (see Json.h: size / depth limits, duplicate keys
//     rejected), with v == 1 and a string "type";
//   - a known "type" with a missing / mistyped / out-of-range field is rejected;
//   - an unknown "type" and unknown fields are ignored;
//   - the optional envelope fields "id" (string, 1..64 code points) and "ts" (integer >= 0)
//     are validated when present.
//
// Encoding (plugin -> hub) never produces schema-invalid output. Caller data is sanitised:
//   - free text (names, displayText, unit, labels, ...) is converted to valid UTF-8 (U+FFFD
//     for ill-formed bytes) and truncated to the schema maxLength (in code points);
//   - identifiers (instanceId, param ids, command id) must be valid UTF-8 of 1..64 code
//     points; a parameter / change with an invalid id is dropped, a message whose own id is
//     invalid is not produced;
//   - normalized values must be finite; they are clamped to [0, 1]. A non-finite change is
//     dropped; a non-finite descriptor value / defaultNorm becomes 0;
//   - minReal / maxReal are emitted only when hasRealRange is set and both are finite;
//     unit / labels only when non-empty; originClientId only when non-empty;
//   - caller-provided raw JSON (initialState, state patch, command result data) is parsed and
//     must be an object nested at most kJsonMaxDepth - 2 levels (it is embedded two levels
//     deep); otherwise initialState / data fall back to {} and a state.update is not sent;
//   - trackColor is accepted as "#rrggbb" in any case and sent in lower case; anything else is
//     treated as "no colour" (the field is omitted);
//   - array maxItems: capabilities 32, levelFields 256, labels 128, params 1024 (extra items
//     are dropped); param.update changes are split into messages of at most 512;
//   - a command.result error code that is not one of the schema's ErrorCode values is sent
//     as "INVALID_PAYLOAD".

#include "Json.h"
#include "jmremote/Types.h"

#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <string_view>
#include <variant>
#include <vector>

namespace jmremote {
namespace detail {

// ---- Hub -> Plugin ---------------------------------------------------------------------------

struct RegisterAckMessage {
    std::string id; // envelope id (optional, empty if absent)
    std::string instanceId;
    uint32_t instanceShortId = 0;
    std::string hubId;
};

struct ParamBeginMessage {
    std::string id;
    std::string instanceId;
    std::string paramId;
};

struct ParamSetMessage {
    std::string id;
    std::string instanceId;
    std::string paramId;
    double value = 0.0;
    std::string originClientId;
};

struct ParamEndMessage {
    std::string id;
    std::string instanceId;
    std::string paramId;
};

struct MeterControlMessage {
    std::string id;
    std::string instanceId;
    bool enabled = false;
    uint32_t hz = 0;
};

struct CommandInvokeMessage {
    std::string id; // required for command.invoke
    std::string instanceId;
    std::string command;
    std::string argsJson; // args re-serialized as compact JSON text (always an object)
};

struct SysPongMessage {
    std::string id;
};

struct SysErrorMessage {
    std::string id;
    std::string code;
    std::string message;
};

using HubToPluginMessage = std::variant<RegisterAckMessage,
                                        ParamBeginMessage,
                                        ParamSetMessage,
                                        ParamEndMessage,
                                        MeterControlMessage,
                                        CommandInvokeMessage,
                                        SysPongMessage,
                                        SysErrorMessage>;

enum class HubDecodeStatus {
    Ok,
    Invalid,     // not JSON, not an object, wrong v, or a known type with a bad payload
    UnknownType, // valid envelope but a type this client does not know: ignore
};

std::optional<HubToPluginMessage> decodeHubMessage(std::string_view text, HubDecodeStatus* status = nullptr);

/// Decodes text and invokes the matching callback (on the calling thread). For
/// plugin.register.ack, onRegistered(instanceShortId) runs first, then
/// callbacks.onConnectionState(true, "Connected to JmRemote Hub"). sys.pong / sys.error and
/// unknown types invoke nothing. Returns true if the text decoded to a known message.
bool dispatchHubMessage(std::string_view text,
                        const ClientCallbacks& callbacks,
                        const std::function<void(uint32_t instanceShortId)>& onRegistered);

// ---- Plugin -> Hub ---------------------------------------------------------------------------

constexpr std::size_t kMaxParamChangesPerMessage = 512;
constexpr std::size_t kMaxBinaryPayloadBytes = 4096;

/// plugin.register. nullopt if instanceId / pluginType / localSecret are invalid or the
/// message would exceed kJsonMaxBytes.
std::optional<std::string> encodePluginRegister(const PluginRegistration& reg, const std::string& localSecret);

/// param.update, split into messages of at most kMaxParamChangesPerMessage changes. Empty if
/// nothing valid is left to send.
std::vector<std::string> encodeParamUpdates(const std::string& instanceId,
                                            const std::vector<ParamChange>& changes,
                                            const std::string& originClientId);

/// state.update. nullopt if patchJson is not a JSON object (nothing should be sent).
std::optional<std::string> encodeStateUpdate(const std::string& instanceId, const std::string& patchJson);

/// track.update. nullopt if instanceId is invalid. trackColor follows normalizeTrackColor.
std::optional<std::string> encodeTrackUpdate(const std::string& instanceId,
                                             const std::string& trackName,
                                             const std::string& trackColor);

/// "#RRGGBB" / "#rrggbb" -> "#rrggbb"; anything else -> nullopt (no colour).
std::optional<std::string> normalizeTrackColor(const std::string& color);

/// command.result. nullopt if cmdId is not a valid message id.
std::optional<std::string> encodeCommandResult(const std::string& cmdId,
                                               bool ok,
                                               const std::string& dataJson,
                                               const std::string& error);

std::string encodeSysPing();

} // namespace detail
} // namespace jmremote
