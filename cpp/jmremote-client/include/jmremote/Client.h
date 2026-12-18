#pragma once

#include "Types.h"
#include <memory>
#include <string>
#include <vector>

namespace jmremote {

/**
 * Zero-dependency loopback WebSocket client for JmRemote Hub (ws://127.0.0.1:<port>/plugin).
 * PIMPL-hidden to prevent OS socket or JSON header leakage into plugin translation units.
 *
 * Threading contract:
 * - Never call any method from the audio thread.
 * - Callbacks are invoked on the internal network thread; adapters must marshal to UI/Message thread.
 */
class Client {
public:
    Client();
    ~Client();

    Client(const Client&) = delete;
    Client& operator=(const Client&) = delete;

    void start(PluginRegistration registration, ClientCallbacks callbacks);
    void stop();

    bool isConnected() const;
    uint32_t instanceShortId() const;

    // Outgoing messages always conform to protocol/schema (see src/Protocol.h for the exact rules):
    // text is truncated to the schema limits, non-finite values are never sent, and raw JSON
    // arguments must be JSON objects.

    /// Non-finite values are dropped, others clamped to [0, 1]; more than 512 changes are split
    /// into several messages. originClientId is omitted when empty.
    void sendParamUpdates(const std::vector<ParamChange>& changes, const std::string& originClientId = "");
    /// Not sent unless patchJson is a JSON object.
    void sendStateUpdateJson(const std::string& patchJson);
    /// dataJson that is not a JSON object is sent as {}; an error that is not a protocol ErrorCode
    /// is sent as "INVALID_PAYLOAD".
    void sendCommandResult(const std::string& cmdId, bool ok, const std::string& dataJson = "{}", const std::string& error = "");
    /// Not sent if count * 4 exceeds the 4096-byte binary payload limit.
    void sendLevelMeter(const float* values, size_t count);
    /// FrameType 2 (Spectrum256): bytes from spectrumDbToByte, normally Pre 256 + Post 256.
    void sendSpectrum(const uint8_t* bins, size_t count);

    /// The DAW's track name and colour ("#rrggbb", any case; anything else means no colour).
    /// Thread-safe. Used by every later (re)registration and, while running, sent as
    /// track.update so phones see a rename at once. start() replaces it with the
    /// registration's trackName / trackColor.
    void setTrackInfo(const std::string& trackName, const std::string& trackColor);

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

} // namespace jmremote
