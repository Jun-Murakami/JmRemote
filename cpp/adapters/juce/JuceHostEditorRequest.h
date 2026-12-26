#pragma once

// Asking the DAW to open this plugin's editor window, for the phone's Identify (docs/04 §3).
//
//  - VST3: IComponentHandler2::requestOpenEditor. JUCE hands the host's component handler to an
//    AudioProcessor's VST3ClientExtensions (setIComponentHandler); the processor returns this
//    object from getVST3ClientExtensions().
//  - CLAP: clap_host_gui::request_show. clap-juce-extensions keeps the clap_host pointer only while
//    the AudioProcessor is being constructed (clapHostStatic, private), so it is read once, in the
//    constructor of this object, which must therefore be created inside the processor's
//    constructor.
//  - AU, AAX, Standalone: no such request exists; request() returns false.
//
// Either way the DAW decides: a host may ignore the request.

#include <juce_audio_processors/juce_audio_processors.h>
#include <atomic>

#if __has_include(<pluginterfaces/vst/ivsteditcontroller.h>)
 #define JMREMOTE_HOST_EDITOR_VST3 1
 #include <pluginterfaces/base/funknown.h>
 #include <pluginterfaces/vst/ivsteditcontroller.h>
#else
 #define JMREMOTE_HOST_EDITOR_VST3 0
#endif

#if __has_include(<clap-juce-extensions/clap-juce-extensions.h>)
 #define JMREMOTE_HOST_EDITOR_CLAP 1
 #include <clap-juce-extensions/clap-juce-extensions.h>
 #include <clap/ext/gui.h>
#else
 #define JMREMOTE_HOST_EDITOR_CLAP 0
#endif

namespace jmremote {

#if JMREMOTE_HOST_EDITOR_CLAP
namespace detail {
/// The clap_host of the CLAP instance being constructed right now, or null (JuceHostEditorRequest.cpp).
const clap_host* clapHostDuringConstruction();
} // namespace detail
#endif

class JuceHostEditorRequest
#if JMREMOTE_HOST_EDITOR_VST3
    : public juce::VST3ClientExtensions
#endif
{
public:
    JuceHostEditorRequest() {
#if JMREMOTE_HOST_EDITOR_CLAP
        // Set only while clap-juce-extensions constructs the processor for a CLAP host.
        if (clap_juce_extensions::clap_properties::building_clap)
            clapHost_ = detail::clapHostDuringConstruction();
#endif
    }

    /// For AudioProcessor::getVST3ClientExtensions(); null when the VST3 SDK is not available.
    juce::VST3ClientExtensions* vst3ClientExtensions() {
#if JMREMOTE_HOST_EDITOR_VST3
        return this;
#else
        return nullptr;
#endif
    }

    /// True in a CLAP host.
    bool isClap() const {
#if JMREMOTE_HOST_EDITOR_CLAP
        return clapHost_ != nullptr;
#else
        return false;
#endif
    }

    /// Asks the host to show the editor. Message thread. True if a host took the request (it may
    /// still not open the window); false where the format has no such request.
    bool request() {
#if JMREMOTE_HOST_EDITOR_VST3
        if (auto* handler = componentHandler_.load(std::memory_order_acquire)) {
            Steinberg::Vst::IComponentHandler2* handler2 = nullptr;
            if (handler->queryInterface(Steinberg::Vst::IComponentHandler2_iid, reinterpret_cast<void**>(&handler2))
                    == Steinberg::kResultOk
                && handler2 != nullptr) {
                const auto result = handler2->requestOpenEditor(Steinberg::Vst::ViewType::kEditor);
                handler2->release();
                return result == Steinberg::kResultOk;
            }
        }
#endif
#if JMREMOTE_HOST_EDITOR_CLAP
        if (clapHost_ != nullptr && clapHost_->get_extension != nullptr) {
            const auto* gui = static_cast<const clap_host_gui*>(clapHost_->get_extension(clapHost_, CLAP_EXT_GUI));
            if (gui != nullptr && gui->request_show != nullptr) return gui->request_show(clapHost_);
        }
#endif
        return false;
    }

#if JMREMOTE_HOST_EDITOR_VST3
    void setIComponentHandler(Steinberg::FUnknown* handler) override {
        // The host keeps the handler alive until it sets another one (or none).
        componentHandler_.store(handler, std::memory_order_release);
    }
#endif

private:
#if JMREMOTE_HOST_EDITOR_VST3
    std::atomic<Steinberg::FUnknown*> componentHandler_{ nullptr };
#endif
#if JMREMOTE_HOST_EDITOR_CLAP
    const clap_host* clapHost_ = nullptr;
#endif
};

} // namespace jmremote
