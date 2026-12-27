//! Whether a plugin is bypassed, as `instances.list` shows it: taken from its `BYPASS` parameter,
//! resent to every phone when it changes, and absent for plugins without the parameter. A phone
//! can switch it from the list, without opening the plugin.

mod common;

use common::*;
use jmremote_hub_core::HubHandle;
use serde_json::{json, Value};
use std::time::Duration;

fn bypassed(list: &Value) -> Option<bool> {
    let instances = list["payload"]["instances"].as_array().expect("instances");
    assert_eq!(instances.len(), 1, "{list}");
    instances[0].get("bypassed").map(|b| b.as_bool().unwrap())
}

fn param_update(id: &str, value: f64) -> Value {
    json!({"v": 1, "type": "param.update", "payload": {
        "instanceId": "fx", "changes": [{"id": id, "value": value, "displayText": "On"}]}})
}

/// Registers a plugin whose bypass is at `value` (`None`: it has none); returns its socket and the
/// list `phone` got.
async fn plugin(hub: &HubHandle, phone: &mut Phone, value: Option<f64>) -> (Ws, Value) {
    let secret = hub.state.inner.read().await.local_secret.clone();
    let mut reg = register_msg(&secret, "fx");
    if let Some(value) = value {
        reg["payload"]["params"].as_array_mut().unwrap().push(
            json!({"id": "BYPASS", "name": "Bypass", "kind": "bool", "defaultNorm": 0.0,
                "value": value, "displayText": "Off"}),
        );
    }
    let mut plugin = open_plugin_socket(hub).await;
    send(&mut plugin, reg).await;
    expect_type(&mut plugin, "plugin.register.ack").await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    (plugin, list)
}

#[tokio::test]
async fn a_phone_bypasses_a_plugin_it_has_not_opened() {
    let hub = start(timings(), true).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    let (mut plugin, list) = plugin(&hub, &mut phone, Some(0.0)).await;
    assert_eq!(bypassed(&list), Some(false));

    send(&mut phone.ws, gesture("param.begin", "fx", "BYPASS")).await;
    send(&mut phone.ws, param_set("fx", "BYPASS", json!(1.0))).await;
    send(&mut phone.ws, gesture("param.end", "fx", "BYPASS")).await;
    expect_type(&mut plugin, "param.begin").await;
    let set = expect_type(&mut plugin, "param.set").await;
    assert_eq!(set["payload"]["paramId"], "BYPASS");
    assert_eq!(set["payload"]["value"], 1.0);
    expect_type(&mut plugin, "param.end").await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(bypassed(&list), Some(true));

    // The plugin's confirmation changes nothing more.
    send(&mut plugin, param_update("BYPASS", 1.0)).await;
    expect_silence(&mut phone.ws, Duration::from_millis(300), "same bypass").await;
    hub.shutdown().await;
}

#[tokio::test]
async fn a_bypass_in_the_daw_reaches_every_phone() {
    let hub = start(timings(), true).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    let (mut plugin, list) = plugin(&hub, &mut phone, Some(1.0)).await;
    assert_eq!(bypassed(&list), Some(true));

    send(&mut plugin, param_update("BYPASS", 0.0)).await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(bypassed(&list), Some(false));

    // Other parameters send no new list.
    send(&mut plugin, param_update("HOST_GAIN", 0.25)).await;
    expect_silence(&mut phone.ws, Duration::from_millis(300), "other parameter").await;
    hub.shutdown().await;
}

#[tokio::test]
async fn a_plugin_without_the_parameter_shows_no_bypass() {
    let hub = start(timings(), true).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    let (_plugin, list) = plugin(&hub, &mut phone, None).await;
    assert_eq!(bypassed(&list), None);
    hub.shutdown().await;
}
