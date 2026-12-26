pub mod admin;
pub mod devices;
pub mod order;
pub mod protocol;
pub mod security;
pub mod server;
pub mod state;

use crate::security::{
    acquire_hub_instance_lock, list_private_lan_interfaces, remove_hub_lock_file,
    write_hub_lock_file, HubInstanceLock, HubLockInfo, LanInterface,
};
use crate::server::{build_lan_router, build_loopback_router};
use crate::state::HubState;
pub use crate::state::HubTimings;
use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

pub struct HubConfig {
    /// LAN interface to serve phones on. `None` picks the first private IPv4 interface.
    pub lan_interface: Option<LanInterface>,
    pub loopback_port_range: (u16, u16),
    pub lan_port_range: (u16, u16),
    /// Publish the hub for plugins: take the per-user instance lock and write `hub.json`.
    /// Tests that run several hubs side by side turn this off.
    pub write_lock_file: bool,
    pub auto_approve_for_tests: bool,
    /// Persistent hub id (see [`security::load_or_create_hub_id`]). `None` = a random id for
    /// this run only (tests).
    pub hub_id: Option<String>,
    /// Timeouts and lifetimes; the default is the documented values.
    pub timings: HubTimings,
    /// Where the plugin list order is saved (see [`order::default_instance_order_path`]).
    /// `None` keeps it in memory for this run only (tests).
    pub instance_order_path: Option<std::path::PathBuf>,
    /// Where remembered devices are saved (see [`devices::default_device_store_path`]).
    /// `None` remembers them for this run only (tests).
    pub device_store_path: Option<std::path::PathBuf>,
}

impl Default for HubConfig {
    fn default() -> Self {
        Self {
            lan_interface: None,
            loopback_port_range: (18765, 18785),
            lan_port_range: (8765, 8785),
            write_lock_file: true,
            auto_approve_for_tests: false,
            hub_id: None,
            timings: HubTimings::default(),
            instance_order_path: None,
            device_store_path: None,
        }
    }
}

pub struct HubHandle {
    pub state: HubState,
    pub loopback_port: u16,
    pub lan_ip: Ipv4Addr,
    pub lan_port: u16,
    pub qr_url: String,
    pub lan_interface: LanInterface,
    server_tasks: Vec<JoinHandle<()>>,
    sweeper: JoinHandle<()>,
    instance_lock: Option<HubInstanceLock>,
}

/// How long [`HubHandle::shutdown`] waits for the listeners to finish.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(3);

impl HubHandle {
    /// Stops the hub in the order required by docs/01-architecture.md §4:
    /// close every phone/plugin connection and stop the listeners, then delete `hub.json`, then
    /// release the instance lock.
    pub async fn shutdown(mut self) {
        self.state.begin_shutdown();
        for task in self.server_tasks.drain(..) {
            let _ = tokio::time::timeout(SHUTDOWN_GRACE, task).await;
        }
        self.sweeper.abort();
        if self.instance_lock.is_some() {
            remove_hub_lock_file();
        }
        drop(self.instance_lock.take());
    }
}

/// Every plugin and phone connection is an open file. macOS starts an app with a limit of 256,
/// at which neither plugins nor phones could connect any more; Linux usually with 1024. An app may
/// raise its own limit. 10240 is the most macOS accepts (`OPEN_MAX`).
fn raise_open_file_limit() {
    #[cfg(unix)]
    {
        use rustix::process::{getrlimit, setrlimit, Resource, Rlimit};
        const WANTED: u64 = 10_240;

        // `None` = unlimited.
        let Rlimit { current, maximum } = getrlimit(Resource::Nofile);
        let wanted = maximum.map_or(WANTED, |max| max.min(WANTED));
        if current.is_some_and(|now| now < wanted) {
            let raised = Rlimit {
                current: Some(wanted),
                maximum,
            };
            if let Err(e) = setrlimit(Resource::Nofile, raised) {
                tracing::warn!("could not raise the open file limit from {current:?}: {e}");
            }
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

/// Starts the hub. With `write_lock_file`, fails with `ErrorKind::ResourceBusy` when another
/// hub of the same user is running (see [`security::ALREADY_RUNNING_MESSAGE`]).
pub async fn start_hub(cfg: HubConfig) -> std::io::Result<HubHandle> {
    raise_open_file_limit();

    // Take the lock before binding anything, so a second hub fails without side effects.
    let instance_lock = if cfg.write_lock_file {
        Some(acquire_hub_instance_lock()?)
    } else {
        None
    };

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

    // Never listen on all interfaces or on a public address (docs/03 §2): only one private
    // IPv4 interface (or loopback, for tests).
    let ip = lan_iface.ip;
    if !(security::is_rfc1918(ip) || ip.is_loopback()) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!(
                "refusing to listen on {ip}: only a private (RFC 1918) IPv4 address is allowed"
            ),
        ));
    }

    let (loopback_listener, loopback_port) =
        bind_in_range(Ipv4Addr::LOCALHOST, cfg.loopback_port_range).await?;
    let (lan_listener, lan_port) = bind_in_range(lan_iface.ip, cfg.lan_port_range).await?;

    let state = HubState::new(
        lan_iface.clone(),
        lan_port,
        loopback_port,
        cfg.auto_approve_for_tests,
        cfg.hub_id,
        cfg.timings,
        state::HubStorage {
            instance_order: cfg.instance_order_path,
            devices: cfg.device_store_path,
        },
    );

    let qr_url = state.current_qr_url().await;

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

    let sweeper_state = state.clone();
    let sweeper = tokio::spawn(async move {
        let mut interval = tokio::time::interval(cfg.timings.sweep_interval);
        loop {
            interval.tick().await;
            sweeper_state.sweep_timeouts().await;
        }
    });

    let mut server_tasks = Vec::new();
    for (listener, app) in [(loopback_listener, loopback_app), (lan_listener, lan_app)] {
        let mut stop = state.shutdown_signal();
        server_tasks.push(tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async move {
                    let _ = stop.wait_for(|stopping| *stopping).await;
                })
                .await;
        }));
    }

    Ok(HubHandle {
        state,
        loopback_port,
        lan_ip: lan_iface.ip,
        lan_port,
        qr_url,
        lan_interface: lan_iface,
        server_tasks,
        sweeper,
        instance_lock,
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
            hub_id: None,
            timings: Default::default(),
            instance_order_path: None,
            device_store_path: None,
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
        // auth.challenge -> auth.pending -> auth.ok -> instances.list
        let _ = c1.next().await;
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
