use crate::protocol::{
    decode_client_text, decode_plugin_text, encode, parse_bounded_json, AuthOkPayload,
    AuthPendingPayload, BinaryHeader, ClientToHub, EmptyPayload, ErrorCode, HubToClient,
    HubToPlugin, Inbound, PluginRegisterAckPayload, PluginToHub, SysErrorPayload,
    MAX_CLIENT_JSON_BYTES, MAX_CLIENT_JSON_DEPTH, MAX_PLUGIN_JSON_BYTES,
};
use crate::security::{verify_client_origin, verify_exact_host};
use crate::state::{
    build_instances_list_text, HubState, OutboundMsg, UnauthSlot, MAX_CLIENT_QUEUE,
};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, Path, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode, Uri};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use rust_embed::Embed;
use serde_json::json;
use std::net::SocketAddr;
use std::time::Duration;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

/// Ends a connection: lets the writer send what is still queued (e.g. a final `sys.error`),
/// then the socket closes. The hub's state no longer holds a sender for this connection at this
/// point, so dropping ours ends the writer once the queue is empty.
async fn finish_writer(out_tx: mpsc::Sender<OutboundMsg>, mut writer: JoinHandle<()>) {
    drop(out_tx);
    if tokio::time::timeout(Duration::from_millis(500), &mut writer)
        .await
        .is_err()
    {
        writer.abort();
    }
}

/// Queues a text frame without waiting (frames are dropped if the peer's queue is full).
fn queue_text(tx: &mpsc::Sender<OutboundMsg>, text: String) {
    let _ = tx.try_send(OutboundMsg::Text(text));
}

/// Best-effort extraction of the envelope id from a frame that failed to decode, so that the
/// error can be correlated by the sender.
fn id_of_client_frame(text: &str) -> Option<String> {
    parse_bounded_json(text, MAX_CLIENT_JSON_BYTES, MAX_CLIENT_JSON_DEPTH)
        .ok()
        .and_then(|e| e.id)
}

#[derive(Embed)]
#[folder = "../../../web/dist"]
struct WebAssets;

pub fn build_loopback_router(state: HubState) -> Router {
    Router::new()
        .route("/plugin", get(plugin_ws_handler))
        .route("/admin", get(admin_page_handler))
        .route("/admin/status", get(admin_status_handler))
        .route("/admin/rotate-qr", post(admin_rotate_qr_handler))
        .route("/admin/approve/{id}", post(admin_approve_handler))
        .route("/admin/reject/{id}", post(admin_reject_handler))
        .route("/admin/revoke/{id}", post(admin_revoke_handler))
        .route("/admin/revoke-all", post(admin_revoke_all_handler))
        .layer(axum::middleware::map_response(loopback_security_headers))
        .with_state(state)
}

/// Responses on the loopback listener (the CLI management page and its API) are never framed
/// (clickjacking on the approve button) or cached (they carry the pair token).
async fn loopback_security_headers(mut res: Response) -> Response {
    let h = res.headers_mut();
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    h.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("frame-ancestors 'none'"),
    );
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// Guards the loopback management page and API (used with the CLI):
/// - loopback peers only;
/// - `Host` must be `127.0.0.1:<port>` or `localhost:<port>`. A hostile site that resolves its
///   own name to 127.0.0.1 (DNS rebinding) sends its own name as Host and is refused;
/// - browsers must not reach it from another site: `Sec-Fetch-Site` (when sent) must be
///   `same-origin` or `none`, and requests that change something must carry no `Origin` or this
///   page's own origin (CSRF on approve / revoke / rotate).
async fn admin_guard(
    state: &HubState,
    headers: &HeaderMap,
    addr: SocketAddr,
    mutating: bool,
) -> Result<(), Response> {
    let forbidden = || StatusCode::FORBIDDEN.into_response();
    if !addr.ip().is_loopback() {
        return Err(forbidden());
    }
    let port = state.inner.read().await.loopback_port;
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let allowed_hosts = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
    let Some(host) = allowed_hosts.iter().find(|h| host.eq_ignore_ascii_case(h)) else {
        return Err(forbidden());
    };
    if let Some(site) = headers.get("sec-fetch-site") {
        let site = site.to_str().unwrap_or("");
        if site != "same-origin" && site != "none" {
            return Err(forbidden());
        }
    }
    if mutating {
        if let Some(origin) = headers.get(header::ORIGIN) {
            let origin = origin.to_str().unwrap_or("");
            if !origin.eq_ignore_ascii_case(&format!("http://{host}")) {
                return Err(forbidden());
            }
        }
    }
    Ok(())
}

pub fn build_lan_router(state: HubState) -> Router {
    Router::new()
        .route("/client", get(client_ws_handler))
        .fallback(get(static_asset_handler))
        .with_state(state)
}

async fn plugin_ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    if !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    // Reject any request with Origin header (blocks browser CSWSH against 127.0.0.1)
    if headers.contains_key(header::ORIGIN) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let expected_host = state.loopback_host().await;
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok());
    if !verify_exact_host(host, &expected_host) {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_message_size(MAX_PLUGIN_JSON_BYTES)
        .on_upgrade(move |socket| handle_plugin_socket(socket, state))
}

async fn handle_plugin_socket(socket: WebSocket, state: HubState) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (out_tx, mut out_rx) = mpsc::channel::<OutboundMsg>(MAX_CLIENT_QUEUE);

    let writer = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            if ws_tx.send(msg.into()).await.is_err() {
                break;
            }
        }
    });

    let timings = state.timings().await;
    // Require plugin.register within the first-message timeout (docs: 5 s)
    let first = tokio::time::timeout(timings.first_message_timeout, ws_rx.next()).await;
    let Ok(Some(Ok(Message::Text(first_text)))) = first else {
        writer.abort();
        return;
    };
    let reg = match decode_plugin_text(&first_text) {
        Ok(Inbound {
            body: PluginToHub::PluginRegister(reg),
            ..
        }) => reg,
        _ => {
            writer.abort();
            return;
        }
    };
    let instance_id = reg.instance_id.clone();

    let (short_id, hub_id) = match state.register_plugin(*reg, out_tx.clone()).await {
        Ok(ok) => ok,
        Err(code) => {
            let err = HubToPlugin::SysError(SysErrorPayload {
                code,
                message: "Registration rejected".into(),
            });
            let _ = out_tx.send(OutboundMsg::Text(encode(&err, None))).await;
            tokio::time::sleep(Duration::from_millis(50)).await;
            writer.abort();
            return;
        }
    };

    let ack = HubToPlugin::PluginRegisterAck(PluginRegisterAckPayload {
        instance_id: instance_id.clone(),
        instance_short_id: short_id,
        hub_id,
    });
    let _ = out_tx.send(OutboundMsg::Text(encode(&ack, None))).await;

    // Main plugin receive loop (15s idle timeout via ping/pong or traffic)
    // Ends on idle timeout, socket close/error, or hub shutdown (closes the connection).
    let mut stop = state.shutdown_signal();
    loop {
        let msg = tokio::select! {
            _ = stop.wait_for(|stopping| *stopping) => break,
            next = tokio::time::timeout(timings.idle_timeout, ws_rx.next()) => match next {
                Ok(Some(Ok(msg))) => msg,
                _ => break,
            },
        };
        match msg {
            Message::Text(txt) => {
                // Invalid or unknown messages from a plugin are ignored (docs/02 §7).
                let Ok(Inbound { id, body }) = decode_plugin_text(&txt) else {
                    continue;
                };
                match body {
                    // A plugin connection may only speak for its own instance.
                    PluginToHub::ParamUpdate(upd) if upd.instance_id == instance_id => {
                        state.broadcast_param_update(upd).await;
                    }
                    PluginToHub::StateUpdate(st) if st.instance_id == instance_id => {
                        state.broadcast_state_update(st.instance_id, st.patch).await;
                    }
                    PluginToHub::CommandResult(result) => {
                        if let Some(hub_command_id) = id {
                            state.route_command_result(&hub_command_id, result).await;
                        }
                    }
                    PluginToHub::SysPing(_) => {
                        let pong = HubToPlugin::SysPong(EmptyPayload {});
                        queue_text(&out_tx, encode(&pong, id.as_deref()));
                    }
                    _ => {}
                }
            }
            Message::Binary(bin) => {
                if let Ok(hdr) = BinaryHeader::parse(&bin) {
                    if hdr.instance_short_id == short_id {
                        state.forward_binary_meter(short_id, bin.to_vec()).await;
                    }
                }
            }
            Message::Ping(_) | Message::Pong(_) => {}
            Message::Close(_) => break,
        }
    }

    state.unregister_plugin(&instance_id).await;
    finish_writer(out_tx, writer).await;
}

async fn client_ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    let (same_subnet, expected_host, expected_origin) = {
        let g = state.inner.read().await;
        (
            g.lan_iface.same_subnet(addr.ip()),
            format!("{}:{}", g.lan_iface.ip, g.lan_port),
            format!("http://{}:{}", g.lan_iface.ip, g.lan_port),
        )
    };
    if !same_subnet {
        return StatusCode::FORBIDDEN.into_response();
    }
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok());
    if !verify_exact_host(host, &expected_host) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    if !verify_client_origin(origin, &expected_origin) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if state.is_ip_blocked(addr.ip()).await {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    let Some(slot) = state.acquire_unauth_slot(addr.ip()).await else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };

    // If the upgrade never completes, the callback (and the slot inside it) is dropped, which
    // releases the slot.
    ws.max_message_size(MAX_CLIENT_JSON_BYTES)
        .on_upgrade(move |socket| handle_client_socket(socket, state, addr.ip(), slot))
}

async fn handle_client_socket(
    socket: WebSocket,
    state: HubState,
    peer_ip: std::net::IpAddr,
    slot: UnauthSlot,
) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (out_tx, mut out_rx) = mpsc::channel::<OutboundMsg>(MAX_CLIENT_QUEUE);

    let writer = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            if ws_tx.send(msg.into()).await.is_err() {
                break;
            }
        }
    });

    let timings = state.timings().await;
    // Must authenticate within the first-message timeout (docs: 5 s)
    let auth_res = tokio::time::timeout(timings.first_message_timeout, ws_rx.next()).await;
    let first_text = match auth_res {
        Ok(Some(Ok(Message::Text(t)))) => t,
        _ => {
            slot.release().await;
            writer.abort();
            return;
        }
    };

    let hello = match decode_client_text(&first_text) {
        Ok(Inbound {
            body: ClientToHub::AuthHello(hello),
            ..
        }) => hello,
        _ => {
            state.record_auth_failure(peer_ip).await;
            slot.release().await;
            writer.abort();
            return;
        }
    };

    let auth_outcome: Result<(String, String, String), ErrorCode> =
        if let Some(stoken) = hello.session_token.as_deref().filter(|s| !s.is_empty()) {
            state.authenticate_session(stoken, out_tx.clone()).await
        } else if let Some(ptoken) = hello.pair_token.as_deref().filter(|s| !s.is_empty()) {
            match state
                .start_pairing(ptoken, &hello.device_name, peer_ip)
                .await
            {
                Ok((_req_id, approval_code, decision_rx)) => {
                    let pending = HubToClient::AuthPending(AuthPendingPayload { approval_code });
                    let _ = out_tx.send(OutboundMsg::Text(encode(&pending, None))).await;
                    match tokio::time::timeout(timings.approval_timeout, decision_rx).await {
                        Ok(Ok(true)) => Ok(state
                            .finalize_pairing(&hello.device_name, peer_ip, out_tx.clone())
                            .await),
                        _ => Err(ErrorCode::AuthRejected),
                    }
                }
                Err(code) => Err(code),
            }
        } else {
            Err(ErrorCode::AuthRequired)
        };

    slot.release().await;

    let (client_id, session_token, hub_id) = match auth_outcome {
        Ok(ok) => ok,
        Err(code) => {
            if code == ErrorCode::AuthInvalid {
                state.record_auth_failure(peer_ip).await;
            }
            let err = HubToClient::error(code, "Authentication failed");
            let _ = out_tx.send(OutboundMsg::Text(encode(&err, None))).await;
            tokio::time::sleep(Duration::from_millis(50)).await;
            writer.abort();
            return;
        }
    };

    // Send auth.ok + current instances.list
    let ok_msg = HubToClient::AuthOk(AuthOkPayload {
        hub_id,
        hub_version: env!("CARGO_PKG_VERSION").to_string(),
        client_id: client_id.clone(),
        session_token,
        capabilities: vec!["ws-v1".into(), "binary-meters".into()],
    });
    let _ = out_tx.send(OutboundMsg::Text(encode(&ok_msg, None))).await;

    let list_txt = {
        let g = state.inner.read().await;
        build_instances_list_text(&g)
    };
    let _ = out_tx.send(OutboundMsg::Text(list_txt)).await;

    // Authenticated client loop (15s idle timeout; client sends 5s sys.ping)
    // Ends on idle timeout, socket close/error, or hub shutdown (closes the connection).
    let mut stop = state.shutdown_signal();
    loop {
        let msg = tokio::select! {
            _ = stop.wait_for(|stopping| *stopping) => break,
            next = tokio::time::timeout(timings.idle_timeout, ws_rx.next()) => match next {
                Ok(Some(Ok(msg))) => msg,
                _ => break,
            },
        };
        match msg {
            Message::Text(txt) => {
                {
                    let mut g = state.inner.write().await;
                    if let Some(s) = g.sessions.get_mut(&client_id) {
                        s.last_active = std::time::Instant::now();
                    } else {
                        // Session was revoked
                        break;
                    }
                }

                let Inbound { id, body } = match decode_client_text(&txt) {
                    Ok(m) => m,
                    Err(e) => {
                        let err = HubToClient::error(e.code(), "Invalid message");
                        let id = id_of_client_frame(&txt);
                        queue_text(&out_tx, encode(&err, id.as_deref()));
                        continue;
                    }
                };
                let reply_error = |code: ErrorCode, message: &str| {
                    queue_text(
                        &out_tx,
                        encode(&HubToClient::error(code, message), id.as_deref()),
                    );
                };

                match body {
                    ClientToHub::SysPing(_) => {
                        let pong = HubToClient::SysPong(EmptyPayload {});
                        queue_text(&out_tx, encode(&pong, id.as_deref()));
                    }
                    ClientToHub::InstanceSubscribe(sub) => {
                        match state
                            .handle_subscribe(
                                &client_id,
                                &sub.instance_id,
                                sub.meters,
                                sub.meter_hz,
                                sub.known_schema_hash.as_deref(),
                            )
                            .await
                        {
                            Ok(snap) => queue_text(&out_tx, encode(&snap, None)),
                            Err(code) => reply_error(code, "Subscribe failed"),
                        }
                    }
                    ClientToHub::InstanceUnsubscribe(unsub) => {
                        state
                            .handle_unsubscribe(&client_id, &unsub.instance_id)
                            .await;
                    }
                    ClientToHub::ParamBegin(p) => {
                        if let Err(code) = state
                            .handle_param_begin(&client_id, &p.instance_id, &p.param_id)
                            .await
                        {
                            reply_error(code, "Gesture begin rejected");
                        }
                    }
                    ClientToHub::ParamSet(p) => {
                        // Range already validated by decode_client_text.
                        let _ = state
                            .handle_param_set(&client_id, &p.instance_id, &p.param_id, p.value)
                            .await;
                    }
                    ClientToHub::ParamEnd(p) => {
                        let _ = state
                            .handle_param_end(&client_id, &p.instance_id, &p.param_id)
                            .await;
                    }
                    ClientToHub::CommandInvoke(cmd) => {
                        // decode_client_text guarantees the whitelist, the args shape and the id.
                        let client_command_id = id.clone().unwrap_or_default();
                        if let Err(code) = state
                            .forward_command(&client_id, &client_command_id, cmd)
                            .await
                        {
                            reply_error(code, "Command target not found");
                        }
                    }
                    // Already authenticated; a repeated hello is ignored.
                    ClientToHub::AuthHello(_) => {}
                }
            }
            // Reject client -> hub binary frames
            Message::Binary(_) => {
                let err = HubToClient::error(
                    ErrorCode::InvalidPayload,
                    "Binary frames from client are not permitted",
                );
                queue_text(&out_tx, encode(&err, None));
                break;
            }
            Message::Ping(_) | Message::Pong(_) => {}
            Message::Close(_) => break,
        }
    }

    state.on_client_disconnected(&client_id).await;
    finish_writer(out_tx, writer).await;
}

async fn static_asset_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    uri: Uri,
) -> Response {
    let (same_subnet, expected_host, lan_ip, lan_port) = {
        let g = state.inner.read().await;
        (
            g.lan_iface.same_subnet(addr.ip()),
            format!("{}:{}", g.lan_iface.ip, g.lan_port),
            g.lan_iface.ip,
            g.lan_port,
        )
    };
    if !same_subnet {
        return StatusCode::FORBIDDEN.into_response();
    }
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok());
    if !verify_exact_host(host, &expected_host) {
        return StatusCode::FORBIDDEN.into_response();
    }

    let raw_path = uri.path().trim_start_matches('/');
    let asset_path = if raw_path.is_empty() {
        "index.html"
    } else {
        raw_path
    };
    // Unknown paths fall back to the app shell (index.html), served as HTML.
    let (served_path, file) = match WebAssets::get(asset_path) {
        Some(f) => (asset_path, Some(f)),
        None => ("index.html", WebAssets::get("index.html")),
    };

    let Some(content) = file else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = mime_guess::from_path(served_path).first_or_octet_stream();
    let csp = format!(
        "default-src 'self'; connect-src 'self' ws://{}:{}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
        lan_ip, lan_port
    );

    let mut resp = Response::new(axum::body::Body::from(content.data.into_owned()));
    let h = resp.headers_mut();
    h.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(mime.as_ref()).unwrap_or(HeaderValue::from_static("text/html")),
    );
    h.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_str(&csp).unwrap(),
    );
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    resp
}

// --- Loopback-only Admin UI & API (for PoV pairing approval & device visibility) ---

async fn admin_status_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    if let Err(denied) = admin_guard(&state, &headers, addr, false).await {
        return denied;
    }
    Json(crate::admin::admin_status(&state).await).into_response()
}

async fn admin_rotate_qr_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    if let Err(denied) = admin_guard(&state, &headers, addr, true).await {
        return denied;
    }
    let url = state.rotate_pair_token().await;
    Json(json!({ "qrUrl": url })).into_response()
}

async fn admin_approve_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
) -> Response {
    if let Err(denied) = admin_guard(&state, &headers, addr, true).await {
        return denied;
    }
    let ok = state.decide_approval(&id, true).await;
    Json(json!({ "ok": ok })).into_response()
}

async fn admin_reject_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
) -> Response {
    if let Err(denied) = admin_guard(&state, &headers, addr, true).await {
        return denied;
    }
    let ok = state.decide_approval(&id, false).await;
    Json(json!({ "ok": ok })).into_response()
}

async fn admin_revoke_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
) -> Response {
    if let Err(denied) = admin_guard(&state, &headers, addr, true).await {
        return denied;
    }
    let ok = state.revoke_client(&id).await;
    Json(json!({ "ok": ok })).into_response()
}

async fn admin_revoke_all_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    if let Err(denied) = admin_guard(&state, &headers, addr, true).await {
        return denied;
    }
    state.revoke_all_clients().await;
    Json(json!({ "ok": true })).into_response()
}

async fn admin_page_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    if let Err(denied) = admin_guard(&state, &headers, addr, false).await {
        return denied;
    }
    Html(ADMIN_HTML).into_response()
}

const ADMIN_HTML: &str = r#"<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>JmRemote Hub — Local Admin</title>
<style>
  body { font-family: system-ui, sans-serif; background: #1a2024; color: #e6eef2; margin: 24px; max-width: 780px; }
  h1, h2 { color: #4fc3f7; margin-top: 24px; }
  .card { background: #252c31; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
  .qr { background: #fff; display: inline-block; padding: 12px; border-radius: 8px; }
  button { background: #4fc3f7; color: #0c1317; border: 0; border-radius: 6px; padding: 8px 14px; font-weight: 600; cursor: pointer; margin-right: 8px; }
  button.danger { background: #ef5350; color: #fff; }
  code { background: #14191c; padding: 2px 6px; border-radius: 4px; word-break: break-all; }
  .notice { font-size: 13px; color: #b0bec5; line-height: 1.6; }
  .row { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid #333c42; }
</style>
</head>
<body>
  <h1>JmRemote Hub（ローカル管理）</h1>
  <div class="card">
    <h2>1. スマホ接続用 QR コード</h2>
    <div id="qr" class="qr"></div>
    <p><code id="qrUrl"></code></p>
    <button onclick="rotateQr()">新しい QR を発行</button>
    <p class="notice">
      ※ ローカル接続のため暗号化（HTTPS）を使っておらず、スマホブラウザに「保護されていない通信」と表示されます。
      インターネットへの送信や音声データの送信は一切行いませんが、信頼できるプライベート Wi-Fi（自宅・スタジオ）でのみご利用ください。
    </p>
  </div>
  <div class="card">
    <h2>2. 承認待ちのスマホ</h2>
    <div id="pending">なし</div>
  </div>
  <div class="card">
    <h2>3. 接続中の端末 <button class="danger" onclick="revokeAll()">全切断</button></h2>
    <div id="clients">なし</div>
  </div>
  <div class="card">
    <h2>4. 接続中のプラグイン</h2>
    <div id="instances">なし</div>
  </div>
<script>
function esc(s) { const d = document.createElement('div'); d.textContent = String(s ?? ''); return d.innerHTML; }
async function refresh() {
  const res = await fetch('/admin/status');
  const d = await res.json();
  document.getElementById('qr').innerHTML = d.qrSvg;
  document.getElementById('qrUrl').textContent = d.qrUrl;
  const pEl = document.getElementById('pending');
  pEl.innerHTML = d.pendingApprovals.length ? d.pendingApprovals.map(p =>
    `<div class="row"><div><b>${esc(p.deviceName)}</b> (${esc(p.peerIp)}) — コード: <code>${esc(p.approvalCode)}</code></div>
     <div><button onclick="decide('${esc(p.requestId)}',true)">許可</button><button class="danger" onclick="decide('${esc(p.requestId)}',false)">拒否</button></div></div>`
  ).join('') : 'なし';
  const cEl = document.getElementById('clients');
  cEl.innerHTML = d.connectedClients.length ? d.connectedClients.map(c =>
    `<div class="row"><div><b>${esc(c.deviceName)}</b> (${esc(c.peerIp)}) [${c.connected ? '接続中' : '待機'}]</div>
     <div><button class="danger" onclick="revoke('${esc(c.clientId)}')">切断</button></div></div>`
  ).join('') : 'なし';
  const iEl = document.getElementById('instances');
  iEl.innerHTML = d.instances.length ? d.instances.map(i =>
    `<div class="row"><div><b>${esc(i.pluginName)}</b> (${esc(i.format)}) — ${esc(i.nickname || i.trackName || i.instanceId)}</div></div>`
  ).join('') : 'なし';
}
async function rotateQr() { await fetch('/admin/rotate-qr', { method: 'POST' }); refresh(); }
async function decide(id, ok) { await fetch(`/admin/${ok ? 'approve' : 'reject'}/${id}`, { method: 'POST' }); refresh(); }
async function revoke(id) { await fetch(`/admin/revoke/${id}`, { method: 'POST' }); refresh(); }
async function revokeAll() { await fetch('/admin/revoke-all', { method: 'POST' }); refresh(); }
refresh();
setInterval(refresh, 1500);
</script>
</body>
</html>
"#;
