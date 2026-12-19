#pragma once
// The DAW's track name and colour for IPlug2RemoteSession::setTrackInfo(). iPlug2 keeps what the
// host tells it but sends no notification, so the plugin polls these from OnIdle (UI thread):
// - VST3: the channel context (IInfoListener): GetTrackName() and the ARGB colour.
// - AU / AAX: GetTrackName() only (no colour).
// - CLAP: iPlug2 does not read the host's track-info extension; readClapTrackInfo(_host) asks the
//   host directly (clap-helpers' _host is protected, so the plugin class passes it).
// - Standalone: nothing.
//
// Include it in the plugin's own .cpp after the iPlug2 headers (WDL_String, the wrapper classes).

#include <cstdint>
#include <string>

namespace jmremote {

struct HostTrackInfo {
    std::string name;
    std::string color; // "#rrggbb", or empty when the host gives none
    bool operator==(const HostTrackInfo& o) const { return name == o.name && color == o.color; }
    bool operator!=(const HostTrackInfo& o) const { return !(*this == o); }
};

/// ARGB -> "#rrggbb" (alpha dropped). 0 is "no colour" (the VST3 key was not sent, or the host
/// sends 0 for a track without one), as in JuceRemoteBridge::trackColourToHex.
inline std::string trackColourToHex(uint32_t argb) {
    if (argb == 0) return {};
    static const char* digits = "0123456789abcdef";
    std::string out = "#";
    for (int shift = 20; shift >= 0; shift -= 4) out += digits[(argb >> shift) & 0xF];
    return out;
}

/// VST3 / AU / AAX (iPlug2's GetTrackName, and the VST3 channel colour).
template <class Plugin>
HostTrackInfo readHostTrackInfo(Plugin& plugin) {
    HostTrackInfo info;
    WDL_String name;
    plugin.GetTrackName(name);
    if (name.Get() != nullptr) info.name = name.Get();
#if defined(VST3_API)
    info.color = trackColourToHex(static_cast<uint32_t>(plugin.mChannelColor));
#endif
    return info;
}

#if defined(CLAP_API)
/// CLAP track-info (main thread). `host` is the plugin's clap::helpers::HostProxy.
template <class HostProxy>
HostTrackInfo readClapTrackInfo(const HostProxy& host) {
    HostTrackInfo info;
    if (!host.canUseTrackInfo()) return info;
    clap_track_info t{};
    if (!host.trackInfoGet(&t)) return info;
    if ((t.flags & CLAP_TRACK_INFO_HAS_TRACK_NAME) != 0) info.name = t.name;
    if ((t.flags & CLAP_TRACK_INFO_HAS_TRACK_COLOR) != 0) {
        const uint32_t argb = (uint32_t(t.color.alpha) << 24) | (uint32_t(t.color.red) << 16) |
                              (uint32_t(t.color.green) << 8) | uint32_t(t.color.blue);
        info.color = trackColourToHex(argb);
    }
    return info;
}
#endif

} // namespace jmremote
