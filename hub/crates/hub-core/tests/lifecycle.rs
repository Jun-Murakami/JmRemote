//! Hub lifecycle (docs/01-architecture.md §4): shutdown closes every connection and stops the
//! listeners before `hub.json` would be removed, so a hub can be restarted in the same process
//! (the Tauri app does this when the LAN interface changes).

use futures_util::{SinkExt, StreamExt};
use jmremote_hub_core::security::LanInterface;
use jmremote_hub_core::{start_hub, HubConfig};
use serde_json::json;
use std::net::Ipv4Addr;
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;

fn test_config(loopback: (u16, u16), lan: (u16, u16), hub_id: Option<String>) -> HubConfig {
    HubConfig {
        lan_interface: Some(LanInterface {
            name: "lo".into(),
            ip: Ipv4Addr::LOCALHOST,
            netmask: Ipv4Addr::new(255, 0, 0, 0),
        }),
        loopback_port_range: loopback,
        lan_port_range: lan,
        write_lock_file: false,
        auto_approve_for_tests: true,
        hub_id,
        timings: Default::default(),
        instance_order_path: None,
        device_store_path: None,
    }
}

#[tokio::test]
async fn shutdown_closes_connections_and_listeners() {
    let hub = start_hub(test_config((21765, 21785), (21865, 21885), None))
        .await
        .unwrap();
    let secret = hub.state.inner.read().await.local_secret.clone();
    let loopback_port = hub.loopback_port;

    let (mut plugin, _) =
        tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{loopback_port}/plugin"))
            .await
            .unwrap();
    let register = json!({"v": 1, "type": "plugin.register", "payload": {
        "localSecret": secret, "instanceId": "inst-1", "pluginType": "mixcompare",
        "pluginName": "MixCompare"}});
    plugin
        .send(Message::Text(register.to_string().into()))
        .await
        .unwrap();
    let ack = plugin.next().await.unwrap().unwrap().into_text().unwrap();
    assert!(ack.contains("plugin.register.ack"));

    let started = std::time::Instant::now();
    tokio::time::timeout(Duration::from_secs(5), hub.shutdown())
        .await
        .expect("shutdown must finish even with an open plugin connection");
    // Quitting the app must feel instant: no waiting on the grace timeout.
    assert!(started.elapsed() < Duration::from_secs(1));

    // The plugin's connection is closed by the hub ...
    let closed = tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            match plugin.next().await {
                None | Some(Err(_)) | Some(Ok(Message::Close(_))) => return,
                Some(Ok(_)) => continue,
            }
        }
    })
    .await;
    assert!(
        closed.is_ok(),
        "plugin connection must be closed on shutdown"
    );

    // ... and nothing listens on the port any more.
    assert!(
        tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{loopback_port}/plugin"))
            .await
            .is_err()
    );
}

#[tokio::test]
async fn hub_can_restart_in_process_with_the_same_id() {
    let id = "4c2a1f0e-9d8c-4b7a-8695-a4b3c2d1e0f9".to_string();
    let first = start_hub(test_config(
        (22765, 22785),
        (22865, 22885),
        Some(id.clone()),
    ))
    .await
    .unwrap();
    assert!(first.qr_url.ends_with(&format!("&hub={id}")));
    let port = first.lan_port;
    let started = std::time::Instant::now();
    first.shutdown().await;
    assert!(started.elapsed() < Duration::from_secs(1));

    // Same port range: the ports were released by the shutdown.
    let second = start_hub(test_config(
        (22765, 22785),
        (22865, 22885),
        Some(id.clone()),
    ))
    .await
    .unwrap();
    assert_eq!(second.lan_port, port);
    assert_eq!(second.state.inner.read().await.hub_id, id);
    second.shutdown().await;
}

#[tokio::test]
async fn revoking_a_phone_tells_it_and_closes_the_connection_at_once() {
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;

    let hub = start_hub(test_config((23765, 23785), (23865, 23885), None))
        .await
        .unwrap();
    let token = hub.state.inner.read().await.pair_token.token.clone();
    let mut req = format!("ws://127.0.0.1:{}/client", hub.lan_port)
        .into_client_request()
        .unwrap();
    req.headers_mut().insert(
        "Origin",
        format!("http://127.0.0.1:{}", hub.lan_port)
            .parse()
            .unwrap(),
    );
    let (mut phone, _) = tokio_tungstenite::connect_async(req).await.unwrap();
    let hello = json!({"v": 1, "type": "auth.hello", "payload": {
        "minV": 1, "maxV": 1, "pairToken": token, "deviceName": "Phone"}});
    phone
        .send(Message::Text(hello.to_string().into()))
        .await
        .unwrap();
    let mut client_id = String::new();
    while client_id.is_empty() {
        let text = phone.next().await.unwrap().unwrap().into_text().unwrap();
        let msg: serde_json::Value = serde_json::from_str(&text).unwrap();
        if msg["type"] == "auth.ok" {
            client_id = msg["payload"]["clientId"].as_str().unwrap().to_string();
        }
    }

    assert!(hub.state.revoke_client(&client_id).await);

    // Well before the phone's next 5 s heartbeat: an AUTH_REJECTED notice, then a close.
    let outcome = tokio::time::timeout(Duration::from_secs(1), async {
        let mut saw_notice = false;
        loop {
            match phone.next().await {
                Some(Ok(Message::Text(t))) => {
                    let msg: serde_json::Value = serde_json::from_str(&t).unwrap();
                    if msg["type"] == "sys.error" && msg["payload"]["code"] == "AUTH_REJECTED" {
                        saw_notice = true;
                    }
                }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => return saw_notice,
                Some(Ok(_)) => {}
            }
        }
    })
    .await;
    assert_eq!(
        outcome,
        Ok(true),
        "phone must get AUTH_REJECTED and a close within 1 s"
    );
    hub.shutdown().await;
}
