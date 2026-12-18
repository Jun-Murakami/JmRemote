//! Shared helpers for the hub's security and behaviour tests (docs/08 Phase 1-C).
//!
//! Every hub listens on 127.0.0.1 with ports picked from wide ranges, so tests in the same binary
//! run in parallel without clashing. Timeouts are shortened through `HubTimings`.

#![allow(dead_code)]

use futures_util::{SinkExt, StreamExt};
use jmremote_hub_core::security::LanInterface;
use jmremote_hub_core::{start_hub, HubConfig, HubHandle, HubTimings};
use serde_json::{json, Value};
use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

pub type Ws = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// Documented timings, but with a fast sweeper so expiry shows up quickly.
pub fn timings() -> HubTimings {
    HubTimings {
        sweep_interval: Duration::from_millis(50),
        ..HubTimings::default()
    }
}

pub fn localhost_iface(netmask: [u8; 4]) -> LanInterface {
    LanInterface {
        name: "lo".into(),
        ip: Ipv4Addr::LOCALHOST,
        netmask: Ipv4Addr::from(netmask),
    }
}

pub async fn start(timings: HubTimings, auto_approve: bool) -> HubHandle {
    start_with(HubConfig {
        lan_interface: Some(localhost_iface([255, 0, 0, 0])),
        loopback_port_range: (31000, 31999),
        lan_port_range: (32000, 32999),
        write_lock_file: false,
        auto_approve_for_tests: auto_approve,
        hub_id: None,
        timings,
        instance_order_path: None,
        device_store_path: None,
    })
    .await
}

pub async fn start_with(config: HubConfig) -> HubHandle {
    start_hub(config).await.expect("start hub")
}

// ---------------------------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------------------------

pub async fn send(ws: &mut Ws, msg: Value) {
    ws.send(Message::Text(msg.to_string().into()))
        .await
        .unwrap();
}

/// Next JSON text frame (binary / ping frames are skipped). Panics after `wait`.
pub async fn next_json_within(ws: &mut Ws, wait: Duration) -> Value {
    loop {
        let frame = tokio::time::timeout(wait, ws.next())
            .await
            .expect("timed out waiting for a message")
            .expect("socket closed")
            .expect("socket error");
        match frame {
            Message::Text(t) => return serde_json::from_str(&t).unwrap(),
            Message::Close(c) => panic!("socket closed by the hub: {c:?}"),
            _ => continue,
        }
    }
}

pub async fn next_json(ws: &mut Ws) -> Value {
    next_json_within(ws, Duration::from_secs(3)).await
}

/// Reads until a message of `msg_type` arrives (others are skipped).
pub async fn expect_type(ws: &mut Ws, msg_type: &str) -> Value {
    loop {
        let msg = next_json(ws).await;
        if msg["type"] == msg_type {
            return msg;
        }
    }
}

/// Asserts that nothing (other than pings / binary) arrives for `wait`.
pub async fn expect_silence(ws: &mut Ws, wait: Duration, what: &str) {
    let got = tokio::time::timeout(wait, async {
        loop {
            match ws.next().await {
                Some(Ok(Message::Text(t))) => return Some(t.to_string()),
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => return None,
                Some(Ok(_)) => continue,
            }
        }
    })
    .await;
    if let Ok(Some(text)) = got {
        panic!("{what}: expected nothing, got {text}");
    }
}

/// Waits until the hub closes the socket; returns the text messages seen before the close.
pub async fn expect_closed(ws: &mut Ws, wait: Duration) -> Vec<Value> {
    let mut seen = Vec::new();
    let closed = tokio::time::timeout(wait, async {
        loop {
            match ws.next().await {
                Some(Ok(Message::Text(t))) => seen.push(serde_json::from_str(&t).unwrap()),
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => return,
                Some(Ok(_)) => continue,
            }
        }
    })
    .await;
    assert!(
        closed.is_ok(),
        "the hub should have closed the socket; saw {seen:?}"
    );
    seen
}

pub fn error_code(msg: &Value) -> &str {
    assert_eq!(msg["type"], "sys.error", "expected sys.error, got {msg}");
    msg["payload"]["code"].as_str().unwrap()
}

// ---------------------------------------------------------------------------------------------
// Plugins
// ---------------------------------------------------------------------------------------------

pub fn register_msg(secret: &str, instance_id: &str) -> Value {
    json!({"v": 1, "type": "plugin.register", "payload": {
    "minV": 1, "maxV": 1, "localSecret": secret, "instanceId": instance_id,
    "pluginType": "mixcompare", "pluginName": "MixCompare", "schemaHash": "mc-1",
    "params": [
        {"id": "HOST_GAIN", "name": "Host Gain", "kind": "float", "minReal": -60.0,
         "maxReal": 6.0, "defaultNorm": 0.9, "value": 0.9, "displayText": "0.0 dB"},
        {"id": "LPF_ENABLED", "name": "LPF", "kind": "bool", "defaultNorm": 0.0,
         "value": 0.0, "displayText": "Off"},
        {"id": "LPF_FREQ", "name": "LPF Freq", "kind": "float", "defaultNorm": 0.5,
         "value": 0.5, "displayText": "1.0 kHz"},
        {"id": "SOURCE_SELECT", "name": "Source", "kind": "enum", "defaultNorm": 0.0,
         "value": 0.0, "labels": ["HOST", "WAV"], "displayText": "HOST"},
        {"id": "PLAYLIST_GAIN", "name": "WAV Gain", "kind": "float", "defaultNorm": 0.9,
         "value": 0.9, "displayText": "0.0 dB"}
    ]}})
}

pub async fn open_plugin_socket(hub: &HubHandle) -> Ws {
    tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{}/plugin", hub.loopback_port))
        .await
        .expect("plugin connect")
        .0
}

/// Connects and registers a plugin; returns the socket and its instanceShortId.
pub async fn connect_plugin(hub: &HubHandle, instance_id: &str) -> (Ws, u64) {
    let secret = hub.state.inner.read().await.local_secret.clone();
    let mut ws = open_plugin_socket(hub).await;
    send(&mut ws, register_msg(&secret, instance_id)).await;
    let ack = expect_type(&mut ws, "plugin.register.ack").await;
    (ws, ack["payload"]["instanceShortId"].as_u64().unwrap())
}

// ---------------------------------------------------------------------------------------------
// Phones
// ---------------------------------------------------------------------------------------------

/// Opens a phone socket and reads the hub's opening `auth.challenge`.
pub async fn open_phone_socket(hub: &HubHandle) -> Ws {
    open_phone_socket_with_challenge(hub).await.0
}

/// Opens a phone socket; returns it with the opening `auth.challenge` payload.
pub async fn open_phone_socket_with_challenge(hub: &HubHandle) -> (Ws, Value) {
    let mut ws = open_raw_phone_socket(hub).await;
    let challenge = next_json(&mut ws).await;
    assert_eq!(
        challenge["type"], "auth.challenge",
        "first message: {challenge}"
    );
    (ws, challenge["payload"].clone())
}

/// Opens a phone socket without reading anything.
pub async fn open_raw_phone_socket(hub: &HubHandle) -> Ws {
    let mut req = format!("ws://127.0.0.1:{}/client", hub.lan_port)
        .into_client_request()
        .unwrap();
    req.headers_mut().insert(
        "Origin",
        format!("http://127.0.0.1:{}", hub.lan_port)
            .parse()
            .unwrap(),
    );
    tokio_tungstenite::connect_async(req)
        .await
        .expect("phone connect")
        .0
}

pub fn hello_pair(token: &str, device: &str) -> Value {
    json!({"v": 1, "type": "auth.hello", "payload": {
        "minV": 1, "maxV": 1, "pairToken": token, "deviceName": device}})
}

pub fn hello_session(token: &str) -> Value {
    json!({"v": 1, "type": "auth.hello", "payload": {
        "minV": 1, "maxV": 1, "sessionToken": token, "deviceName": "Phone"}})
}

pub async fn pair_token(hub: &HubHandle) -> String {
    hub.state.inner.read().await.pair_token.token.clone()
}

pub struct Phone {
    pub ws: Ws,
    pub client_id: String,
    pub session_token: String,
}

/// Pairs a phone with the current pair token (the hub must auto-approve), renews the token for
/// the next phone, and reads up to the first instances.list.
pub async fn pair_phone(hub: &HubHandle, device: &str) -> Phone {
    let token = pair_token(hub).await;
    let mut ws = open_phone_socket(hub).await;
    send(&mut ws, hello_pair(&token, device)).await;
    let ok = expect_type(&mut ws, "auth.ok").await;
    expect_type(&mut ws, "instances.list").await;
    hub.state.rotate_pair_token().await;
    Phone {
        ws,
        client_id: ok["payload"]["clientId"].as_str().unwrap().to_string(),
        session_token: ok["payload"]["sessionToken"].as_str().unwrap().to_string(),
    }
}

/// Reconnects with a session token and returns the hub's first answer.
pub async fn reconnect(hub: &HubHandle, session_token: &str) -> (Ws, Value) {
    let mut ws = open_phone_socket(hub).await;
    send(&mut ws, hello_session(session_token)).await;
    let first = next_json(&mut ws).await;
    (ws, first)
}

pub fn subscribe(instance_id: &str, meter_hz: u32) -> Value {
    json!({"v": 1, "type": "instance.subscribe", "payload": {
        "instanceId": instance_id, "meters": true, "meterHz": meter_hz}})
}

pub fn gesture(kind: &str, instance_id: &str, param_id: &str) -> Value {
    json!({"v": 1, "type": kind, "payload": {"instanceId": instance_id, "paramId": param_id}})
}

pub fn param_set(instance_id: &str, param_id: &str, value: Value) -> Value {
    json!({"v": 1, "type": "param.set", "payload": {
        "instanceId": instance_id, "paramId": param_id, "value": value}})
}

// ---------------------------------------------------------------------------------------------
// Raw HTTP (exact control over Host / Origin / Sec-Fetch-Site)
// ---------------------------------------------------------------------------------------------

pub struct RawResponse {
    pub status: u16,
    /// Header names lower-cased.
    pub headers: Vec<(String, String)>,
    pub body: String,
}

impl RawResponse {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.as_str())
    }
}

/// Sends one HTTP/1.1 request with exactly these headers (plus Connection / Content-Length).
pub async fn http_raw(
    addr: SocketAddr,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
) -> RawResponse {
    let stream = TcpStream::connect(addr).await.expect("tcp connect");
    http_raw_on(stream, method, path, headers).await
}

pub async fn http_raw_on(
    mut stream: TcpStream,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
) -> RawResponse {
    let mut req = format!("{method} {path} HTTP/1.1\r\n");
    for (k, v) in headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    req.push_str("Connection: close\r\nContent-Length: 0\r\n\r\n");
    stream.write_all(req.as_bytes()).await.unwrap();
    let mut buf = Vec::new();
    // A 101 response keeps the socket open: read the head only.
    let _ = tokio::time::timeout(Duration::from_secs(2), async {
        let mut chunk = [0u8; 4096];
        loop {
            match stream.read(&mut chunk).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.starts_with(b"HTTP/1.1 101") && buf.windows(4).any(|w| w == b"\r\n\r\n")
                    {
                        break;
                    }
                }
            }
        }
    })
    .await;
    let text = String::from_utf8_lossy(&buf).to_string();
    let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
    let mut lines = head.lines();
    let status = lines
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let headers = lines
        .filter_map(|l| l.split_once(':'))
        .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string()))
        .collect();
    RawResponse {
        status,
        headers,
        body: body.to_string(),
    }
}

/// Status of a WebSocket handshake to `path` with the given Host / Origin.
pub async fn ws_handshake_status(
    addr: SocketAddr,
    path: &str,
    host: &str,
    origin: Option<&str>,
) -> u16 {
    let stream = TcpStream::connect(addr).await.expect("tcp connect");
    ws_handshake_status_on(stream, path, host, origin).await
}

pub async fn ws_handshake_status_on(
    stream: TcpStream,
    path: &str,
    host: &str,
    origin: Option<&str>,
) -> u16 {
    let mut headers = vec![
        ("Host", host),
        ("Upgrade", "websocket"),
        ("Sec-WebSocket-Version", "13"),
        ("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ=="),
    ];
    if let Some(o) = origin {
        headers.push(("Origin", o));
    }
    // "Connection: Upgrade" is required; http_raw_on adds "Connection: close", so put the
    // upgrade token in the same header.
    let mut req_headers: Vec<(&str, &str)> = headers;
    req_headers.push(("Connection", "Upgrade"));
    let resp = http_raw_on_upgrade(stream, path, &req_headers).await;
    resp.status
}

async fn http_raw_on_upgrade(
    mut stream: TcpStream,
    path: &str,
    headers: &[(&str, &str)],
) -> RawResponse {
    let mut req = format!("GET {path} HTTP/1.1\r\n");
    for (k, v) in headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    req.push_str("\r\n");
    stream.write_all(req.as_bytes()).await.unwrap();
    let mut buf = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(2), async {
        let mut chunk = [0u8; 4096];
        loop {
            match stream.read(&mut chunk).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        break;
                    }
                }
            }
        }
    })
    .await;
    let text = String::from_utf8_lossy(&buf).to_string();
    let status = text
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    RawResponse {
        status,
        headers: Vec::new(),
        body: String::new(),
    }
}

pub fn lan_addr(hub: &HubHandle) -> SocketAddr {
    SocketAddr::from((hub.lan_ip, hub.lan_port))
}

pub fn loopback_addr(hub: &HubHandle) -> SocketAddr {
    SocketAddr::from((Ipv4Addr::LOCALHOST, hub.loopback_port))
}
