//! Plugin list order (`instances.reorder`): a phone's drag reaches every phone and the hub
//! window, unknown ids do not disturb it, and the saved order survives a restart.

mod common;

use common::*;
use jmremote_hub_core::admin::admin_status;
use jmremote_hub_core::HubConfig;
use serde_json::{json, Value};
use std::time::Duration;

fn reorder(ids: &[&str]) -> Value {
    json!({"v": 1, "type": "instances.reorder", "payload": {"instanceIds": ids}})
}

fn listed_ids(list: &Value) -> Vec<String> {
    list["payload"]["instances"]
        .as_array()
        .expect("instances array")
        .iter()
        .map(|i| i["instanceId"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn reorder_reaches_every_phone_and_the_hub_window() {
    let hub = start(timings(), true).await;
    let _a = connect_plugin(&hub, "a").await;
    let _b = connect_plugin(&hub, "b").await;
    let _c = connect_plugin(&hub, "c").await;
    let mut phone1 = pair_phone(&hub, "Phone 1").await;
    let mut phone2 = pair_phone(&hub, "Phone 2").await;

    send(&mut phone1.ws, reorder(&["c", "a", "b"])).await;
    for phone in [&mut phone1, &mut phone2] {
        let list = expect_type(&mut phone.ws, "instances.list").await;
        assert_eq!(listed_ids(&list), ["c", "a", "b"]);
    }
    let window: Vec<String> = admin_status(&hub.state)
        .await
        .instances
        .into_iter()
        .map(|i| i.instance_id)
        .collect();
    assert_eq!(window, ["c", "a", "b"]);

    // The same order again changes nothing, so nothing is sent.
    send(&mut phone1.ws, reorder(&["c", "a", "b"])).await;
    expect_silence(
        &mut phone2.ws,
        Duration::from_millis(300),
        "unchanged order",
    )
    .await;
    hub.shutdown().await;
}

#[tokio::test]
async fn unknown_ids_are_ignored_and_new_plugins_follow() {
    let hub = start(timings(), true).await;
    let _a = connect_plugin(&hub, "a").await;
    let _b = connect_plugin(&hub, "b").await;
    let _c = connect_plugin(&hub, "c").await;
    let mut phone = pair_phone(&hub, "Phone").await;

    // "gone" is not connected; c is missing from the request (it connected while dragging).
    send(&mut phone.ws, reorder(&["gone", "b", "a"])).await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(listed_ids(&list), ["b", "a", "c"]);

    // A plugin that connects later goes to the end.
    let _d = connect_plugin(&hub, "d").await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(listed_ids(&list), ["b", "a", "c", "d"]);
    hub.shutdown().await;
}

#[tokio::test]
async fn a_bad_reorder_is_rejected() {
    let hub = start(timings(), true).await;
    let _a = connect_plugin(&hub, "a").await;
    let mut phone = pair_phone(&hub, "Phone").await;

    send(&mut phone.ws, reorder(&["a", "a"])).await;
    let err = expect_type(&mut phone.ws, "sys.error").await;
    assert_eq!(error_code(&err), "INVALID_PAYLOAD");
    hub.shutdown().await;
}

#[tokio::test]
async fn the_order_survives_a_restart() {
    let dir = std::env::temp_dir().join(format!("jmremote-order-it-{}", std::process::id()));
    let path = dir.join("instance-order.json");
    let _ = std::fs::remove_file(&path);
    let config = || HubConfig {
        lan_interface: Some(localhost_iface([255, 0, 0, 0])),
        loopback_port_range: (31000, 31999),
        lan_port_range: (32000, 32999),
        write_lock_file: false,
        auto_approve_for_tests: true,
        hub_id: None,
        timings: timings(),
        instance_order_path: Some(path.clone()),
        device_store_path: None,
    };

    let hub = start_with(config()).await;
    let a = connect_plugin(&hub, "a").await;
    let b = connect_plugin(&hub, "b").await;
    let mut phone = pair_phone(&hub, "Phone").await;
    send(&mut phone.ws, reorder(&["b", "a"])).await;
    let list = expect_type(&mut phone.ws, "instances.list").await;
    assert_eq!(listed_ids(&list), ["b", "a"]);
    // The save runs right after the list goes out.
    for _ in 0..50 {
        if path.exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(path.exists(), "order not saved to {}", path.display());
    drop((a, b, phone));
    hub.shutdown().await;

    let hub = start_with(config()).await;
    let _a = connect_plugin(&hub, "a").await;
    let _b = connect_plugin(&hub, "b").await;
    let phone = pair_phone(&hub, "Phone").await;
    drop(phone);
    let window: Vec<String> = admin_status(&hub.state)
        .await
        .instances
        .into_iter()
        .map(|i| i.instance_id)
        .collect();
    assert_eq!(window, ["b", "a"]);
    hub.shutdown().await;
    let _ = std::fs::remove_dir_all(&dir);
}
