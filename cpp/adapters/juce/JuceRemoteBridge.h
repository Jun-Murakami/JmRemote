#pragma once

#include "jmremote/Client.h"
#include <juce_audio_processors/juce_audio_processors.h>
#include <algorithm>
#include <atomic>
#include <functional>
#include <iterator>
#include <memory>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace jmremote {

/// Product-specific choices for a JuceRemoteBridge (docs/04 §1 "3 層構造": the product binding
/// layer in the plugin repository decides these; the adapter stays product-agnostic).
struct JuceBridgeOptions {
    /// Parameter IDs shown on the phone, in this order. Empty = every APVTS parameter.
    /// Products should list them explicitly so internal parameters stay private.
    std::vector<std::string> exposedParamIds;
    /// Stable instance id, saved in the plugin state so a phone recognises the same plugin
    /// across reloads. Empty = a random id for this bridge's lifetime (see instanceId()).
    std::string instanceId;
};

/**
 * JUCE AudioProcessorValueTreeState adapter for JmRemote (header-only for easy plugin integration).
 *
 * RT-safety & lifetime rules:
 * - Owned by AudioProcessor (survives PluginEditor close).
 * - APVTS parameterChanged() only sets an atomic dirty flag (lock-free, alloc-free).
 * - A 30Hz Message Thread timer drains dirty flags, formats displayText, and sends param.update.
 * - Destructor stops & joins network thread BEFORE clearing `alive_` so queued callAsync lambdas no-op safely.
 */
class JuceRemoteBridge : private juce::AudioProcessorValueTreeState::Listener,
                         private juce::Timer {
public:
    using CommandHandler = std::function<bool(const std::string& command, const std::string& argsJson, std::string& outDataJson, std::string& outError)>;
    using MeterCallback = std::function<void(bool enabled, uint32_t hz)>;
    using ConnectionCallback = std::function<void(bool connected, const std::string& statusText)>;

    JuceRemoteBridge(juce::AudioProcessorValueTreeState& apvts,
                     std::string pluginType,
                     std::string pluginName,
                     std::string pluginVersion,
                     std::string formatName,
                     JuceBridgeOptions options = {})
        : apvts_(apvts),
          pluginType_(std::move(pluginType)),
          pluginName_(std::move(pluginName)),
          pluginVersion_(std::move(pluginVersion)),
          formatName_(std::move(formatName)),
          alive_(std::make_shared<std::atomic<bool>>(true)) {
        instanceId_ = options.instanceId.empty() ? juce::Uuid().toDashedString().toStdString()
                                                 : std::move(options.instanceId);
        auto& params = apvts_.processor.getParameters();
        auto add = [this](juce::AudioProcessorParameterWithID* withId) {
            const size_t idx = paramList_.size();
            paramList_.push_back(withId);
            paramIdsRaw_.push_back(withId->paramID.toStdString());
            idToIndex_[paramIdsRaw_.back()] = idx;
        };
        if (options.exposedParamIds.empty()) {
            paramList_.reserve(static_cast<size_t>(params.size()));
            for (auto* p : params)
                if (auto* withId = dynamic_cast<juce::AudioProcessorParameterWithID*>(p)) add(withId);
        } else {
            // Only the listed parameters exist for the phone: unknown IDs from the hub are ignored
            // by findParam(), so a phone can never touch an internal parameter.
            for (const auto& id : options.exposedParamIds) {
                auto* withId = dynamic_cast<juce::AudioProcessorParameterWithID*>(
                    apvts_.getParameter(juce::String(id)));
                jassert(withId != nullptr); // listed ID must exist in the APVTS
                if (withId != nullptr && idToIndex_.count(id) == 0) add(withId);
            }
        }
        dirtyFlags_ = std::make_unique<std::atomic<bool>[]>(paramList_.size());
        pendingOrigin_.assign(paramList_.size(), std::string());
        for (size_t i = 0; i < paramList_.size(); ++i) {
            dirtyFlags_[i].store(false, std::memory_order_relaxed);
            apvts_.addParameterListener(paramList_[i]->paramID, this);
        }
    }

    ~JuceRemoteBridge() override {
        stopTimer();
        client_.stop();
        alive_->store(false, std::memory_order_release);
        for (auto* p : paramList_) {
            apvts_.removeParameterListener(p->paramID, this);
        }
    }

    void setCommandHandler(CommandHandler handler) { commandHandler_ = std::move(handler); }
    void setMeterSubscriptionCallback(MeterCallback cb) { meterCb_ = std::move(cb); }
    void setConnectionCallback(ConnectionCallback cb) { connectionCb_ = std::move(cb); }
    void setMeterLayout(MeterLayout layout) { meterLayout_ = std::move(layout); }
    void setNickname(std::string name) { nickname_ = std::move(name); }

    /// Forward AudioProcessor::updateTrackProperties here (message thread). The name and colour
    /// go into every later registration and, while the remote is on, reach the phones at once
    /// (track.update). Hosts that tell nothing leave both empty.
    void setTrackProperties(const juce::AudioProcessor::TrackProperties& props) {
        trackName_ = props.name.has_value() ? props.name->toStdString() : std::string();
        trackColor_ = props.colourARGB.has_value() ? trackColourToHex(*props.colourARGB) : std::string();
        client_.setTrackInfo(trackName_, trackColor_);
    }

    /// TrackProperties::colourARGB -> "#rrggbb" (alpha dropped). 0 is "no colour": some hosts
    /// send it when the track has none.
    static std::string trackColourToHex(juce::uint32 argb) {
        if (argb == 0) return {};
        static const char* digits = "0123456789abcdef";
        std::string out = "#";
        for (int shift = 20; shift >= 0; shift -= 4) out += digits[(argb >> shift) & 0xF];
        return out;
    }

    /// Starts remote connection lazily (never call from AudioProcessor constructor to avoid DAW scan overhead).
    void setEnabled(bool enabled, const std::string& initialStateJson = "{}") {
        if (enabled == enabled_.load()) return;
        enabled_.store(enabled);
        if (!enabled) {
            stopTimer();
            client_.stop();
            meterSubscribed_.store(false);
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
        // "meters" only for a product that sends any (TestTone, for one, has none).
        const bool hasMeters = !meterLayout_.levelFields.empty() || meterLayout_.spectrumBins > 0;
        reg.capabilities = hasMeters
            ? std::vector<std::string>{ "params", "meters", "commands", "identify" }
            : std::vector<std::string>{ "params", "commands", "identify" };
        reg.meterLayout = meterLayout_;
        reg.initialStateJson = initialStateJson;

        for (auto* p : paramList_) {
            ParamDescriptor desc;
            desc.id = p->paramID.toStdString();
            desc.name = p->getName(64).toStdString();
            desc.defaultNorm = static_cast<double>(p->getDefaultValue());
            desc.value = static_cast<double>(p->getValue());
            desc.displayText = p->getCurrentValueAsText().toStdString();
            if (dynamic_cast<juce::AudioParameterBool*>(p) != nullptr) {
                desc.kind = "bool";
            } else if (auto* choice = dynamic_cast<juce::AudioParameterChoice*>(p)) {
                desc.kind = "enum";
                for (const auto& c : choice->choices) desc.labels.push_back(c.toStdString());
            } else {
                desc.kind = "float";
                desc.unit = p->getLabel().substring(0, 16).toStdString(); // e.g. "dB", "Hz", "dBFS"
                if (auto* ranged = dynamic_cast<juce::RangedAudioParameter*>(p)) {
                    const auto& range = ranged->getNormalisableRange();
                    desc.minReal = static_cast<double>(range.start);
                    desc.maxReal = static_cast<double>(range.end);
                    desc.hasRealRange = true;
                }
            }
            reg.params.push_back(std::move(desc));
        }

        auto aliveFlag = alive_;
        ClientCallbacks cbs;
        cbs.onConnectionState = [this, aliveFlag](bool conn, const std::string& status) {
            juce::MessageManager::callAsync([this, aliveFlag, conn, status]() {
                if (!aliveFlag->load(std::memory_order_acquire)) return;
                if (connectionCb_) connectionCb_(conn, status);
            });
        };
        cbs.onParamBegin = [this, aliveFlag](const std::string& paramId) {
            juce::MessageManager::callAsync([this, aliveFlag, paramId]() {
                if (!aliveFlag->load(std::memory_order_acquire)) return;
                if (auto* p = findParam(paramId)) p->beginChangeGesture();
            });
        };
        cbs.onParamSet = [this, aliveFlag](const std::string& paramId, double norm, const std::string& origin) {
            juce::MessageManager::callAsync([this, aliveFlag, paramId, norm, origin]() {
                if (!aliveFlag->load(std::memory_order_acquire)) return;
                auto it = idToIndex_.find(paramId);
                if (it == idToIndex_.end()) return;
                // Remembered for this parameter only, until the next drain (timerCallback): a
                // set that changes nothing (the same value again) leaves no trace behind.
                pendingOrigin_[it->second] = origin;
                paramList_[it->second]->setValueNotifyingHost(static_cast<float>(norm));
            });
        };
        cbs.onParamEnd = [this, aliveFlag](const std::string& paramId) {
            juce::MessageManager::callAsync([this, aliveFlag, paramId]() {
                if (!aliveFlag->load(std::memory_order_acquire)) return;
                if (auto* p = findParam(paramId)) p->endChangeGesture();
            });
        };
        cbs.onMeterControl = [this, aliveFlag](bool on, uint32_t hz) {
            meterSubscribed_.store(on, std::memory_order_release);
            juce::MessageManager::callAsync([this, aliveFlag, on, hz]() {
                if (!aliveFlag->load(std::memory_order_acquire)) return;
                if (meterCb_) meterCb_(on, hz);
            });
        };
        cbs.onCommand = [this, aliveFlag](const std::string& cmdId, const std::string& cmd, const std::string& argsJson) {
            juce::MessageManager::callAsync([this, aliveFlag, cmdId, cmd, argsJson]() {
                if (!aliveFlag->load(std::memory_order_acquire)) return;
                std::string dataJson = "{}";
                std::string err;
                bool ok = false;
                if (commandHandler_) {
                    ok = commandHandler_(cmd, argsJson, dataJson, err);
                } else {
                    err = "COMMAND_FORBIDDEN";
                }
                client_.sendCommandResult(cmdId, ok, dataJson, err);
            });
        };

        client_.start(std::move(reg), std::move(cbs));
        startTimerHz(30);
    }

    bool isEnabled() const { return enabled_.load(); }
    /// The id this plugin instance registers with (persist it to keep it stable across reloads).
    const std::string& instanceId() const { return instanceId_; }
    bool isConnected() const { return client_.isConnected(); }
    bool isMeterSubscribed() const { return meterSubscribed_.load(std::memory_order_acquire); }

    void sendStateUpdateJson(const std::string& patchJson) {
        if (enabled_.load()) client_.sendStateUpdateJson(patchJson);
    }

    void pushLevelMeterSnapshot(const float* values, size_t count) {
        if (enabled_.load() && meterSubscribed_.load(std::memory_order_acquire)) {
            client_.sendLevelMeter(values, count);
        }
    }

    /// FrameType 2 (Spectrum256): Pre 256 + Post 256 bytes from jmremote::spectrumDbToByte.
    void pushSpectrumSnapshot(const uint8_t* bins, size_t count) {
        if (enabled_.load() && meterSubscribed_.load(std::memory_order_acquire)) {
            client_.sendSpectrum(bins, count);
        }
    }

private:
    juce::AudioProcessorParameterWithID* findParam(const std::string& id) {
        auto it = idToIndex_.find(id);
        return it != idToIndex_.end() ? paramList_[it->second] : nullptr;
    }

    // RT-safe: called from audio thread during DAW automation playback (zero-alloc linear scan over tiny param list).
    void parameterChanged(const juce::String& parameterID, float) override {
        const char* raw = parameterID.toRawUTF8();
        for (size_t i = 0; i < paramIdsRaw_.size(); ++i) {
            if (paramIdsRaw_[i] == raw) {
                dirtyFlags_[i].store(true, std::memory_order_release);
                return;
            }
        }
    }

    // Message thread 30Hz drain. Changes go out grouped by the phone whose param.set caused them
    // ("" = the host, the plugin's own editor or automation). The phone skips updates marked as
    // its own, so a change made in the plugin must never carry a phone's ID: each parameter's
    // origin lasts one drain, whether or not the value changed (as the iPlug2 adapter does).
    void timerCallback() override {
        if (!client_.isConnected()) return;
        std::vector<std::pair<std::string, std::vector<ParamChange>>> batches;
        for (size_t i = 0; i < paramList_.size(); ++i) {
            std::string origin;
            origin.swap(pendingOrigin_[i]);
            if (!dirtyFlags_[i].exchange(false, std::memory_order_acq_rel)) continue;
            auto* p = paramList_[i];
            ParamChange ch;
            ch.id = p->paramID.toStdString();
            ch.value = static_cast<double>(p->getValue());
            ch.displayText = p->getCurrentValueAsText().toStdString();
            auto it = std::find_if(batches.begin(), batches.end(),
                                   [&origin](const auto& batch) { return batch.first == origin; });
            if (it == batches.end()) {
                batches.emplace_back(origin, std::vector<ParamChange>{});
                it = std::prev(batches.end());
            }
            it->second.push_back(std::move(ch));
        }
        for (const auto& [origin, batch] : batches) client_.sendParamUpdates(batch, origin);
    }

    juce::AudioProcessorValueTreeState& apvts_;
    std::string instanceId_;
    std::string pluginType_;
    std::string pluginName_;
    std::string pluginVersion_;
    std::string formatName_;
    std::string nickname_;
    std::string trackName_;
    std::string trackColor_;
    MeterLayout meterLayout_;

    std::vector<juce::AudioProcessorParameterWithID*> paramList_;
    std::vector<std::string> paramIdsRaw_;
    std::unordered_map<std::string, size_t> idToIndex_;
    std::unique_ptr<std::atomic<bool>[]> dirtyFlags_;

    std::shared_ptr<std::atomic<bool>> alive_;
    std::atomic<bool> enabled_{ false };
    std::atomic<bool> meterSubscribed_{ false };
    /// Per parameter: the phone whose param.set arrived since the last drain (message thread).
    std::vector<std::string> pendingOrigin_;

    CommandHandler commandHandler_;
    MeterCallback meterCb_;
    ConnectionCallback connectionCb_;
    Client client_;
};

} // namespace jmremote
