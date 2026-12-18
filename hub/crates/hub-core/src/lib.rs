pub mod protocol;
pub mod security;
pub mod server;
pub mod state;

use crate::security::{
    list_private_lan_interfaces, remove_hub_lock_file, write_hub_lock_file, HubLockInfo,
    LanInterface,
};
use crate::server::{build_lan_router, build_loopback_router};
use crate::state::HubState;
use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::oneshot;

pub struct HubConfig {
    pub lan_interface: Option<LanInterface>,
    pub loopback_port_range: (u16, u16),
    pub lan_port_range: (u16, u16),
    pub write_lock_file: bool,
    pub auto_approve_for_tests: bool,
}

impl Default for HubConfig {
    fn default() -> Self {
        Self {
            lan_interface: None,
            loopback_port_range: (18765, 18785),
            lan_port_range: (8765, 8785),
            write_lock_file: true,
            auto_approve_for_tests: false,
        }
    }
}

pub struct HubHandle {
    pub state: HubState,
    pub loopback_port: u16,
    pub lan_ip: Ipv4Addr,
    pub lan_port: u16,
    pub admin_url: String,
    pub qr_url: String,
    shutdown_tx: Option<oneshot::Sender<()>>,
    write_lock_file: bool,
}

impl HubHandle {
    pub async fn shutdown(mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if self.write_lock_file {
            remove_hub_lock_file();
        }
    }
}

async fn bind_in_range(ip: Ipv4Addr, range: (u16, u16)) -> std::io::Result<(TcpListener, u16)> {
    for port in range.0..=range.1 {
        let addr = SocketAddr::from((ip, port));
        if let Ok(listener) = TcpListener::bind(addr).await {
            return Ok((listener, port));
        }
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::AddrInUse,
        format!("No free port in range {}..={}", range.0, range.1),
    ))
}

pub async fn start_hub(cfg: HubConfig) -> std::io::Result<HubHandle> {
    let lan_iface = match cfg.lan_interface {
        Some(i) => i,
        None => list_private_lan_interfaces()
            .into_iter()
            .next()
            .unwrap_or(LanInterface {
                name: "loopback".into(),
                ip: Ipv4Addr::LOCALHOST,
                netmask: Ipv4Addr::new(255, 0, 0, 0),
            }),
    };

    let (loopback_listener, loopback_port) =
        bind_in_range(Ipv4Addr::LOCALHOST, cfg.loopback_port_range).await?;
    let (lan_listener, lan_port) = bind_in_range(lan_iface.ip, cfg.lan_port_range).await?;

    let state = HubState::new(
        lan_iface.clone(),
        lan_port,
        loopback_port,
        cfg.auto_approve_for_tests,
    );

    let qr_url = state.current_qr_url().await;
    let admin_url = format!("http://127.0.0.1:{}/admin", loopback_port);

    if cfg.write_lock_file {
        let g = state.inner.read().await;
        let lock_info = HubLockInfo {
            pid: std::process::id(),
            loopback_port,
            local_secret: g.local_secret.clone(),
            lan_url: format!("http://{}:{}", lan_iface.ip, lan_port),
            hub_id: g.hub_id.clone(),
        };
        drop(g);
        write_hub_lock_file(&lock_info)?;
    }

    let loopback_app =
        build_loopback_router(state.clone()).into_make_service_with_connect_info::<SocketAddr>();
    let lan_app =
        build_lan_router(state.clone()).into_make_service_with_connect_info::<SocketAddr>();

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let (sd_lb_tx, sd_lb_rx) = oneshot::channel::<()>();
    let (sd_lan_tx, sd_lan_rx) = oneshot::channel::<()>();

    let sweeper_state = state.clone();
    let sweeper = tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(2));
        loop {
            interval.tick().await;
            sweeper_state.sweep_timeouts().await;
        }
    });

    tokio::spawn(async move {
        let _ = axum::serve(loopback_listener, loopback_app)
            .with_graceful_shutdown(async move {
                let _ = sd_lb_rx.await;
            })
            .await;
    });

    tokio::spawn(async move {
        let _ = axum::serve(lan_listener, lan_app)
            .with_graceful_shutdown(async move {
                let _ = sd_lan_rx.await;
            })
            .await;
    });

    tokio::spawn(async move {
        let _ = shutdown_rx.await;
        let _ = sd_lb_tx.send(());
        let _ = sd_lan_tx.send(());
        sweeper.abort();
    });

    Ok(HubHandle {
        state,
        loopback_port,
        lan_ip: lan_iface.ip,
        lan_port,
        admin_url,
        qr_url,
        shutdown_tx: Some(shutdown_tx),
        write_lock_file: cfg.write_lock_file,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{BinaryHeader, Envelope};
    use futures_util::{SinkExt, StreamExt};
    use serde_json::json;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::Message;

    #[tokio::test]
    async fn test_end_to_end_plugin_client_gesture_refcount_and_security() {
        let cfg = HubConfig {
            lan_interface: Some(LanInterface {
                name: "lo".into(),
                ip: Ipv4Addr::LOCALHOST,
                netmask: Ipv4Addr::new(255, 0, 0, 0),
            }),
            loopback_port_range: (19765, 19785),
            lan_port_range: (19865, 19885),
            write_lock_file: false,
            auto_approve_for_tests: true,
        };
        let hub = start_hub(cfg).await.expect("start hub");
        let local_secret = hub.state.inner.read().await.local_secret.clone();

        // 1. /plugin with Origin header must be rejected (CSWSH defense)
        let mut bad_req = format!("ws://127.0.0.1:{}/plugin", hub.loopback_port)
            .into_client_request()
            .unwrap();
        bad_req
            .headers_mut()
            .insert("Origin", "http://evil.example".parse().unwrap());
        assert!(tokio_tungstenite::connect_async(bad_req).await.is_err());

        // 2. Connect plugin properly
        let (mut p_ws, _) = tokio_tungstenite::connect_async(format!(
            "ws://127.0.0.1:{}/plugin",
            hub.loopback_port
        ))
        .await
        .expect("plugin connect");
        let reg = Envelope::new(
            "plugin.register",
            json!({
                "localSecret": local_secret,
                "instanceId": "inst-mc-1",
                "pluginType": "mixcompare",
                "pluginName": "MixCompare",
                "format": "VST3",
                "params": [
                    { "id": "HOST_GAIN", "name": "Host Gain", "kind": "float", "defaultNorm": 0.9, "value": 0.9, "displayText": "0.0 dB" }
                ]
            }),
        );
        p_ws.send(Message::Text(serde_json::to_string(&reg).unwrap().into()))
            .await
            .unwrap();
        let ack_txt = match p_ws.next().await.unwrap().unwrap() {
            Message::Text(t) => t,
            _ => panic!("expected text ack"),
        };
        assert!(ack_txt.contains("plugin.register.ack"));

        // 3. Connect 2 clients using separate pair tokens and verify gesture ref-counting
        let pair1 = hub.state.inner.read().await.pair_token.token.clone();
        let mut c1_req = format!("ws://127.0.0.1:{}/client", hub.lan_port)
            .into_client_request()
            .unwrap();
        c1_req.headers_mut().insert(
            "Origin",
            format!("http://127.0.0.1:{}", hub.lan_port)
                .parse()
                .unwrap(),
        );
        let (mut c1, _) = tokio_tungstenite::connect_async(c1_req).await.unwrap();
        c1.send(Message::Text(
            serde_json::to_string(&Envelope::new(
                "auth.hello",
                json!({ "pairToken": pair1, "deviceName": "iPhone 1" }),
            ))
            .unwrap()
            .into(),
        ))
        .await
        .unwrap();
        // auth.pending -> auth.ok -> instances.list
        let _ = c1.next().await;
        let ok1 = c1.next().await.unwrap().unwrap().into_text().unwrap();
        assert!(ok1.contains("auth.ok"));
        let _ = c1.next().await;

        // Rotate QR for client 2
        let _ = hub.state.rotate_pair_token().await;
        let pair2 = hub.state.inner.read().await.pair_token.token.clone();
        let mut c2_req = format!("ws://127.0.0.1:{}/client", hub.lan_port)
            .into_client_request()
            .unwrap();
        c2_req.headers_mut().insert(
            "Origin",
            format!("http://127.0.0.1:{}", hub.lan_port)
                .parse()
                .unwrap(),
        );
        let (mut c2, _) = tokio_tungstenite::connect_async(c2_req).await.unwrap();
        c2.send(Message::Text(
            serde_json::to_string(&Envelope::new(
                "auth.hello",
                json!({ "pairToken": pair2, "deviceName": "iPhone 2" }),
            ))
            .unwrap()
            .into(),
        ))
        .await
        .unwrap();
        let _ = c2.next().await;
        let _ = c2.next().await;
        let _ = c2.next().await;

        // Both clients begin gesture -> plugin must receive param.begin only ONCE
        let begin_msg = serde_json::to_string(&Envelope::new(
            "param.begin",
            json!({ "instanceId": "inst-mc-1", "paramId": "HOST_GAIN" }),
        ))
        .unwrap();
        c1.send(Message::Text(begin_msg.clone().into()))
            .await
            .unwrap();
        c2.send(Message::Text(begin_msg.into())).await.unwrap();

        let p_msg1 = p_ws.next().await.unwrap().unwrap().into_text().unwrap();
        assert!(p_msg1.contains("param.begin"));

        // Client 1 ends gesture -> plugin must NOT receive param.end yet (refcount 2 -> 1)
        let end_msg = serde_json::to_string(&Envelope::new(
            "param.end",
            json!({ "instanceId": "inst-mc-1", "paramId": "HOST_GAIN" }),
        ))
        .unwrap();
        c1.send(Message::Text(end_msg.clone().into()))
            .await
            .unwrap();
        assert!(
            tokio::time::timeout(Duration::from_millis(80), p_ws.next())
                .await
                .is_err(),
            "param.end must not fire while client 2 still holds gesture"
        );

        // Client 2 ends gesture -> plugin receives param.end (refcount 1 -> 0)
        c2.send(Message::Text(end_msg.into())).await.unwrap();
        let p_msg2 = p_ws.next().await.unwrap().unwrap().into_text().unwrap();
        assert!(p_msg2.contains("param.end"));

        // 4. Verify binary header parser
        let mut frame = vec![0x4A, 0x4D, 1, 1];
        frame.extend_from_slice(&1u32.to_le_bytes());
        frame.extend_from_slice(&42u32.to_le_bytes());
        frame.extend_from_slice(&4u32.to_le_bytes());
        frame.extend_from_slice(&0.5f32.to_le_bytes());
        let parsed = BinaryHeader::parse(&frame).unwrap();
        assert_eq!(parsed.instance_short_id, 1);
        assert_eq!(parsed.seq, 42);

        // 5. Verify HTTP security headers on static asset
        let resp = reqwest::get(format!("http://127.0.0.1:{}/", hub.lan_port))
            .await
            .unwrap();
        assert_eq!(resp.status(), 200);
        assert_eq!(resp.headers().get("x-frame-options").unwrap(), "DENY");
        assert_eq!(
            resp.headers().get("x-content-type-options").unwrap(),
            "nosniff"
        );

        hub.shutdown().await;
    }
}
