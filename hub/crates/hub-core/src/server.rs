use crate::devices;
use crate::protocol::{
    decode_client_text, decode_plugin_text, encode, parse_bounded_json, AuthChallengePayload,
    AuthOkPayload, AuthPendingPayload, BinaryHeader, ClientToHub, EmptyPayload, ErrorCode,
    HubToClient, HubToPlugin, Inbound, PluginRegisterAckPayload, PluginToHub, SysErrorPayload,
    MAX_CLIENT_JSON_BYTES, MAX_CLIENT_JSON_DEPTH, MAX_PLUGIN_JSON_BYTES,
};
use crate::security::{verify_client_origin, verify_exact_host};
use crate::state::{
    HubState, OutboundMsg, PairSecret, PairingVerdict, RegisteredPlugin, UnauthSlot,
    MAX_CLIENT_QUEUE,
};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use futures_util::stream::SplitSink;
use futures_util::{SinkExt, StreamExt};
use rust_embed::Embed;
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

/// Sends a phone its queued messages and, once it is authenticated
/// ([`OutboundMsg::FollowInstances`]), the plugin list: always the current one, however many
/// changes there were while the previous message was on its way.
async fn write_to_client(
    mut ws_tx: SplitSink<WebSocket, Message>,
    mut out_rx: mpsc::Receiver<OutboundMsg>,
    state: HubState,
) {
    let mut instances = state.instances_changed();
    let mut follows_instances = false;
    loop {
        let frame = tokio::select! {
            queued = out_rx.recv() => match queued {
                Some(OutboundMsg::FollowInstances) => {
                    follows_instances = true;
                    instances.mark_changed();
                    continue;
                }
                Some(msg) => msg.into_frame(),
                None => break,
            },
            Ok(()) = instances.changed(), if follows_instances => {
                Some(Message::Text(state.instances_list_text().await.into()))
            }
        };
        if let Some(frame) = frame {
            if ws_tx.send(frame).await.is_err() {
                break;
            }
        }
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

/// The loopback listener (127.0.0.1) serves exactly one thing: the plugin WebSocket. There is
/// deliberately no HTTP management API here: the Tauri app manages the hub in-process and the
/// development CLI in its terminal, so no browser can reach management functions at all
/// (no DNS-rebinding / CSRF surface).
pub fn build_loopback_router(state: HubState) -> Router {
    Router::new()
        .route("/plugin", get(plugin_ws_handler))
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
            let Some(frame) = msg.into_frame() else {
                continue;
            };
            if ws_tx.send(frame).await.is_err() {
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
    // The id the plugin uses on this connection. The hub lists it under `instance_id`, which is
    // another one when a duplicate of this plugin already has that id.
    let own_id = reg.instance_id.clone();

    let mut stop = state.shutdown_signal();
    // Registering may wait for an old connection to go; a shutdown does not wait for that.
    let registered = tokio::select! {
        _ = stop.wait_for(|stopping| *stopping) => {
            writer.abort();
            return;
        }
        registered = state.register_plugin(*reg, out_tx.clone()) => registered,
    };
    let RegisteredPlugin {
        instance_id,
        short_id,
        hub_id,
    } = match registered {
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
        instance_id: own_id.clone(),
        instance_short_id: short_id,
        hub_id,
    });
    let _ = out_tx.send(OutboundMsg::Text(encode(&ack, None))).await;

    // Main plugin receive loop (15s idle timeout via ping/pong or traffic)
    // Ends on idle timeout, socket close/error, or hub shutdown (closes the connection).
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
                    PluginToHub::ParamUpdate(mut upd) if upd.instance_id == own_id => {
                        upd.instance_id = instance_id.clone();
                        state.broadcast_param_update(upd).await;
                    }
                    PluginToHub::StateUpdate(st) if st.instance_id == own_id => {
                        state
                            .broadcast_state_update(instance_id.clone(), st.patch)
                            .await;
                    }
                    PluginToHub::TrackUpdate(t) if t.instance_id == own_id => {
                        state
                            .update_track(&instance_id, &t.track_name, t.track_color.as_deref())
                            .await;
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

    state.unregister_plugin(short_id).await;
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
    let (ws_tx, mut ws_rx) = socket.split();
    let (out_tx, out_rx) = mpsc::channel::<OutboundMsg>(MAX_CLIENT_QUEUE);
    let writer = tokio::spawn(write_to_client(ws_tx, out_rx, state.clone()));

    let timings = state.timings().await;

    // First message: the challenge a remembered device signs, and the commitment to the nonce
    // the pairing code is derived from (revealed in auth.pending, after the phone's key).
    let challenge = devices::random_32();
    let hub_nonce = devices::random_32();
    let opening = HubToClient::AuthChallenge(AuthChallengePayload {
        challenge: hex::encode(challenge),
        pair_commitment: hex::encode(devices::pair_commitment(&hub_nonce)),
    });
    let _ = out_tx.send(OutboundMsg::Text(encode(&opening, None))).await;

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

    // (client id, session token, hub id, remembered device id)
    type AuthOutcome = Result<(String, String, String, Option<String>), ErrorCode>;
    let auth_outcome: AuthOutcome = if let (Some(device_id), Some(signature)) = (
        hello.device_id.as_deref(),
        hello.device_signature.as_deref(),
    ) {
        // Shapes were checked by decode_client_text.
        match devices::decode_hex_exact::<64>(signature) {
            Some(sig) => state
                .authenticate_device(device_id, &sig, &challenge, peer_ip, out_tx.clone())
                .await
                .map(|(c, t, h, d)| (c, t, h, Some(d))),
            None => Err(ErrorCode::AuthInvalid),
        }
    } else if let Some(stoken) = hello.session_token.as_deref().filter(|s| !s.is_empty()) {
        state
            .authenticate_session(stoken, out_tx.clone())
            .await
            .map(|(c, t, h)| (c, t, h, None))
    } else if let Some(secret) = hello
        .pair_token
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(PairSecret::Token)
        .or(hello.pair_code.as_deref().map(PairSecret::Code))
    {
        let device_key = hello.device_public_key.as_deref();
        match state
            .start_pairing(secret, &hello.device_name, peer_ip, device_key, &hub_nonce)
            .await
        {
            Ok((_req_id, approval_code, decision_rx)) => {
                let pending = HubToClient::AuthPending(AuthPendingPayload {
                    approval_code,
                    hub_nonce: device_key.map(|_| hex::encode(hub_nonce)),
                });
                let _ = out_tx.send(OutboundMsg::Text(encode(&pending, None))).await;
                match tokio::time::timeout(timings.approval_timeout, decision_rx).await {
                    Ok(Ok(PairingVerdict::Approved { remember, replace })) => Ok(state
                        .finalize_pairing(
                            &hello.device_name,
                            peer_ip,
                            out_tx.clone(),
                            device_key.filter(|_| remember),
                            &replace,
                        )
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

    let (client_id, session_token, hub_id, device_id) = match auth_outcome {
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
        device_id,
    });
    let _ = out_tx.send(OutboundMsg::Text(encode(&ok_msg, None))).await;
    let _ = out_tx.send(OutboundMsg::FollowInstances).await;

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
                    ClientToHub::InstancesReorder(order) => {
                        state.reorder_instances(&order.instance_ids).await;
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
    // Bundles under assets/ carry a content hash in their names, so they never change. Every
    // other file (index.html, the manifest, icons) is revalidated on each load: "Add to Home
    // Screen" reads the meta tags of the page Safari shows, and an old copy kept the old
    // status bar style (docs/05).
    let cache = if served_path.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    resp
}
