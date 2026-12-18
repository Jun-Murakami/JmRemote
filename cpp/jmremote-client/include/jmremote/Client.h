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

    void sendParamUpdates(const std::vector<ParamChange>& changes, const std::string& originClientId = "");
    void sendStateUpdateJson(const std::string& patchJson);
    void sendCommandResult(const std::string& cmdId, bool ok, const std::string& dataJson = "{}", const std::string& error = "");
    void sendLevelMeter(const float* values, size_t count);

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

} // namespace jmremote
