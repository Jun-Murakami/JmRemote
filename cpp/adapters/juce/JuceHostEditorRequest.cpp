// Compiled into each plugin that links jmremote::juce_adapter (an INTERFACE source), once.
#include "JuceHostEditorRequest.h"

#if JMREMOTE_HOST_EDITOR_CLAP
namespace jmremote::detail {
namespace {
// clap_juce_audio_processor_capabilities::clapHostStatic is private. An explicit template
// instantiation may name a private member ([temp.spec.general]), which lets this file read it
// without changing clap-juce-extensions. If the member is renamed, this stops compiling instead of
// silently misbehaving.
const clap_host** clapHostStaticSlot();
template <const clap_host** Slot>
struct ClapHostStaticAccess {
    friend const clap_host** clapHostStaticSlot() { return Slot; }
};
template struct ClapHostStaticAccess<&clap_juce_extensions::clap_juce_audio_processor_capabilities::clapHostStatic>;
} // namespace

const clap_host* clapHostDuringConstruction() {
    return *clapHostStaticSlot();
}
} // namespace jmremote::detail
#endif
