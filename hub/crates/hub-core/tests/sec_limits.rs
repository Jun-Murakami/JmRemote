//! Gestures, input limits and the plugin channel (review log 06 Architect Blocker "複数スマホ同時
//! 操作時のジェスチャー不整合", Majors "instanceShortId", "半開接続のゾンビ化"; Security Majors
//! "Zombie Gesture DoS", "入力検証不足", Minor "/plugin の 5 秒認証タイムアウト"; QA Majors
//! "Wi-Fi 切断時の param.end", "インスタンス消失").

mod common;

use common::*;
use futures_util::SinkExt;
use jmremote_hub_core::HubTimings;
use serde_json::json;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio_tungstenite::tungstenite::Message;

const INST: &str = "inst-1";

#[tokio::test]
async fn two_phones_on_one_parameter_make_one_daw_gesture() {
    let hub = start(timings(), true).await;
    let (mut plugin, _) = connect_plugin(&hub, INST).await;
    let mut a = pair_phone(&hub, "A").await;
    let mut b = pair_phone(&hub, "B").await;

    send(&mut a.ws, gesture("param.begin", INST, "HOST_GAIN")).await;
    send(&mut b.ws, gesture("param.begin", INST, "HOST_GAIN")).await;
    expect_type(&mut plugin, "param.begin").await;
    expect_silence(&mut plugin, Duration::from_millis(150), "second begin").await;

    send(&mut a.ws, gesture("param.end", INST, "HOST_GAIN")).await;
    expect_silence(&mut plugin, Duration::from_millis(150), "end while B holds").await;
    send(&mut b.ws, gesture("param.end", INST, "HOST_GAIN")).await;
    expect_type(&mut plugin, "param.end").await;
    hub.shutdown().await;
}

#[tokio::test]
async fn a_phone_may_hold_at_most_four_gestures() {
    let hub = start(timings(), true).await;
    let (mut plugin, _) = connect_plugin(&hub, INST).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    let params = [
        "HOST_GAIN",
        "LPF_ENABLED",
        "LPF_FREQ",
        "SOURCE_SELECT",
        "PLAYLIST_GAIN",
    ];
    for p in params {
        send(&mut phone.ws, gesture("param.begin", INST, p)).await;
    }
    for _ in 0..4 {
        expect_type(&mut plugin, "param.begin").await;
    }
    expect_silence(&mut plugin, Duration::from_millis(150), "fifth begin").await;
    let refused = expect_type(&mut phone.ws, "sys.error").await;
    assert_eq!(error_code(&refused), "RATE_LIMITED");
    hub.shutdown().await;
}

#[tokio::test]
async fn a_gesture_left_open_is_ended_by_the_hub() {
    let hub = start(
        HubTimings {
            gesture_idle_timeout: Duration::from_millis(300),
            ..timings()
        },
        true,
    )
    .await;
    let (mut plugin, _) = connect_plugin(&hub, INST).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    send(&mut phone.ws, gesture("param.begin", INST, "HOST_GAIN")).await;
    expect_type(&mut plugin, "param.begin").await;
    // The finger "stays down" and the phone goes quiet: the hub closes the DAW gesture.
    let end = next_json_within(&mut plugin, Duration::from_secs(2)).await;
    assert_eq!(end["type"], "param.end");
    assert_eq!(end["payload"]["paramId"], "HOST_GAIN");
    hub.shutdown().await;
}

#[tokio::test]
async fn a_dropped_phone_releases_its_gestures_and_meters() {
    let hub = start(timings(), true).await;
    let (mut plugin, _) = connect_plugin(&hub, INST).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    send(&mut phone.ws, subscribe(INST, 30)).await;
    expect_type(&mut phone.ws, "instance.snapshot").await;
    let on = expect_type(&mut plugin, "meter.control").await;
    assert_eq!(on["payload"]["enabled"], true);
    send(&mut phone.ws, gesture("param.begin", INST, "HOST_GAIN")).await;
    expect_type(&mut plugin, "param.begin").await;

    drop(phone.ws); // Wi-Fi gone mid-drag
    let mut saw_end = false;
    let mut saw_meter_off = false;
    while !(saw_end && saw_meter_off) {
        let msg = next_json(&mut plugin).await;
        match msg["type"].as_str().unwrap() {
            "param.end" => saw_end = true,
            "meter.control" if msg["payload"]["enabled"] == false => saw_meter_off = true,
            _ => {}
        }
    }
    hub.shutdown().await;
}

#[tokio::test]
async fn invalid_parameter_values_never_reach_the_plugin() {
    let hub = start(timings(), true).await;
    let (mut plugin, _) = connect_plugin(&hub, INST).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    for bad in [
        json!(1.5),
        json!(-0.01),
        json!("0.5"),
        json!(null),
        json!([0.5]),
    ] {
        send(&mut phone.ws, param_set(INST, "HOST_GAIN", bad.clone())).await;
        let answer = expect_type(&mut phone.ws, "sys.error").await;
        assert_eq!(error_code(&answer), "INVALID_PAYLOAD", "{bad}");
    }
    // Infinity cannot be written in JSON; an overflowing literal is rejected as well.
    let raw_overflow = r#"{"v":1,"type":"param.set","payload":{"instanceId":"inst-1","paramId":"HOST_GAIN","value":1e999}}"#;
    phone
        .ws
        .send(Message::Text(raw_overflow.into()))
        .await
        .unwrap();
    assert_eq!(
        error_code(&expect_type(&mut phone.ws, "sys.error").await),
        "INVALID_PAYLOAD"
    );
    expect_silence(&mut plugin, Duration::from_millis(200), "invalid values").await;

    // A valid value goes through.
    send(&mut phone.ws, param_set(INST, "HOST_GAIN", json!(0.25))).await;
    let set = expect_type(&mut plugin, "param.set").await;
    assert_eq!(set["payload"]["value"], 0.25);
    hub.shutdown().await;
}

#[tokio::test]
async fn oversized_and_binary_messages_from_a_phone_end_its_connection() {
    let hub = start(timings(), true).await;
    let mut phone = pair_phone(&hub, "Big").await;
    let huge = format!(
        r#"{{"v":1,"type":"sys.ping","payload":{{"pad":"{}"}}}}"#,
        "x".repeat(70 * 1024)
    );
    let _ = phone.ws.send(Message::Text(huge.into())).await;
    expect_closed(&mut phone.ws, Duration::from_secs(2)).await;

    let mut phone = pair_phone(&hub, "Binary").await;
    phone
        .ws
        .send(Message::Binary(vec![0x4A, 0x4D, 1, 1].into()))
        .await
        .unwrap();
    let seen = expect_closed(&mut phone.ws, Duration::from_secs(2)).await;
    assert!(seen
        .iter()
        .any(|m| m["payload"]["code"] == "INVALID_PAYLOAD"));
    hub.shutdown().await;
}

#[tokio::test]
async fn meter_rate_requests_are_clamped_to_1_to_30_hz() {
    let hub = start(timings(), true).await;
    for (requested, expected) in [(100u32, 30u64), (0, 1)] {
        let instance = format!("inst-hz-{requested}");
        let (mut plugin, _) = connect_plugin(&hub, &instance).await;
        let mut phone = pair_phone(&hub, "Phone").await;
        send(&mut phone.ws, subscribe(&instance, requested)).await;
        let ctrl = expect_type(&mut plugin, "meter.control").await;
        assert_eq!(
            ctrl["payload"]["hz"].as_u64(),
            Some(expected),
            "{requested} Hz"
        );
    }
    hub.shutdown().await;
}

#[tokio::test]
async fn unauthenticated_connections_are_limited_per_address_and_never_leak() {
    let hub = start(timings(), true).await;
    let host = format!("127.0.0.1:{}", hub.lan_port);
    let origin = format!("http://{host}");

    // Two connections that never authenticate hold the two per-IP slots.
    let held_a = open_phone_socket(&hub).await;
    let held_b = open_phone_socket(&hub).await;
    assert_eq!(hub.state.unauth_in_use().await, 2);
    assert_eq!(
        ws_handshake_status(lan_addr(&hub), "/client", &host, Some(&origin)).await,
        429
    );
    drop(held_a);
    drop(held_b);

    // Clients that request an upgrade and vanish before using it must not leak slots.
    for _ in 0..10 {
        let mut stream = tokio::net::TcpStream::connect(lan_addr(&hub))
            .await
            .unwrap();
        let req = format!(
            "GET /client HTTP/1.1\r\nHost: {host}\r\nOrigin: {origin}\r\nUpgrade: websocket\r\n\
             Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\n\
             Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"
        );
        stream.write_all(req.as_bytes()).await.unwrap();
        drop(stream);
    }
    let mut freed = false;
    for _ in 0..50 {
        if hub.state.unauth_in_use().await == 0 {
            freed = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(freed, "slots leaked: {}", hub.state.unauth_in_use().await);
    // And a real phone still gets in.
    pair_phone(&hub, "Phone").await;
    hub.shutdown().await;
}

#[tokio::test]
async fn a_plugin_needs_the_local_secret_and_must_register_in_time() {
    let hub = start(
        HubTimings {
            first_message_timeout: Duration::from_millis(300),
            ..timings()
        },
        true,
    )
    .await;
    // Wrong secret: refused with AUTH_INVALID and disconnected.
    let mut intruder = open_plugin_socket(&hub).await;
    send(&mut intruder, register_msg(&"f".repeat(64), "fake")).await;
    let seen = expect_closed(&mut intruder, Duration::from_secs(2)).await;
    assert_eq!(error_code(seen.last().unwrap()), "AUTH_INVALID");
    // Silent socket: dropped after the first-message timeout.
    let mut silent = open_plugin_socket(&hub).await;
    expect_closed(&mut silent, Duration::from_secs(2)).await;
    assert!(hub.state.inner.read().await.plugins.is_empty());
    hub.shutdown().await;
}

#[tokio::test]
async fn a_silent_plugin_is_dropped_and_phones_see_it_go() {
    let hub = start(
        HubTimings {
            idle_timeout: Duration::from_millis(500),
            ..timings()
        },
        true,
    )
    .await;
    let (mut plugin, _) = connect_plugin(&hub, INST).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    // Keep the phone alive; the plugin stays silent (e.g. the DAW hung).
    let list = loop {
        send(
            &mut phone.ws,
            json!({"v": 1, "type": "sys.ping", "id": "p", "payload": {}}),
        )
        .await;
        let msg = next_json(&mut phone.ws).await;
        if msg["type"] == "instances.list" {
            break msg;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    };
    assert_eq!(list["payload"]["instances"], json!([]));
    expect_closed(&mut plugin, Duration::from_secs(2)).await;
    hub.shutdown().await;
}

#[tokio::test]
async fn instance_short_ids_are_never_reused() {
    let hub = start(timings(), true).await;
    let (first, id1) = connect_plugin(&hub, "a").await;
    drop(first);
    tokio::time::sleep(Duration::from_millis(100)).await;
    let (_second, id2) = connect_plugin(&hub, "b").await;
    let (_third, id3) = connect_plugin(&hub, "a").await;
    assert!(id1 < id2 && id2 < id3, "{id1} {id2} {id3}");
    hub.shutdown().await;
}

#[tokio::test]
async fn a_plugin_cannot_speak_for_another_instance() {
    let hub = start(timings(), true).await;
    let (_victim, _) = connect_plugin(&hub, "victim").await;
    let (mut spoofer, _) = connect_plugin(&hub, "spoofer").await;
    let mut phone = pair_phone(&hub, "Phone").await;
    send(&mut phone.ws, subscribe("victim", 30)).await;
    expect_type(&mut phone.ws, "instance.snapshot").await;

    send(
        &mut spoofer,
        json!({"v": 1, "type": "param.update", "payload": {"instanceId": "victim",
            "changes": [{"id": "HOST_GAIN", "value": 0.0, "displayText": "-60.0 dB"}]}}),
    )
    .await;
    send(
        &mut spoofer,
        json!({"v": 1, "type": "state.update", "payload": {"instanceId": "victim",
            "patch": {"playlist": []}}}),
    )
    .await;
    expect_silence(&mut phone.ws, Duration::from_millis(300), "spoofed updates").await;
    hub.shutdown().await;
}
