#pragma once

#include "JuceHostEditorRequest.h"
#include "JuceRemoteBridge.h"

#include <juce_audio_processors/juce_audio_processors.h>
#include <atomic>
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace jmremote {

/**
 * Everything a JUCE product needs around a JuceRemoteBridge, so each plugin only describes itself
 * (docs/04 §3 "JuceRemoteSession"):
 *
 * - Connects by itself while JmRemote Hub runs: kAutoGraceMs after the session is created (plug-in
 *   scans create and drop instances faster, so they never connect), then every ~2 s it reads the
 *   user's hub.json. No network thread exists before a hub is found. A hub started later is picked
 *   up the same way.
 * - "Remote off" is the user's choice: kept in the plugin state (child "Remote": userOff,
 *   instanceId) together with the instance id, so a reloaded session is the same instance for
 *   the phone and stays off if it was turned off.
 * - DAW track name and colour (AudioProcessor::updateTrackProperties) go into every registration.
 * - Meters: while a phone subscribes, Product::readMeters fills one frame at the phone's rate
 *   (Product::onMeterSubscription brackets that time, e.g. to keep a shared meter snapshot running).
 * - Product state: Product::buildStateJson on connect and after markStateDirty(), at most 10 Hz and
 *   only when its text changed. With Product::pollState it is built every tick instead (for a small
 *   state derived from values the processor already publishes, such as a channel count).
 *   Product::pollStatePatch sends a small partial state on its own (e.g. a playback position).
 * - "ui.identify" is handled here: with the editor closed, the DAW is asked to open it (VST3 /
 *   CLAP, see JuceHostEditorRequest; the processor returns vst3ClientExtensions() from
 *   getVST3ClientExtensions()), and consumeIdentifyRequest() tells the editor to flash its frame.
 *   Other commands go to Product::commandHandler.
 *
 * Threads: construct, destroy and call the setters on the message thread, except saveTo /
 * restoreFrom (any thread: getStateInformation / setStateInformation) and setTrackProperties
 * (any thread; applied on the message thread). Destroy the session first in the processor's
 * destructor (it stops the network thread before anything it reads goes away).
 */
class JuceRemoteSession : private juce::Timer {
public:
    struct Product {
        std::string pluginType;    // e.g. "tinyvu" (protocol pluginType)
        std::string pluginName;    // shown on the phone
        std::string pluginVersion;
        /// Parameters the phone may see and set (list them; internal ones stay private).
        std::vector<std::string> exposedParamIds;
        MeterLayout meterLayout;
        /// One float per meterLayout.levelFields; message thread, at the phone's meter rate.
        std::function<void(std::vector<float>& levels)> readMeters;
        /// With meterLayout.spectrumBins > 0: after readMeters, fill `bins` (Pre spectrumBins then
        /// Post spectrumBins, bytes from jmremote::spectrumDbToByte) and return true when there
        /// is a new spectrum to send; false sends nothing this tick.
        std::function<bool(std::vector<uint8_t>& bins)> readSpectrum;
        /// Product state as a JSON object (protocol: the product's State definition).
        std::function<std::string()> buildStateJson;
        /// Build the state every tick (10 Hz) and send it when it changed, instead of waiting for
        /// markStateDirty(). For small states only.
        bool pollState = false;
        /// Every tick (10 Hz) while connected, after the full state: a partial state to send now,
        /// or an empty string. The hub merges it into the state by top-level key.
        std::function<std::string()> pollStatePatch;
        /// true when a phone starts receiving meters, false when the last one stops, the remote is
        /// turned off or the session goes away (always balanced). Message thread.
        std::function<void(bool streaming)> onMeterSubscription;
        /// Product commands other than ui.identify. Return false with outError to fail.
        JuceRemoteBridge::CommandHandler commandHandler;
    };

    /// What the editor shows on its Remote button.
    struct Info {
        bool enabled = false;   // not turned off by the user (connects while the hub runs)
        bool running = false;   // a hub was found; the connection runs
        bool connected = false; // registered with the hub
        std::string status;
    };

    static constexpr juce::uint32 kAutoGraceMs = 1500;
    static constexpr int kTimerHz = 10;
    static constexpr int kHubCheckTicks = 20; // ~2 s at kTimerHz
    static constexpr juce::uint32 kIdentifyFreshMs = 5000;

    JuceRemoteSession(juce::AudioProcessor& processor, juce::AudioProcessorValueTreeState& apvts, Product product)
        : processor_(processor), apvts_(apvts), product_(std::move(product)),
          createdMs_(juce::Time::getMillisecondCounter()) {
        startTimerHz(kTimerHz);
    }

    ~JuceRemoteSession() override {
        stopTimer();
        setMeterStreaming(false, 0);
        bridge_.reset(); // stops and joins the network thread
    }

    JuceRemoteSession(const JuceRemoteSession&) = delete;
    JuceRemoteSession& operator=(const JuceRemoteSession&) = delete;

    // ---- Editor (message thread) ------------------------------------------------------------

    /// The user's Remote ON / OFF. ON connects at once while the hub runs, else when it starts.
    void setUserEnabled(bool on) {
        jassert(juce::MessageManager::existsAndIsCurrentThread());
        {
            const juce::SpinLock::ScopedLockType lock(persistLock_);
            userOff_ = !on;
        }
        if (!on)
            stop();
        else if (isHubRunning())
            start(); // the user's action: no scan grace needed
        else
            hubCheckCountdown_ = 0;
    }

    Info info() const {
        Info i;
        {
            const juce::SpinLock::ScopedLockType lock(persistLock_);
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
    /// kIdentifyFreshMs no longer counts: when the DAW does not open the editor for it, a window
    /// opened by hand much later should not flash.
    bool consumeIdentifyRequest() {
        const auto at = identifyRequestedAtMs_.exchange(0, std::memory_order_acq_rel);
        return at != 0 && juce::Time::getMillisecondCounter() - at <= kIdentifyFreshMs;
    }

    /// For AudioProcessor::getVST3ClientExtensions() (lets Identify open the editor in VST3 hosts).
    juce::VST3ClientExtensions* vst3ClientExtensions() { return hostEditor_.vst3ClientExtensions(); }

    /// The product state changed: buildStateJson is sent again within ~100 ms (if its text changed).
    void markStateDirty() { stateDirty_.store(true, std::memory_order_release); }

    // ---- Processor (any thread) ---------------------------------------------------------------

    /// Forward AudioProcessor::updateTrackProperties here.
    void setTrackProperties(const juce::AudioProcessor::TrackProperties& props) {
        {
            const juce::SpinLock::ScopedLockType lock(persistLock_);
            trackProperties_ = props;
        }
        if (juce::MessageManager::existsAndIsCurrentThread())
            applyTrackProperties();
        else
            pendingTrackProperties_.store(true, std::memory_order_release);
    }

    /// Adds the "Remote" child (instance id, user off) to the plugin state.
    void saveTo(juce::ValueTree& parent) const {
        const juce::SpinLock::ScopedLockType lock(persistLock_);
        if (instanceId_.isEmpty() && !userOff_) return;
        juce::ValueTree tree("Remote");
        if (instanceId_.isNotEmpty()) tree.setProperty("instanceId", instanceId_, nullptr);
        tree.setProperty("userOff", userOff_, nullptr);
        parent.addChild(tree, -1, nullptr);
    }

    /// Reads the "Remote" child; applied on the message thread shortly after.
    void restoreFrom(const juce::ValueTree& parent) {
        const auto tree = parent.getChildWithName("Remote");
        if (!tree.isValid()) return;
        {
            const juce::SpinLock::ScopedLockType lock(persistLock_);
            instanceId_ = tree.getProperty("instanceId").toString();
            userOff_ = static_cast<bool>(tree.getProperty("userOff", false));
        }
        pendingRestore_.store(true, std::memory_order_release);
    }

    /// The running bridge, or null (e.g. to send product events).
    JuceRemoteBridge* bridge() { return bridge_ != nullptr && bridge_->isEnabled() ? bridge_.get() : nullptr; }

    static bool isHubRunning() {
        HubDiscoveryInfo hub;
        return discoverLocalHub(hub);
    }

private:
    void timerCallback() override {
        if (pendingRestore_.exchange(false, std::memory_order_acq_rel)) applyRestore();
        if (pendingTrackProperties_.exchange(false, std::memory_order_acq_rel)) applyTrackProperties();
        autoStart();
        sendStateIfChanged();
        sendStatePatch();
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
            meterTimer_.stopTimer();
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
        meterTimer_.startTimerHz(static_cast<int>(juce::jlimit<uint32_t>(1, 60, hz)));
    }

    void autoStart() {
        if (bridge_ != nullptr && bridge_->isEnabled()) return; // runs (reconnects by itself)
        {
            const juce::SpinLock::ScopedLockType lock(persistLock_);
            if (userOff_) return;
        }
        if (juce::Time::getMillisecondCounter() - createdMs_ < kAutoGraceMs) return; // plug-in scans
        if (hubCheckCountdown_-- > 0) return;
        hubCheckCountdown_ = kHubCheckTicks;
        if (isHubRunning()) start();
    }

    void start() {
        jassert(juce::MessageManager::existsAndIsCurrentThread());
        if (bridge_ != nullptr && bridge_->isEnabled()) return;
        if (bridge_ == nullptr) createBridge();
        connected_ = false;
        statusText_ = "Connecting...";
        lastSentState_ = product_.buildStateJson ? product_.buildStateJson() : std::string("{}");
        bridge_->setEnabled(true, lastSentState_);
        const juce::SpinLock::ScopedLockType lock(persistLock_);
        instanceId_ = juce::String(bridge_->instanceId());
    }

    void stop() {
        if (bridge_ == nullptr) return;
        setMeterStreaming(false, 0);
        bridge_->setEnabled(false); // may report the end of the meter subscription again (no-op)
        connected_ = false;
    }

    void createBridge() {
        juce::String instanceId;
        {
            const juce::SpinLock::ScopedLockType lock(persistLock_);
            instanceId = instanceId_;
        }
        JuceBridgeOptions options;
        options.exposedParamIds = product_.exposedParamIds;
        options.instanceId = instanceId.toStdString();
        // JUCE has no wrapper type for CLAP and calls it "Undefined".
        const juce::String format = hostEditor_.isClap()
                                        ? "CLAP"
                                        : juce::AudioProcessor::getWrapperTypeDescription(processor_.wrapperType);
        bridge_ = std::make_unique<JuceRemoteBridge>(apvts_, product_.pluginType, product_.pluginName,
                                                     product_.pluginVersion, format.toStdString(), std::move(options));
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
                                          std::string& err) {
            if (cmd == "ui.identify") {
                identifyRequestedAtMs_.store(juce::jmax<juce::uint32>(1, juce::Time::getMillisecondCounter()),
                                             std::memory_order_release);
                // Closed editor: ask the DAW to open it (VST3 / CLAP; the host may ignore it).
                const bool editorRequested = processor_.getActiveEditor() == nullptr && hostEditor_.request();
                data = editorRequested ? R"({"identified":true,"editorRequested":true})" : R"({"identified":true})";
                return true;
            }
            if (product_.commandHandler) return product_.commandHandler(cmd, args, data, err);
            err = "COMMAND_FORBIDDEN";
            return false;
        });
        bridge_->setMeterSubscriptionCallback([this](bool on, uint32_t hz) { setMeterStreaming(on, hz); });
        applyTrackProperties();
    }

    void applyTrackProperties() {
        if (bridge_ == nullptr) return; // passed on when the bridge is created
        juce::AudioProcessor::TrackProperties props;
        {
            const juce::SpinLock::ScopedLockType lock(persistLock_);
            props = trackProperties_;
        }
        bridge_->setTrackProperties(props);
    }

    void applyRestore() {
        juce::String instanceId;
        bool userOff = false;
        {
            const juce::SpinLock::ScopedLockType lock(persistLock_);
            instanceId = instanceId_;
            userOff = userOff_;
        }
        // A state with another instance id: rebuild the bridge with that id.
        if (bridge_ != nullptr && instanceId.isNotEmpty() && juce::String(bridge_->instanceId()) != instanceId) {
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

    juce::AudioProcessor& processor_;
    juce::AudioProcessorValueTreeState& apvts_;
    Product product_;
    std::unique_ptr<JuceRemoteBridge> bridge_;

    mutable juce::SpinLock persistLock_; // guards the persisted values and the track properties
    juce::String instanceId_;
    bool userOff_ = false;
    juce::AudioProcessor::TrackProperties trackProperties_;

    std::atomic<bool> pendingRestore_{ false };
    std::atomic<bool> pendingTrackProperties_{ false };
    std::atomic<bool> stateDirty_{ false };
    std::atomic<juce::uint32> identifyRequestedAtMs_{ 0 };
    JuceHostEditorRequest hostEditor_; // created with the session, i.e. inside the processor's constructor

    const juce::uint32 createdMs_;
    int hubCheckCountdown_ = 0;
    bool connected_ = false;
    std::string statusText_ = "Off";
    std::string lastSentState_;

    std::vector<float> meterFrame_;

    std::vector<uint8_t> spectrumFrame_;
    bool meterStreaming_ = false;
    juce::TimedCallback meterTimer_{ [this] { pushMeters(); } };
};

} // namespace jmremote
