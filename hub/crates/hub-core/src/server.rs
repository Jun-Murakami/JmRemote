use crate::protocol::{
    is_allowed_command, parse_bounded_json, validate_normalized, AuthHelloPayload, BinaryHeader,
    CommandInvokePayload, Envelope, ParamGesturePayload, ParamSetPayload, ParamUpdatePayload,
    PluginRegisterPayload, StateUpdatePayload, SubscribePayload, UnsubscribePayload,
    MAX_CLIENT_JSON_BYTES, MAX_PLUGIN_JSON_BYTES,
};
use crate::security::{verify_client_origin, verify_exact_host};
use crate::state::{build_instances_list_text, HubState, OutboundMsg, MAX_CLIENT_QUEUE};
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
        .with_state(state)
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

    // Require plugin.register within 5 seconds
    let first = tokio::time::timeout(Duration::from_secs(5), ws_rx.next()).await;
    let Ok(Some(Ok(Message::Text(first_text)))) = first else {
        writer.abort();
        return;
    };

    let Ok(env) = parse_bounded_json(&first_text, MAX_PLUGIN_JSON_BYTES) else {
        writer.abort();
        return;
    };
    if env.msg_type != "plugin.register" {
        writer.abort();
        return;
    }
    let Ok(reg) = serde_json::from_value::<PluginRegisterPayload>(env.payload) else {
        writer.abort();
        return;
    };
    let instance_id = reg.instance_id.clone();

    let Ok((short_id, hub_id)) = state.register_plugin(reg, out_tx.clone()).await else {
        let _ = out_tx
            .send(OutboundMsg::Text(
                serde_json::to_string(&Envelope::error("AUTH_INVALID", "Registration rejected", None))
                    .unwrap(),
            ))
            .await;
        writer.abort();
        return;
    };

    let ack = Envelope::new(
        "plugin.register.ack",
        json!({
            "instanceId": instance_id,
            "instanceShortId": short_id,
            "hubId": hub_id
        }),
    );
    let _ = out_tx
        .send(OutboundMsg::Text(serde_json::to_string(&ack).unwrap()))
        .await;

    // Main plugin receive loop (15s idle timeout via ping/pong or traffic)
    while let Ok(Some(Ok(msg))) =
        tokio::time::timeout(Duration::from_secs(15), ws_rx.next()).await
    {
        match msg {
            Message::Text(txt) => {
                let Ok(env) = parse_bounded_json(&txt, MAX_PLUGIN_JSON_BYTES) else {
                    continue;
                };
                match env.msg_type.as_str() {
                    "param.update" => {
                        if let Ok(upd) = serde_json::from_value::<ParamUpdatePayload>(env.payload) {
                            state.broadcast_param_update(upd).await;
                        }
                    }
                    "state.update" => {
                        if let Ok(st) = serde_json::from_value::<StateUpdatePayload>(env.payload) {
                            state.broadcast_state_update(st.instance_id, st.patch).await;
                        }
                    }
                    "command.result" => {
                        if let Some(cmd_id) = env.id.clone() {
                            let target_tx = {
                                let mut g = state.inner.write().await;
                                g.pending_commands.remove(&cmd_id).and_then(|cid| {
                                    g.sessions.get(&cid).and_then(|s| s.active_tx.clone())
                                })
                            };
                            if let Some(ctx) = target_tx {
                                let _ = ctx.try_send(OutboundMsg::Text(
                                    serde_json::to_string(&env).unwrap(),
                                ));
                            }
                        }
                    }
                    "sys.ping" => {
                        let pong = Envelope::new("sys.pong", json!({}));
                        let _ = out_tx.try_send(OutboundMsg::Text(
                            serde_json::to_string(&pong).unwrap(),
                        ));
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
    writer.abort();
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
    if !state.acquire_unauth_slot(addr.ip()).await {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }

    ws.max_message_size(MAX_CLIENT_JSON_BYTES)
        .on_upgrade(move |socket| handle_client_socket(socket, state, addr.ip()))
}

async fn handle_client_socket(socket: WebSocket, state: HubState, peer_ip: std::net::IpAddr) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (out_tx, mut out_rx) = mpsc::channel::<OutboundMsg>(MAX_CLIENT_QUEUE);

    let writer = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            if ws_tx.send(msg.into()).await.is_err() {
                break;
            }
        }
    });

    // Must authenticate within 5 seconds
    let auth_res = tokio::time::timeout(Duration::from_secs(5), ws_rx.next()).await;
    let first_text = match auth_res {
        Ok(Some(Ok(Message::Text(t)))) => t,
        _ => {
            state.release_unauth_slot(peer_ip).await;
            writer.abort();
            return;
        }
    };

    let env = match parse_bounded_json(&first_text, MAX_CLIENT_JSON_BYTES) {
        Ok(e) if e.msg_type == "auth.hello" => e,
        _ => {
            state.record_auth_failure(peer_ip).await;
            state.release_unauth_slot(peer_ip).await;
            writer.abort();
            return;
        }
    };
    let Ok(hello) = serde_json::from_value::<AuthHelloPayload>(env.payload) else {
        state.record_auth_failure(peer_ip).await;
        state.release_unauth_slot(peer_ip).await;
        writer.abort();
        return;
    };

    let auth_outcome: Result<(String, String, String), &'static str> =
        if let Some(stoken) = hello.session_token.as_deref().filter(|s| !s.is_empty()) {
            state.authenticate_session(stoken, out_tx.clone()).await
        } else if let Some(ptoken) = hello.pair_token.as_deref().filter(|s| !s.is_empty()) {
            match state.start_pairing(ptoken, &hello.device_name, peer_ip).await {
                Ok((_req_id, approval_code, decision_rx)) => {
                    let pending_msg = Envelope::new(
                        "auth.pending",
                        json!({ "approvalCode": approval_code }),
                    );
                    let _ = out_tx
                        .send(OutboundMsg::Text(
                            serde_json::to_string(&pending_msg).unwrap(),
                        ))
                        .await;
                    match tokio::time::timeout(Duration::from_secs(60), decision_rx).await {
                        Ok(Ok(true)) => {
                            Ok(state
                                .finalize_pairing(&hello.device_name, peer_ip, out_tx.clone())
                                .await)
                        }
                        _ => Err("AUTH_REJECTED"),
                    }
                }
                Err(code) => Err(code),
            }
        } else {
            Err("AUTH_REQUIRED")
        };

    state.release_unauth_slot(peer_ip).await;

    let (client_id, session_token, hub_id) = match auth_outcome {
        Ok(ok) => ok,
        Err(code) => {
            if code == "AUTH_INVALID" {
                state.record_auth_failure(peer_ip).await;
            }
            let _ = out_tx
                .send(OutboundMsg::Text(
                    serde_json::to_string(&Envelope::error(code, "Authentication failed", None))
                        .unwrap(),
                ))
                .await;
            tokio::time::sleep(Duration::from_millis(50)).await;
            writer.abort();
            return;
        }
    };

    // Send auth.ok + current instances.list
    let ok_msg = Envelope::new(
        "auth.ok",
        json!({
            "hubId": hub_id,
            "hubVersion": env!("CARGO_PKG_VERSION"),
            "clientId": client_id,
            "sessionToken": session_token,
            "capabilities": ["ws-v1", "binary-meters"]
        }),
    );
    let _ = out_tx
        .send(OutboundMsg::Text(serde_json::to_string(&ok_msg).unwrap()))
        .await;

    let list_txt = {
        let g = state.inner.read().await;
        build_instances_list_text(&g)
    };
    let _ = out_tx.send(OutboundMsg::Text(list_txt)).await;

    // Authenticated client loop (15s idle timeout; client sends 5s sys.ping)
    while let Ok(Some(Ok(msg))) =
        tokio::time::timeout(Duration::from_secs(15), ws_rx.next()).await
    {
        match msg {
            Message::Text(txt) => {
                let env = match parse_bounded_json(&txt, MAX_CLIENT_JSON_BYTES) {
                    Ok(e) => e,
                    Err(code) => {
                        let _ = out_tx.try_send(OutboundMsg::Text(
                            serde_json::to_string(&Envelope::error(code, "Invalid message", None))
                                .unwrap(),
                        ));
                        continue;
                    }
                };

                {
                    let mut g = state.inner.write().await;
                    if let Some(s) = g.sessions.get_mut(&client_id) {
                        s.last_active = std::time::Instant::now();
                    } else {
                        // Session was revoked
                        break;
                    }
                }

                match env.msg_type.as_str() {
                    "sys.ping" => {
                        let pong = Envelope::new("sys.pong", json!({})).with_id(env.id);
                        let _ = out_tx.try_send(OutboundMsg::Text(
                            serde_json::to_string(&pong).unwrap(),
                        ));
                    }
                    "instance.subscribe" => {
                        if let Ok(sub) = serde_json::from_value::<SubscribePayload>(env.payload) {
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
                                Ok(snap) => {
                                    let _ = out_tx.try_send(OutboundMsg::Text(
                                        serde_json::to_string(&snap).unwrap(),
                                    ));
                                }
                                Err(code) => {
                                    let _ = out_tx.try_send(OutboundMsg::Text(
                                        serde_json::to_string(&Envelope::error(
                                            code,
                                            "Subscribe failed",
                                            env.id,
                                        ))
                                        .unwrap(),
                                    ));
                                }
                            }
                        }
                    }
                    "instance.unsubscribe" => {
                        if let Ok(unsub) = serde_json::from_value::<UnsubscribePayload>(env.payload)
                        {
                            state.handle_unsubscribe(&client_id, &unsub.instance_id).await;
                        }
                    }
                    "param.begin" => {
                        if let Ok(p) = serde_json::from_value::<ParamGesturePayload>(env.payload) {
                            if let Err(code) = state
                                .handle_param_begin(&client_id, &p.instance_id, &p.param_id)
                                .await
                            {
                                let _ = out_tx.try_send(OutboundMsg::Text(
                                    serde_json::to_string(&Envelope::error(
                                        code,
                                        "Gesture begin rejected",
                                        env.id,
                                    ))
                                    .unwrap(),
                                ));
                            }
                        }
                    }
                    "param.set" => {
                        if let Ok(p) = serde_json::from_value::<ParamSetPayload>(env.payload) {
                            if let Some(v) = validate_normalized(p.value) {
                                let _ = state
                                    .handle_param_set(&client_id, &p.instance_id, &p.param_id, v)
                                    .await;
                            }
                        }
                    }
                    "param.end" => {
                        if let Ok(p) = serde_json::from_value::<ParamGesturePayload>(env.payload) {
                            let _ = state
                                .handle_param_end(&client_id, &p.instance_id, &p.param_id)
                                .await;
                        }
                    }
                    "command.invoke" => {
                        if let Ok(cmd) = serde_json::from_value::<CommandInvokePayload>(env.payload)
                        {
                            if !is_allowed_command(&cmd.command) {
                                let _ = out_tx.try_send(OutboundMsg::Text(
                                    serde_json::to_string(&Envelope::error(
                                        "COMMAND_FORBIDDEN",
                                        "Command not allowed",
                                        env.id,
                                    ))
                                    .unwrap(),
                                ));
                                continue;
                            }
                            let plugin_tx = {
                                let mut g = state.inner.write().await;
                                if let Some(ref cid) = env.id {
                                    g.pending_commands.insert(cid.clone(), client_id.clone());
                                }
                                g.plugins.get(&cmd.instance_id).map(|p| p.tx.clone())
                            };
                            if let Some(ptx) = plugin_tx {
                                let fwd = Envelope::new(
                                    "command.invoke",
                                    json!({
                                        "instanceId": cmd.instance_id,
                                        "command": cmd.command,
                                        "args": cmd.args
                                    }),
                                )
                                .with_id(env.id);
                                let _ = ptx.try_send(OutboundMsg::Text(
                                    serde_json::to_string(&fwd).unwrap(),
                                ));
                            }
                        }
                    }
                    _ => {}
                }
            }
            // Reject client -> hub binary frames
            Message::Binary(_) => {
                let _ = out_tx.try_send(OutboundMsg::Text(
                    serde_json::to_string(&Envelope::error(
                        "INVALID_PAYLOAD",
                        "Binary frames from client are not permitted",
                        None,
                    ))
                    .unwrap(),
                ));
                break;
            }
            Message::Ping(_) | Message::Pong(_) => {}
            Message::Close(_) => break,
        }
    }

    state.on_client_disconnected(&client_id).await;
    writer.abort();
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
    let file = WebAssets::get(asset_path).or_else(|| WebAssets::get("index.html"));

    let Some(content) = file else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = mime_guess::from_path(asset_path).first_or_octet_stream();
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
    h.insert(
        header::X_FRAME_OPTIONS,
        HeaderValue::from_static("DENY"),
    );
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
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    if !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let qr_url = state.current_qr_url().await;
    let pending = state.list_pending_approvals().await;
    let clients = state.list_connected_clients().await;
    let instances = {
        let g = state.inner.read().await;
        g.plugins
            .values()
            .map(|p| p.to_public_info())
            .collect::<Vec<_>>()
    };
    let qr_svg = qrcode::QrCode::new(qr_url.as_bytes())
        .map(|code| {
            code.render::<qrcode::render::svg::Color>()
                .min_dimensions(200, 200)
                .build()
        })
        .unwrap_or_default();

    Json(json!({
        "qrUrl": qr_url,
        "qrSvg": qr_svg,
        "pendingApprovals": pending,
        "connectedClients": clients,
        "instances": instances
    }))
    .into_response()
}

async fn admin_rotate_qr_handler(
    State(state): State<HubState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    if !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let url = state.rotate_pair_token().await;
    Json(json!({ "qrUrl": url })).into_response()
}

async fn admin_approve_handler(
    State(state): State<HubState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
) -> Response {
    if !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let ok = state.decide_approval(&id, true).await;
    Json(json!({ "ok": ok })).into_response()
}

async fn admin_reject_handler(
    State(state): State<HubState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
) -> Response {
    if !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let ok = state.decide_approval(&id, false).await;
    Json(json!({ "ok": ok })).into_response()
}

async fn admin_revoke_handler(
    State(state): State<HubState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
) -> Response {
    if !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let ok = state.revoke_client(&id).await;
    Json(json!({ "ok": ok })).into_response()
}

async fn admin_revoke_all_handler(
    State(state): State<HubState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    if !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    state.revoke_all_clients().await;
    Json(json!({ "ok": true })).into_response()
}

async fn admin_page_handler(ConnectInfo(addr): ConnectInfo<SocketAddr>) -> Response {
    if !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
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
