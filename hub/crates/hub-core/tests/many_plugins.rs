//! The number of plugins is not limited: a large project has every plugin listed, on the phones
//! and in the hub window, and the last one works like the first.

mod common;

use common::*;
use futures_util::{SinkExt, StreamExt};
use jmremote_hub_core::admin::admin_status;
use jmremote_hub_core::order::InstanceOrder;
use jmremote_hub_core::{HubConfig, HubHandle};
use serde_json::{json, Value};
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;

/// More than the 64 the hub used to stop at (a project with 73 plugins showed 64).
const COUNT: usize = 100;

fn listed(list: &Value) -> usize {
    list["payload"]["instances"].as_array().unwrap().len()
}

fn level_meter(short_id: u32, values: &[f32]) -> Vec<u8> {
    let mut frame = vec![0x4A, 0x4D, 1, 1];
    frame.extend_from_slice(&short_id.to_le_bytes());
    frame.extend_from_slice(&1u32.to_le_bytes());
    frame.extend_from_slice(&((values.len() * 4) as u32).to_le_bytes());
    for v in values {
        frame.extend_from_slice(&v.to_le_bytes());
    }
    frame
}

#[tokio::test]
async fn every_plugin_of_a_large_project_is_listed_and_works() {
    let hub = start(timings(), true).await;
    let mut early = pair_phone(&hub, "Connected before").await;
    let mut plugins = Vec::new();
    for i in 0..COUNT {
        plugins.push(connect_plugin(&hub, &format!("plugin-{i}")).await);
    }

    // The hub window, a phone that watched them come, and one that connects afterwards.
    assert_eq!(admin_status(&hub.state).await.instances.len(), COUNT);
    while listed(&expect_type(&mut early.ws, "instances.list").await) < COUNT {}
    let token = pair_token(&hub).await;
    let mut late = open_phone_socket(&hub).await;
    send(&mut late, hello_pair(&token, "Connected after")).await;
    assert_eq!(
        listed(&expect_type(&mut late, "instances.list").await),
        COUNT
    );

    // The last plugin: values both ways and meters.
    let last_id = format!("plugin-{}", COUNT - 1);
    let (last, short_id) = plugins.last_mut().unwrap();
    send(&mut late, subscribe(&last_id, 30)).await;
    expect_type(&mut late, "instance.snapshot").await;
    let on = expect_type(last, "meter.control").await;
    assert_eq!(on["payload"]["enabled"], true);

    send(&mut late, param_set(&last_id, "HOST_GAIN", json!(0.25))).await;
    let set = expect_type(last, "param.set").await;
    assert_eq!(set["payload"]["value"], 0.25);

    send(
        last,
        json!({"v": 1, "type": "param.update", "payload": {"instanceId": last_id,
            "changes": [{"id": "HOST_GAIN", "value": 0.75, "displayText": "x"}]}}),
    )
    .await;
    let update = expect_type(&mut late, "param.update").await;
    assert_eq!(update["payload"]["changes"][0]["value"], 0.75);

    let frame = level_meter(*short_id as u32, &[0.5, 0.25]);
    last.send(Message::Binary(frame.clone().into()))
        .await
        .unwrap();
    let got = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            if let Some(Ok(Message::Binary(b))) = late.next().await {
                return b.to_vec();
            }
        }
    })
    .await
    .expect("meter frame");
    assert_eq!(got, frame);
    hub.shutdown().await;
}

/// Registers `count` plugins (`plugin-0`, ...), many at the same moment.
async fn connect_many(hub: &HubHandle, count: usize) -> Vec<Ws> {
    let mut plugins = Vec::new();
    // Not all at once: the system queues about 128 connections nobody has accepted yet.
    for first in (0..count).step_by(50) {
        let ids: Vec<String> = (first..count.min(first + 50))
            .map(|i| format!("plugin-{i}"))
            .collect();
        let batch = futures_util::future::join_all(ids.iter().map(|id| connect_plugin(hub, id)));
        plugins.extend(batch.await.into_iter().map(|(ws, _)| ws));
    }
    plugins
}

#[tokio::test]
async fn a_slow_phone_ends_up_with_the_whole_list() {
    let hub = start(timings(), true).await;
    let mut phone = pair_phone(&hub, "Slow phone").await;
    // The phone reads nothing while a very large project connects, so what the hub sends piles up.
    let _plugins = connect_many(&hub, 400).await;
    assert_eq!(admin_status(&hub.state).await.instances.len(), 400);

    let mut last = 0;
    let caught_up = tokio::time::timeout(Duration::from_secs(2), async {
        while last < 400 {
            last = listed(&expect_type(&mut phone.ws, "instances.list").await);
        }
    })
    .await;
    assert!(caught_up.is_ok(), "the phone is left with {last} of 400");
    hub.shutdown().await;
}

#[tokio::test]
async fn a_very_long_list_can_be_reordered_and_the_order_is_kept() {
    let dir = std::env::temp_dir().join(format!("jmremote-many-order-{}", std::process::id()));
    let path = dir.join("instance-order.json");
    let hub = start_with(HubConfig {
        lan_interface: Some(localhost_iface([255, 0, 0, 0])),
        loopback_port_range: (31000, 31999),
        lan_port_range: (32000, 32999),
        write_lock_file: false,
        auto_approve_for_tests: true,
        hub_id: None,
        timings: timings(),
        instance_order_path: Some(path.clone()),
        device_store_path: None,
    })
    .await;
    let _plugins = connect_many(&hub, 300).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    let wanted: Vec<String> = (0..300).rev().map(|i| format!("plugin-{i}")).collect();
    send(
        &mut phone.ws,
        json!({"v": 1, "type": "instances.reorder", "payload": {"instanceIds": wanted}}),
    )
    .await;
    let answer = next_json(&mut phone.ws).await;
    assert_eq!(answer["type"], "instances.list", "{answer}");
    let got: Vec<&str> = answer["payload"]["instances"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["instanceId"].as_str().unwrap())
        .collect();
    assert_eq!(got, wanted);

    // Saved whole, so it comes back after a restart.
    for _ in 0..50 {
        if path.exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(InstanceOrder::load(&path).ids(), wanted);
    hub.shutdown().await;
    let _ = std::fs::remove_dir_all(&dir);
}
