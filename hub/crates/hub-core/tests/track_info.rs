//! DAW track name and colour (`plugin.register` trackName / trackColor, `track.update`): what
//! phones see in `instances.list`, when it is resent, and that a plugin cannot rename another
//! instance or smuggle control / BiDi characters to the phones.

mod common;

use common::*;
use serde_json::{json, Value};
use std::time::Duration;

fn instance<'a>(list: &'a Value, instance_id: &str) -> &'a Value {
    list["payload"]["instances"]
        .as_array()
        .expect("instances array")
        .iter()
        .find(|i| i["instanceId"] == instance_id)
        .unwrap_or_else(|| panic!("{instance_id} not listed: {list}"))
}

fn track_update(instance_id: &str, name: &str, color: Option<&str>) -> Value {
    let mut payload = json!({"instanceId": instance_id, "trackName": name});
    if let Some(c) = color {
        payload["trackColor"] = json!(c);
    }
    json!({"v": 1, "type": "track.update", "payload": payload})
}

#[tokio::test]
async fn registration_track_info_reaches_phones() {
    let hub = start(timings(), true).await;
    let mut phone = pair_phone(&hub, "Phone").await;

    let secret = hub.state.inner.read().await.local_secret.clone();
    let mut reg = register_msg(&secret, "vocal");
    reg["payload"]["trackName"] = json!("Vocal");
    reg["payload"]["trackColor"] = json!("#e5484d");
    let mut plugin = open_plugin_socket(&hub).await;
    send(&mut plugin, reg).await;
    expect_type(&mut plugin, "plugin.register.ack").await;

    let list = expect_type(&mut phone.ws, "instances.list").await;
    let info = instance(&list, "vocal");
    assert_eq!(info["trackName"], "Vocal");
    assert_eq!(info["trackColor"], "#e5484d");
    hub.shutdown().await;
}

#[tokio::test]
async fn track_update_resends_the_list_only_when_something_changed() {
    let hub = start(timings(), true).await;
    let (mut plugin, _) = connect_plugin(&hub, "bus").await;
    let mut phone = pair_phone(&hub, "Phone").await;

    send(
        &mut plugin,
        track_update("bus", "Lead Vocal", Some("#30a46c")),
    )
    .await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(instance(&list, "bus")["trackName"], "Lead Vocal");
    assert_eq!(instance(&list, "bus")["trackColor"], "#30a46c");

    // Hosts repeat the same information: no new list.
    send(
        &mut plugin,
        track_update("bus", "Lead Vocal", Some("#30a46c")),
    )
    .await;
    expect_silence(
        &mut phone.ws,
        Duration::from_millis(300),
        "unchanged track info",
    )
    .await;

    // A colour outside the schema makes the message invalid: ignored, connection kept.
    send(&mut plugin, track_update("bus", "Other", Some("#30A46C"))).await;
    expect_silence(
        &mut phone.ws,
        Duration::from_millis(300),
        "invalid track colour",
    )
    .await;

    // No colour any more: the field disappears from the list.
    send(&mut plugin, track_update("bus", "Bus 2", None)).await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    let info = instance(&list, "bus");
    assert_eq!(info["trackName"], "Bus 2");
    assert!(info.get("trackColor").is_none(), "{info}");
    hub.shutdown().await;
}

#[tokio::test]
async fn track_names_lose_control_and_bidi_characters() {
    let hub = start(timings(), true).await;
    let (mut plugin, _) = connect_plugin(&hub, "bus").await;
    let mut phone = pair_phone(&hub, "Phone").await;

    send(
        &mut plugin,
        track_update("bus", "\u{202E}Vo\u{0007}cal\u{2066} ", None),
    )
    .await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(instance(&list, "bus")["trackName"], "Vocal");
    hub.shutdown().await;
}

#[tokio::test]
async fn a_plugin_cannot_rename_another_instance() {
    let hub = start(timings(), true).await;
    let (_victim, _) = connect_plugin(&hub, "victim").await;
    let (mut spoofer, _) = connect_plugin(&hub, "spoofer").await;
    let mut phone = pair_phone(&hub, "Phone").await;

    send(
        &mut spoofer,
        track_update("victim", "Pwned", Some("#000000")),
    )
    .await;
    expect_silence(
        &mut phone.ws,
        Duration::from_millis(300),
        "spoofed track.update",
    )
    .await;
    let g = hub.state.inner.read().await;
    assert_eq!(g.plugins["victim"].track_name, "");
    drop(g);
    hub.shutdown().await;
}
