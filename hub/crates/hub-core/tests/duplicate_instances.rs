//! Two live plugins with the same instance id. The id is part of the state the DAW saves, so
//! duplicating a track (or loading a project saved with a duplicate) gives two plugins one id.
//! Both must be listed and work on their own, and one leaving must not take the other with it. A
//! plugin that reconnects while its old connection is still closing keeps its id.

mod common;

use common::*;
use jmremote_hub_core::admin::admin_status;
use jmremote_hub_core::{HubConfig, HubHandle, HubTimings};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

const ID: &str = "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b";

/// The hub gives up on the old connection quickly, so a duplicate is registered at once.
fn fast() -> HubTimings {
    HubTimings {
        reconnect_grace: Duration::from_millis(50),
        ..timings()
    }
}

/// Ids in the hub window's list order.
async fn window_ids(hub: &HubHandle) -> Vec<String> {
    admin_status(&hub.state)
        .await
        .instances
        .into_iter()
        .map(|i| i.instance_id)
        .collect()
}

async fn window_tracks(hub: &HubHandle) -> Vec<String> {
    admin_status(&hub.state)
        .await
        .instances
        .into_iter()
        .map(|i| i.track_name)
        .collect()
}

/// Waits until `count` plugins are listed.
async fn wait_for_count(hub: &HubHandle, count: usize) {
    for _ in 0..100 {
        if window_ids(hub).await.len() == count {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("expected {count} plugins, got {:?}", window_ids(hub).await);
}

async fn register_on_track(hub: &HubHandle, instance_id: &str, track: &str) -> (Ws, Value) {
    let secret = hub.state.inner.read().await.local_secret.clone();
    let mut msg = register_msg(&secret, instance_id);
    msg["payload"]["trackName"] = json!(track);
    let mut ws = open_plugin_socket(hub).await;
    send(&mut ws, msg).await;
    let ack = expect_type(&mut ws, "plugin.register.ack").await;
    (ws, ack)
}

#[tokio::test]
async fn a_duplicated_track_is_listed_next_to_the_original() {
    let hub = start(fast(), true).await;
    let (_original, _) = register_on_track(&hub, ID, "Vocal").await;
    let mut phone = pair_phone(&hub, "Phone").await;
    let (_copy, ack) = register_on_track(&hub, ID, "Vocal copy").await;
    // The plugin is still addressed by the id it knows.
    assert_eq!(ack["payload"]["instanceId"], ID);

    let list = expect_type(&mut phone.ws, "instances.list").await;
    let listed = list["payload"]["instances"].as_array().unwrap();
    assert_eq!(listed.len(), 2, "{list}");
    assert_eq!(listed[0]["trackName"], "Vocal");
    assert_eq!(listed[1]["trackName"], "Vocal copy");
    assert_eq!(listed[0]["instanceId"], ID);
    assert_ne!(listed[1]["instanceId"], ID);
    assert_eq!(window_tracks(&hub).await, ["Vocal", "Vocal copy"]);
    hub.shutdown().await;
}

#[tokio::test]
async fn deleting_the_duplicate_keeps_the_original() {
    let hub = start(fast(), true).await;
    let (_original, _) = register_on_track(&hub, ID, "Vocal").await;
    let (copy, _) = register_on_track(&hub, ID, "Vocal copy").await;
    wait_for_count(&hub, 2).await;
    drop(copy);
    wait_for_count(&hub, 1).await;
    assert_eq!(window_tracks(&hub).await, ["Vocal"]);
    assert_eq!(window_ids(&hub).await, [ID]);
    hub.shutdown().await;
}

#[tokio::test]
async fn deleting_the_original_keeps_the_duplicate() {
    let hub = start(fast(), true).await;
    let (original, _) = register_on_track(&hub, ID, "Vocal").await;
    let (_copy, _) = register_on_track(&hub, ID, "Vocal copy").await;
    wait_for_count(&hub, 2).await;
    drop(original);
    wait_for_count(&hub, 1).await;
    assert_eq!(window_tracks(&hub).await, ["Vocal copy"]);
    hub.shutdown().await;
}

#[tokio::test]
async fn phones_control_each_of_the_two_on_its_own() {
    let hub = start(fast(), true).await;
    let (mut original, _) = register_on_track(&hub, ID, "Vocal").await;
    let (mut copy, copy_ack) = register_on_track(&hub, ID, "Vocal copy").await;
    let copy_id = window_ids(&hub).await[1].clone();
    let mut phone = pair_phone(&hub, "Phone").await;

    // Phone -> copy: everything reaches the copy only, under the id it registered with.
    send(&mut phone.ws, subscribe(&copy_id, 30)).await;
    let snapshot = expect_type(&mut phone.ws, "instance.snapshot").await;
    assert_eq!(snapshot["payload"]["instanceId"], copy_id.as_str());
    assert_eq!(
        snapshot["payload"]["instanceShortId"],
        copy_ack["payload"]["instanceShortId"]
    );
    send(&mut phone.ws, gesture("param.begin", &copy_id, "HOST_GAIN")).await;
    send(&mut phone.ws, param_set(&copy_id, "HOST_GAIN", json!(0.25))).await;
    send(&mut phone.ws, gesture("param.end", &copy_id, "HOST_GAIN")).await;
    send(
        &mut phone.ws,
        json!({"v": 1, "type": "command.invoke", "id": "cmd-1", "payload": {
            "instanceId": copy_id, "command": "ui.identify", "args": {}}}),
    )
    .await;
    for msg_type in [
        "meter.control",
        "param.begin",
        "param.set",
        "param.end",
        "command.invoke",
    ] {
        let msg = next_json(&mut copy).await;
        assert_eq!(msg["type"], msg_type);
        assert_eq!(msg["payload"]["instanceId"], ID, "{msg}");
    }
    expect_silence(
        &mut original,
        Duration::from_millis(150),
        "messages for the copy",
    )
    .await;

    // Copy -> phone: its updates carry the listed id; the original's are not mixed in.
    let update = |value: f64| {
        json!({"v": 1, "type": "param.update", "payload": {"instanceId": ID,
            "changes": [{"id": "HOST_GAIN", "value": value, "displayText": "x"}]}})
    };
    send(&mut original, update(0.1)).await;
    send(&mut copy, update(0.75)).await;
    let got = expect_type(&mut phone.ws, "param.update").await;
    assert_eq!(got["payload"]["instanceId"], copy_id.as_str());
    assert_eq!(got["payload"]["changes"][0]["value"], 0.75);
    send(
        &mut copy,
        json!({"v": 1, "type": "state.update", "payload": {"instanceId": ID,
            "patch": {"playlist": []}}}),
    )
    .await;
    let got = expect_type(&mut phone.ws, "state.update").await;
    assert_eq!(got["payload"]["instanceId"], copy_id.as_str());

    // A renamed track changes that plugin only.
    send(
        &mut copy,
        json!({"v": 1, "type": "track.update", "payload": {"instanceId": ID,
            "trackName": "Backing"}}),
    )
    .await;
    expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(window_tracks(&hub).await, ["Vocal", "Backing"]);
    hub.shutdown().await;
}

#[tokio::test]
async fn a_plugin_that_reconnects_before_its_old_connection_is_gone_keeps_its_id() {
    // The old connection goes away 300 ms after the new one asks to register, well within the
    // grace time: one plugin, not two.
    let hub = start(
        HubTimings {
            reconnect_grace: Duration::from_secs(3),
            ..timings()
        },
        true,
    )
    .await;
    let (old, _) = register_on_track(&hub, ID, "Vocal").await;
    let started = Instant::now();
    let closing = tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(300)).await;
        drop(old);
    });
    let (_new, _) = register_on_track(&hub, ID, "Vocal").await;
    let waited = started.elapsed();
    closing.await.unwrap();
    assert!(
        waited < Duration::from_secs(2),
        "registered as soon as the old connection was gone, not after the whole grace: {waited:?}"
    );
    assert_eq!(window_ids(&hub).await, [ID]);
    // The old connection's end does not take the new one with it.
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(window_ids(&hub).await, [ID]);
    hub.shutdown().await;
}

#[tokio::test]
async fn several_duplicates_at_once_are_all_listed() {
    let hub = start(fast(), true).await;
    // A project with four copies opens: they all register at the same moment.
    let plugins = futures_util::future::join_all((0..4).map(|_| connect_plugin(&hub, ID))).await;
    let ids = window_ids(&hub).await;
    assert_eq!(ids.len(), 4, "{ids:?}");
    assert!(ids.contains(&ID.to_string()));
    let unique: std::collections::HashSet<_> = ids.iter().collect();
    assert_eq!(unique.len(), 4, "{ids:?}");
    drop(plugins);
    wait_for_count(&hub, 0).await;
    hub.shutdown().await;
}

#[tokio::test]
async fn the_order_of_duplicates_survives_a_restart() {
    let dir = std::env::temp_dir().join(format!("jmremote-dup-order-{}", std::process::id()));
    let path = dir.join("instance-order.json");
    let _ = std::fs::remove_file(&path);
    let config = || HubConfig {
        lan_interface: Some(localhost_iface([255, 0, 0, 0])),
        loopback_port_range: (31000, 31999),
        lan_port_range: (32000, 32999),
        write_lock_file: false,
        auto_approve_for_tests: true,
        hub_id: None,
        timings: fast(),
        instance_order_path: Some(path.clone()),
        device_store_path: None,
    };

    let hub = start_with(config()).await;
    let original = register_on_track(&hub, ID, "Vocal").await;
    let copy = register_on_track(&hub, ID, "Vocal copy").await;
    let other = register_on_track(&hub, "other", "Drums").await;
    let ids = window_ids(&hub).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    // Copy, drums, original.
    send(
        &mut phone.ws,
        json!({"v": 1, "type": "instances.reorder", "payload": {
            "instanceIds": [ids[1], ids[2], ids[0]]}}),
    )
    .await;
    expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(window_tracks(&hub).await, ["Vocal copy", "Drums", "Vocal"]);
    for _ in 0..50 {
        if path.exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(path.exists(), "order not saved to {}", path.display());
    drop((original, copy, other, phone));
    hub.shutdown().await;

    // The same project connects again, in the same order: every plugin takes its old place.
    let hub = start_with(config()).await;
    let _original = register_on_track(&hub, ID, "Vocal").await;
    let _copy = register_on_track(&hub, ID, "Vocal copy").await;
    let _other = register_on_track(&hub, "other", "Drums").await;
    assert_eq!(window_tracks(&hub).await, ["Vocal copy", "Drums", "Vocal"]);
    hub.shutdown().await;
    let _ = std::fs::remove_dir_all(&dir);
}
