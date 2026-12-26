//! The preset a synth has loaded, as `instances.list` shows it: taken from the state the synth
//! reports, resent to every phone when it changes, and only for the synths.

mod common;

use common::*;
use jmremote_hub_core::HubHandle;
use serde_json::{json, Value};
use std::time::Duration;

fn preset_of(list: &Value) -> Option<&str> {
    let instances = list["payload"]["instances"].as_array().expect("instances");
    assert_eq!(instances.len(), 1, "{list}");
    instances[0].get("presetName").map(|n| n.as_str().unwrap())
}

fn state_update(patch: Value) -> Value {
    json!({"v": 1, "type": "state.update", "payload": {"instanceId": "synth", "patch": patch}})
}

/// Registers a plugin of `plugin_type` with this state; returns its socket and a phone that has
/// just received the list.
async fn plugin_and_phone(hub: &HubHandle, plugin_type: &str, state: Value) -> (Ws, Phone, Value) {
    let mut phone = pair_phone(hub, "Phone").await;
    let secret = hub.state.inner.read().await.local_secret.clone();
    let mut reg = register_msg(&secret, "synth");
    reg["payload"]["pluginType"] = json!(plugin_type);
    reg["payload"]["initialState"] = state;
    let mut plugin = open_plugin_socket(hub).await;
    send(&mut plugin, reg).await;
    expect_type(&mut plugin, "plugin.register.ack").await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    (plugin, phone, list)
}

#[tokio::test]
async fn synth80_shows_its_patch_and_follows_a_load() {
    let hub = start(timings(), true).await;
    let state = json!({"current": {"path": "Pad/Soft Pad.80p", "name": "Soft Pad"}});
    let (mut plugin, mut phone, list) = plugin_and_phone(&hub, "synth80", state).await;
    assert_eq!(preset_of(&list), Some("Soft Pad"));

    // The phone has not opened the plugin: it gets the list, not the state.
    let loaded = json!({"current": {"path": null, "name": "\u{202E}Sync\u{0007} Lead "}});
    send(&mut plugin, state_update(loaded)).await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(preset_of(&list), Some("Sync Lead"));

    // Other parts of the state (a favourite) and the same name again send no new list.
    send(
        &mut plugin,
        state_update(json!({"favorites": ["Pad/Soft Pad.80p"]})),
    )
    .await;
    send(
        &mut plugin,
        state_update(json!({"current": {"name": "Sync Lead"}})),
    )
    .await;
    expect_silence(&mut phone.ws, Duration::from_millis(300), "same preset").await;

    // Without a name the field goes away.
    send(&mut plugin, state_update(json!({"current": {"name": ""}}))).await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(preset_of(&list), None);
    hub.shutdown().await;
}

#[tokio::test]
async fn synth81z_shows_the_preset_of_its_mode() {
    let hub = start(timings(), true).await;
    let state = json!({"mode": "single", "current": {
        "voice": {"path": null, "name": "Tine Piano"},
        "performance": {"path": null, "name": "Stage Split"}}});
    let (mut plugin, mut phone, list) = plugin_and_phone(&hub, "synth81z", state).await;
    assert_eq!(preset_of(&list), Some("Tine Piano"));

    send(&mut plugin, state_update(json!({"mode": "performance"}))).await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(preset_of(&list), Some("Stage Split"));
    hub.shutdown().await;
}

#[tokio::test]
async fn other_products_and_unexpected_states_show_no_preset() {
    for (plugin_type, state) in [
        ("mixcompare", json!({"current": {"name": "Not a preset"}})),
        ("synth80fx", json!({"current": {"name": "Not a preset"}})),
        ("synth80", json!({})),
        ("synth80", json!({"current": "Soft Pad"})),
        (
            "synth81z",
            json!({"mode": 1, "current": {"voice": {"name": 7}}}),
        ),
    ] {
        let hub = start(timings(), true).await;
        let (_plugin, _phone, list) = plugin_and_phone(&hub, plugin_type, state).await;
        assert_eq!(preset_of(&list), None, "{plugin_type}");
        hub.shutdown().await;
    }
}
