#pragma once
// Asking the host to open the plugin's editor (a phone pressed Identify while it was closed), for
// the formats that have a way to ask: VST3 IComponentHandler2::requestOpenEditor and CLAP
// gui.request_show. AU, AAX and the standalone app have none. The host decides whether to open it.
//
// Include it where the plugin's wrapper class is complete (the plugin's own .cpp, which iPlug2
// compiles once per format with VST3_API / CLAP_API set) and call it on the UI thread, e.g. from
// IPlug2RemoteSession::Product::onIdentify while the editor is closed:
//
//   #if defined(VST3_API)
//     jmremote::requestVst3OpenEditor(*this);
//   #elif defined(CLAP_API)
//     jmremote::requestClapGuiShow(_host); // iPlug2 keeps GetClapHost() private; clap-helpers'
//   #endif                                 // _host is protected, so the plugin class reaches it

#if defined(VST3_API)
#include "pluginterfaces/vst/ivsteditcontroller.h"
#endif
#if defined(CLAP_API)
// clap-helpers defines HostProxy's methods in host-proxy.hxx, and iPlug2 includes it only in
// IPlugCLAP.cpp, so only what iPlug2 calls is instantiated (guiRequestShow is not). Including it
// here instantiates the one used below in the plugin's own file.
#include "host-proxy.hxx"
#endif

namespace jmremote {

#if defined(VST3_API)
/// True when the host took the request (not that it opened anything). `plugin` is the plugin class
/// (an iplug::IPlugVST3).
template <class Plugin>
bool requestVst3OpenEditor(Plugin& plugin) {
    Steinberg::Vst::IComponentHandler* handler = plugin.GetComponentHandler();
    if (handler == nullptr) return false;
    Steinberg::FUnknownPtr<Steinberg::Vst::IComponentHandler2> handler2(handler);
    if (!handler2) return false; // the host does not offer IComponentHandler2
    return handler2->requestOpenEditor(Steinberg::Vst::ViewType::kEditor) == Steinberg::kResultOk;
}
#endif

/// True when the host took the request. `host` is the plugin's clap::helpers::HostProxy.
template <class HostProxy>
bool requestClapGuiShow(const HostProxy& host) {
    // Without the host's gui extension, calling request_show is a misbehaviour (clap-helpers).
    if (!host.canUseGui()) return false;
    return host.guiRequestShow();
}

} // namespace jmremote
