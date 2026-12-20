#pragma once

#include "IPlug2RemoteBridge.h"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace jmremote {

struct IPlug2RemoteSessionTestAccess; // unit tests only (cpp/adapters/iplug2/tests)

/**
 * Everything an iPlug2 product needs around an IPlug2RemoteBridge, so each plugin only describes
 * itself — the iPlug2 counterpart of JuceRemoteSession (docs/04 §4). The plugin calls onIdle()
 * from its OnIdle(); every timer below runs from there (by elapsed time, not by tick count):
 *
 * - Connects by itself while JmRemote Hub runs: kAutoGraceMs after the session is created (plug-in
 *   scans create and drop instances faster, so they never connect), then every kHubCheckIntervalMs
 *   it reads the user's hub.json. No network thread exists before a hub is found. A hub started
 *   later is picked up the same way.
 * - "Remote off" is the user's choice. The plugin keeps it in its own state together with the
 *   instance id (persistedState() / restorePersistedState()), so a reloaded session is the same
 *   instance for the phone and stays off if it was turned off.
 * - Meters: while a phone subscribes, Product::readMeters fills one frame at the phone's rate
 *   (capped by the OnIdle rate, ~50 Hz); Product::onMeterSubscription brackets that time.
 * - Product state: Product::buildStateJson on connect and after markStateDirty(), at most 10 Hz and
 *   only when its text changed; with Product::pollState it is built every 100 ms instead.
 *   Product::pollStatePatch sends a small partial state on its own.
 * - "ui.identify" is handled here: consumeIdentifyRequest() tells the editor to flash, and
 *   Product::onIdentify lets the plugin ask the host to open a closed editor (VST3 / CLAP, with
 *   requestVst3OpenEditor() / requestClapGuiShow() from IPlug2HostEditorRequest.h). Other commands go to
 *   Product::commandHandler.
 * - Track name / colour: iPlug2 keeps what the host sends but gives no notification; the product
 *   polls them with IPlug2TrackInfo.h (readHostTrackInfo / readClapTrackInfo) from OnIdle and calls
 *   setTrackInfo() when they change.
 *
 * Threads: construct, destroy, onIdle() and the editor calls on the UI thread (the OnIdle thread).
 * persistedState() / restorePersistedState() / setTrackInfo() / markStateDirty() may be called
 * from any thread (SerializeState / UnserializeState run on host threads; a restore is applied at
 * the next onIdle()). Destroy the session first in the plugin's destructor.
 */
class IPlug2RemoteSession {
public:
    struct Product {
        std::string pluginType;    // e.g. "synth80fx" (protocol pluginType)
        std::string pluginName;    // shown on the phone
        std::string pluginVersion;
        /// Parameters the phone may see and set, in this order (internal ones stay private).
        std::vector<IPlug2ExposedParam> exposedParams;
        /// Optional readout text per exposed parameter (IPlug2BridgeOptions::displayText).
        std::function<std::string(int paramIdx, const iplug::IParam& param)> displayText;
        /// Optional reading of typed text (IPlug2BridgeOptions::parseText).
        std::function<std::optional<double>(int paramIdx, const iplug::IParam& param, const std::string& text)>
            parseText;
        MeterLayout meterLayout;
        /// One float per meterLayout.levelFields; UI thread (onIdle), at the phone's meter rate.
        std::function<void(std::vector<float>& levels)> readMeters;
        /// With meterLayout.spectrumBins > 0: after readMeters, fill `bins` (Pre spectrumBins then
        /// Post spectrumBins, bytes from jmremote::spectrumDbToByte) and return true when there
        /// is a new spectrum to send; false sends nothing this time.
        std::function<bool(std::vector<uint8_t>& bins)> readSpectrum;
        /// Product state as a JSON object (protocol: the product's State definition).
        std::function<std::string()> buildStateJson;
        /// Build the state every 100 ms and send it when it changed, instead of waiting for
        /// markStateDirty(). For small states only.
        bool pollState = false;
        /// Every 100 ms while connected, after the full state: a partial state to send now, or an
        /// empty string. The hub merges it into the state by top-level key.
        std::function<std::string()> pollStatePatch;
        /// true when a phone starts receiving meters, false when the last one stops, the remote is
        /// turned off or the session goes away (always balanced). UI thread.
        std::function<void(bool streaming)> onMeterSubscription;
        /// Product commands other than ui.identify. Return false with outError to fail.
        IPlug2RemoteBridge::CommandHandler commandHandler;
        /// UI thread: a phone pressed Identify. The plugin asks the host to open its editor when it
        /// is closed (requestVst3OpenEditor() / requestClapGuiShow() in IPlug2HostEditorRequest.h); the flash follows
        /// through consumeIdentifyRequest() once the editor is up.
        std::function<void()> onIdentify;
    };

    /// What the editor shows on its Remote button.
    struct Info {
        bool enabled = false;   // not turned off by the user (connects while the hub runs)
        bool running = false;   // a hub was found; the connection runs
        bool connected = false; // registered with the hub
        std::string status;
    };

    /// What the plugin saves in its state (empty instanceId and userOff false: nothing to save).
    struct PersistedState {
        std::string instanceId;
        bool userOff = false;
        bool isEmpty() const { return instanceId.empty() && !userOff; }
    };

    static constexpr int64_t kAutoGraceMs = 1500;
    static constexpr int64_t kHubCheckIntervalMs = 2000;
    static constexpr int64_t kStateIntervalMs = 100;
    static constexpr int64_t kIdentifyFreshMs = 5000;

    /// formatName: shown on the phone ("VST3", "CLAP", "AU", "AAX", "Standalone"); empty = from
    /// the plugin's API (formatNameFor).
    IPlug2RemoteSession(iplug::IPlugAPIBase& plugin, Product product, std::string formatName = {})
        : plugin_(plugin),
          product_(std::move(product)),
          formatName_(formatName.empty() ? formatNameFor(plugin) : std::move(formatName)),
          createdMs_(nowMs()) {
        nextHubCheckMs_ = createdMs_ + kAutoGraceMs;
    }

    ~IPlug2RemoteSession() {
        setMeterStreaming(false, 0);
        bridge_.reset(); // stops and joins the network thread
    }

    IPlug2RemoteSession(const IPlug2RemoteSession&) = delete;
    IPlug2RemoteSession& operator=(const IPlug2RemoteSession&) = delete;

    /// From the plugin's OnIdle (UI thread), after its own idle gate.
    void onIdle() {
        if (pendingRestore_.exchange(false, std::memory_order_acq_rel)) applyRestore();
        if (pendingTrackInfo_.exchange(false, std::memory_order_acq_rel)) applyTrackInfo();
        if (bridge_ != nullptr) bridge_->processIdle();
        const int64_t now = nowMs();
        autoStart(now);
        if (now >= nextStateMs_) {
            nextStateMs_ = now + kStateIntervalMs;
            sendStateIfChanged();
            sendStatePatch();
        }
        if (meterStreaming_ && now >= nextMeterMs_) {
            // Keep the phone's rate on average; after a stall restart from now.
            nextMeterMs_ = (now - nextMeterMs_ > meterPeriodMs_) ? now + meterPeriodMs_ : nextMeterMs_ + meterPeriodMs_;
            pushMeters();
        }
    }

    // ---- Editor (UI thread) ---------------------------------------------------------------------

    /// The user's Remote ON / OFF. ON connects at once while the hub runs, else when it starts.
    void setUserEnabled(bool on) {
        {
            std::lock_guard<std::mutex> lock(persistMutex_);
            userOff_ = !on;
        }
        if (!on)
            stop();
        else if (isHubRunning())
            start(); // the user's action: no scan grace needed
        else
            nextHubCheckMs_ = 0;
    }

    Info info() const {
        Info i;
        {
            std::lock_guard<std::mutex> lock(persistMutex_);
            i.enabled = !userOff_;
        }
        i.running = bridge_ != nullptr && bridge_->isEnabled();
        i.connected = i.running && connected_;
        if (!i.enabled)
            i.status = "Off";
        else if (!i.running)
            i.status = "Auto: connects when JmRemote Hub is running";
        else
            i.status = statusText_;
        return i;
    }

    /// True once after a phone pressed Identify (the editor flashes its frame). A request older than
    /// kIdentifyFreshMs no longer counts: a window opened by hand much later should not flash.
    bool consumeIdentifyRequest() {
        const int64_t at = identifyRequestedAtMs_.exchange(0, std::memory_order_acq_rel);
        return at != 0 && nowMs() - at <= kIdentifyFreshMs;
    }

    /// The product state changed: buildStateJson is sent again within ~100 ms (if its text changed).
    void markStateDirty() { stateDirty_.store(true, std::memory_order_release); }

    // ---- Plugin state / host (any thread) -------------------------------------------------------

    /// The instance id and the user's OFF, for the plugin's SerializeState.
    PersistedState persistedState() const {
        std::lock_guard<std::mutex> lock(persistMutex_);
        PersistedState s;
        s.instanceId = instanceId_;
        s.userOff = userOff_;
        return s;
    }

    /// From the plugin's UnserializeState; applied at the next onIdle().
    void restorePersistedState(const PersistedState& state) {
        {
            std::lock_guard<std::mutex> lock(persistMutex_);
            instanceId_ = state.instanceId;
            userOff_ = state.userOff;
        }
        pendingRestore_.store(true, std::memory_order_release);
    }

    /// The DAW's track name and colour ("#rrggbb"), when the product learns them.
    void setTrackInfo(std::string trackName, std::string trackColor) {
        {
            std::lock_guard<std::mutex> lock(persistMutex_);
            trackName_ = std::move(trackName);
            trackColor_ = std::move(trackColor);
        }
        pendingTrackInfo_.store(true, std::memory_order_release);
    }

    /// The running bridge, or null (e.g. to send product events). UI thread.
    IPlug2RemoteBridge* bridge() { return bridge_ != nullptr && bridge_->isEnabled() ? bridge_.get() : nullptr; }

    /// Reads hub.json (file I/O: call it for a user action, not every tick).
    static bool isHubRunning() {
        HubDiscoveryInfo hub;
        return discoverLocalHub(hub);
    }

    /// The plugin's API as the phone shows it ("APP" is shown as "Standalone", like JUCE).
    static std::string formatNameFor(const iplug::IPlugAPIBase& plugin) {
        const char* api = plugin.GetAPIStr();
        const std::string name = api != nullptr ? api : "";
        return name == "APP" ? std::string("Standalone") : name;
    }

private:
    friend struct IPlug2RemoteSessionTestAccess;

    static int64_t nowMs() {
        return std::chrono::duration_cast<std::chrono::milliseconds>(
                   std::chrono::steady_clock::now().time_since_epoch())
            .count();
    }

    void sendStateIfChanged() {
        if (bridge_ == nullptr || !bridge_->isConnected() || !product_.buildStateJson) return;
        const bool dirty = stateDirty_.exchange(false, std::memory_order_acq_rel);
        if (!dirty && !product_.pollState) return;
        auto json = product_.buildStateJson();
        if (json != lastSentState_) {
            bridge_->sendStateUpdateJson(json);
            lastSentState_ = std::move(json);
        }
    }

    void sendStatePatch() {
        if (bridge_ == nullptr || !bridge_->isConnected() || !product_.pollStatePatch) return;
        const auto patch = product_.pollStatePatch();
        if (!patch.empty()) bridge_->sendStateUpdateJson(patch);
    }

    void setMeterStreaming(bool on, uint32_t hz) {
        if (!on || !product_.readMeters) {
            if (meterStreaming_) {
                meterStreaming_ = false;
                if (product_.onMeterSubscription) product_.onMeterSubscription(false);
            }
            return;
        }
        if (!meterStreaming_) {
            meterStreaming_ = true;
            if (product_.onMeterSubscription) product_.onMeterSubscription(true);
        }
        const uint32_t rate = std::min<uint32_t>(60, std::max<uint32_t>(1, hz));
        meterPeriodMs_ = 1000 / static_cast<int64_t>(rate);
        nextMeterMs_ = nowMs();
    }

    void autoStart(int64_t now) {
        if (bridge_ != nullptr && bridge_->isEnabled()) return; // runs (reconnects by itself)
        {
            std::lock_guard<std::mutex> lock(persistMutex_);
            if (userOff_) return;
        }
        if (now - createdMs_ < kAutoGraceMs) return; // plug-in scans
        if (now < nextHubCheckMs_) return;
        nextHubCheckMs_ = now + kHubCheckIntervalMs;
        if (isHubRunning()) start();
    }

    void start() {
        if (bridge_ != nullptr && bridge_->isEnabled()) return;
        if (bridge_ == nullptr) createBridge();
        connected_ = false;
        statusText_ = "Connecting...";
        lastSentState_ = product_.buildStateJson ? product_.buildStateJson() : std::string("{}");
        bridge_->setEnabled(true, lastSentState_);
        std::lock_guard<std::mutex> lock(persistMutex_);
        instanceId_ = bridge_->instanceId();
    }

    void stop() {
        if (bridge_ == nullptr) return;
        setMeterStreaming(false, 0);
        bridge_->setEnabled(false); // may report the end of the meter subscription again (no-op)
        connected_ = false;
    }

    void createBridge() {
        IPlug2BridgeOptions options;
        options.exposedParams = product_.exposedParams;
        options.displayText = product_.displayText;
        options.parseText = product_.parseText;
        {
            std::lock_guard<std::mutex> lock(persistMutex_);
            options.instanceId = instanceId_;
        }
        bridge_ = std::make_unique<IPlug2RemoteBridge>(plugin_, product_.pluginType, product_.pluginName,
                                                       product_.pluginVersion, formatName_, std::move(options));
        bridge_->setMeterLayout(product_.meterLayout);
        bridge_->setConnectionCallback([this](bool connected, const std::string& text) {
            connected_ = connected;
            statusText_ = text;
            if (connected) {
                // After a hub restart, send the current state again (the hub kept nothing).
                lastSentState_.clear();
                markStateDirty();
            }
        });
        bridge_->setCommandHandler([this](const std::string& cmd, const std::string& args, std::string& data,
                                          std::string& err) { return handleCommand(cmd, args, data, err); });
        bridge_->setMeterSubscriptionCallback([this](bool on, uint32_t hz) { setMeterStreaming(on, hz); });
        applyTrackInfo();
    }

    /// Runs on the UI thread (the bridge applies its queue in processIdle()).
    bool handleCommand(const std::string& cmd, const std::string& args, std::string& data, std::string& err) {
        if (cmd == "ui.identify") {
            identifyRequestedAtMs_.store(std::max<int64_t>(1, nowMs()), std::memory_order_release);
            if (product_.onIdentify) product_.onIdentify();
            data = R"({"identified":true})";
            return true;
        }
        if (product_.commandHandler) return product_.commandHandler(cmd, args, data, err);
        err = "COMMAND_FORBIDDEN";
        return false;
    }

    void applyTrackInfo() {
        if (bridge_ == nullptr) return; // passed on when the bridge is created
        std::string name, color;
        {
            std::lock_guard<std::mutex> lock(persistMutex_);
            name = trackName_;
            color = trackColor_;
        }
        bridge_->setTrackInfo(std::move(name), std::move(color));
    }

    void applyRestore() {
        std::string instanceId;
        bool userOff = false;
        {
            std::lock_guard<std::mutex> lock(persistMutex_);
            instanceId = instanceId_;
            userOff = userOff_;
        }
        // A state with another instance id: rebuild the bridge with that id.
        if (bridge_ != nullptr && !instanceId.empty() && bridge_->instanceId() != instanceId) {
            stop();
            bridge_.reset();
        }
        if (userOff) stop();
        // ON: autoStart picks it up once the hub is found.
    }

    void pushMeters() {
        if (bridge_ == nullptr || !product_.readMeters) return;
        meterFrame_.assign(product_.meterLayout.levelFields.size(), 0.0f);
        product_.readMeters(meterFrame_);
        bridge_->pushLevelMeterSnapshot(meterFrame_.data(), meterFrame_.size());
        if (product_.readSpectrum && product_.meterLayout.spectrumBins > 0) {
            spectrumFrame_.assign(static_cast<size_t>(product_.meterLayout.spectrumBins) * 2, 0);
            if (product_.readSpectrum(spectrumFrame_)) {
                bridge_->pushSpectrumSnapshot(spectrumFrame_.data(), spectrumFrame_.size());
            }
        }
    }

    iplug::IPlugAPIBase& plugin_;
    Product product_;
    const std::string formatName_;
    std::unique_ptr<IPlug2RemoteBridge> bridge_;

    mutable std::mutex persistMutex_; // guards the persisted values and the track info
    std::string instanceId_;
    bool userOff_ = false;
    std::string trackName_;
    std::string trackColor_;

    std::atomic<bool> pendingRestore_{ false };
    std::atomic<bool> pendingTrackInfo_{ false };
    std::atomic<bool> stateDirty_{ false };
    std::atomic<int64_t> identifyRequestedAtMs_{ 0 };

    const int64_t createdMs_;
    int64_t nextHubCheckMs_ = 0;
    int64_t nextStateMs_ = 0;
    bool connected_ = false;
    std::string statusText_ = "Off";
    std::string lastSentState_;

    bool meterStreaming_ = false;
    int64_t meterPeriodMs_ = 33;
    int64_t nextMeterMs_ = 0;
    std::vector<float> meterFrame_;
    std::vector<uint8_t> spectrumFrame_;
};

} // namespace jmremote
