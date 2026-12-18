#pragma once

#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace jmremote {

struct ParamDescriptor {
    std::string id;
    std::string name;
    std::string kind; // "float" | "bool" | "enum"
    double minReal = 0.0;
    double maxReal = 1.0;
    bool hasRealRange = false;
    double defaultNorm = 0.0;
    double value = 0.0;
    std::string unit;
    std::vector<std::string> labels;
    std::string displayText;
};

struct MeterLayout {
    std::vector<std::string> levelFields;
    uint32_t spectrumBins = 0;
};

struct PluginRegistration {
    std::string instanceId;
    std::string pluginType;
    std::string pluginName;
    std::string pluginVersion;
    std::string schemaHash;
    std::string format;
    std::string trackName;  // DAW track name, empty if unknown
    std::string trackColor; // DAW track colour "#rrggbb" (any case), empty if none
    std::string nickname;
    std::vector<std::string> capabilities;
    MeterLayout meterLayout;
    std::vector<ParamDescriptor> params;
    std::string initialStateJson = "{}";
};

struct ParamChange {
    std::string id;
    double value = 0.0;
    std::string displayText;
};

struct ClientCallbacks {
    std::function<void(bool connected, const std::string& statusText)> onConnectionState;
    std::function<void(const std::string& paramId)> onParamBegin;
    std::function<void(const std::string& paramId, double normValue, const std::string& originClientId)> onParamSet;
    std::function<void(const std::string& paramId)> onParamEnd;
    std::function<void(bool enabled, uint32_t hz)> onMeterControl;
    std::function<void(const std::string& cmdId, const std::string& command, const std::string& argsJson)> onCommand;
};

struct HubDiscoveryInfo {
    uint16_t loopbackPort = 18765;
    std::string localSecret;
    std::string lanUrl;
};

/// Reads user-private hub.json (never shared /tmp). Returns false if hub is not running.
bool discoverLocalHub(HubDiscoveryInfo& outInfo);

/// Encodes a protocol-v1 binary meter frame (FrameType 1: float32 levels).
std::vector<uint8_t> encodeLevelMeterFrame(uint32_t instanceShortId, uint32_t seq, const float* values, size_t count);

/// Encodes a protocol-v1 binary meter frame (FrameType 2: Spectrum256). `bins` are bytes
/// (0..255 = -100..0 dB, linear), normally 512: Pre 256 then Post 256 (docs/02 §5).
std::vector<uint8_t> encodeSpectrumFrame(uint32_t instanceShortId, uint32_t seq, const uint8_t* bins, size_t count);

/// One spectrum value in dB to its Spectrum256 byte (clamped to -100..0 dB).
uint8_t spectrumDbToByte(float db);

/// Escapes s for use inside a JSON string literal (without the surrounding quotes): '"', '\\' and
/// control characters are escaped, ill-formed UTF-8 is replaced with U+FFFD. Locale-independent.
std::string escapeJsonString(const std::string& s);

} // namespace jmremote
