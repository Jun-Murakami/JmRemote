use crate::protocol::{
    Envelope, MeterLayout, ParamDescriptor, ParamUpdatePayload, PluginRegisterPayload,
};
use crate::security::{
    ct_eq, generate_approval_code, generate_token_256, sanitize_device_name, LanInterface,
};
use axum::extract::ws::Message;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot, RwLock};
use uuid::Uuid;

pub const MAX_CLIENT_CONCURRENT_GESTURES: usize = 4;
pub const GESTURE_IDLE_TIMEOUT: Duration = Duration::from_secs(10);
pub const PAIR_TOKEN_TTL: Duration = Duration::from_secs(300);
pub const APPROVAL_TIMEOUT: Duration = Duration::from_secs(60);
pub const SESSION_IDLE_TTL: Duration = Duration::from_secs(3600);
pub const SESSION_ABSOLUTE_TTL: Duration = Duration::from_secs(12 * 3600);
pub const MAX_UNAUTH_CONNECTIONS: usize = 8;
pub const MAX_UNAUTH_PER_IP: usize = 2;
pub const MAX_PLUGIN_CONNECTIONS: usize = 64;
pub const MAX_CLIENT_QUEUE: usize = 128;

#[derive(Debug, Clone)]
pub enum OutboundMsg {
    Text(String),
    Binary(Vec<u8>),
}

impl From<OutboundMsg> for Message {
    fn from(m: OutboundMsg) -> Self {
        match m {
            OutboundMsg::Text(s) => Message::Text(s.into()),
            OutboundMsg::Binary(b) => Message::Binary(b.into()),
        }
    }
}

pub struct PluginEntry {
    pub instance_id: String,
    pub short_id: u32,
    pub plugin_type: String,
    pub plugin_name: String,
    pub plugin_version: String,
    pub schema_hash: String,
    pub format: String,
    pub track_name: String,
    pub nickname: String,
    pub capabilities: Vec<String>,
    pub meter_layout: MeterLayout,
    pub params: Vec<ParamDescriptor>,
    pub state: Value,
    pub tx: mpsc::Sender<OutboundMsg>,
    pub meter_subscribers: HashSet<String>,
    pub meter_hz: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicInstanceInfo {
    pub instance_id: String,
    pub instance_short_id: u32,
    pub plugin_type: String,
    pub plugin_name: String,
    pub track_name: String,
    pub nickname: String,
    pub format: String,
    pub schema_hash: String,
}

impl PluginEntry {
    pub fn to_public_info(&self) -> PublicInstanceInfo {
        PublicInstanceInfo {
            instance_id: self.instance_id.clone(),
            instance_short_id: self.short_id,
            plugin_type: self.plugin_type.clone(),
            plugin_name: self.plugin_name.clone(),
            track_name: self.track_name.clone(),
            nickname: self.nickname.clone(),
            format: self.format.clone(),
            schema_hash: self.schema_hash.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedClientSummary {
    pub client_id: String,
    pub device_name: String,
    pub peer_ip: String,
    pub connected: bool,
}

pub struct ClientSessionRecord {
    pub client_id: String,
    pub session_token: String,
    pub device_name: String,
    pub peer_ip: IpAddr,
    pub created_at: Instant,
    pub last_active: Instant,
    pub active_tx: Option<mpsc::Sender<OutboundMsg>>,
    pub subscribed_instances: HashSet<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingApprovalSummary {
    pub request_id: String,
    pub approval_code: String,
    pub device_name: String,
    pub peer_ip: String,
}

pub struct PendingApproval {
    pub request_id: String,
    pub approval_code: String,
    pub device_name: String,
    pub peer_ip: IpAddr,
    pub created_at: Instant,
    pub decision_tx: oneshot::Sender<bool>,
}

#[derive(Debug, Clone)]
pub struct PairTokenState {
    pub token: String,
    pub created_at: Instant,
    pub consumed: bool,
}

pub struct GestureEntry {
    pub clients: HashMap<String, Instant>, // client_id -> last update
}

#[derive(Default)]
pub struct IpFailureState {
    pub failures: u32,
    pub blocked_until: Option<Instant>,
}

pub struct HubInner {
    pub hub_id: String,
    pub local_secret: String,
    pub lan_iface: LanInterface,
    pub lan_port: u16,
    pub loopback_port: u16,
    pub auto_approve_for_tests: bool,

    pub next_short_id: u32,
    pub plugins: HashMap<String, PluginEntry>,
    pub short_id_to_instance: HashMap<u32, String>,

    pub pair_token: PairTokenState,
    pub pending_approvals: HashMap<String, PendingApproval>,
    pub sessions: HashMap<String, ClientSessionRecord>, // client_id -> record

    // (instance_id, param_id) -> GestureEntry
    pub gestures: HashMap<(String, String), GestureEntry>,
    // command_id -> client_id (for routing command.result back)
    pub pending_commands: HashMap<String, String>,

    // unauth connection accounting & rate limits
    pub unauth_total: usize,
    pub unauth_per_ip: HashMap<IpAddr, usize>,
    pub ip_failures: HashMap<IpAddr, IpFailureState>,
}

#[derive(Clone)]
pub struct HubState {
    pub inner: Arc<RwLock<HubInner>>,
}

impl HubState {
    pub fn new(
        lan_iface: LanInterface,
        lan_port: u16,
        loopback_port: u16,
        auto_approve_for_tests: bool,
    ) -> Self {
        let hub_id = Uuid::new_v4().to_string();
        let local_secret = generate_token_256();
        let pair_token = PairTokenState {
            token: generate_token_256(),
            created_at: Instant::now(),
            consumed: false,
        };
        Self {
            inner: Arc::new(RwLock::new(HubInner {
                hub_id,
                local_secret,
                lan_iface,
                lan_port,
                loopback_port,
                auto_approve_for_tests,
                next_short_id: 1,
                plugins: HashMap::new(),
                short_id_to_instance: HashMap::new(),
                pair_token,
                pending_approvals: HashMap::new(),
                sessions: HashMap::new(),
                gestures: HashMap::new(),
                pending_commands: HashMap::new(),
                unauth_total: 0,
                unauth_per_ip: HashMap::new(),
                ip_failures: HashMap::new(),
            })),
        }
    }

    pub async fn lan_host(&self) -> String {
        let g = self.inner.read().await;
        format!("{}:{}", g.lan_iface.ip, g.lan_port)
    }

    pub async fn lan_origin(&self) -> String {
        let g = self.inner.read().await;
        format!("http://{}:{}", g.lan_iface.ip, g.lan_port)
    }

    pub async fn loopback_host(&self) -> String {
        let g = self.inner.read().await;
        format!("127.0.0.1:{}", g.loopback_port)
    }

    /// Generates a fresh 256-bit pair token (5-minute TTL, single use) and returns the QR URL.
    pub async fn rotate_pair_token(&self) -> String {
        let mut g = self.inner.write().await;
        g.pair_token = PairTokenState {
            token: generate_token_256(),
            created_at: Instant::now(),
            consumed: false,
        };
        format!(
            "http://{}:{}/#v=1&pair={}&hub={}",
            g.lan_iface.ip, g.lan_port, g.pair_token.token, g.hub_id
        )
    }

    pub async fn current_qr_url(&self) -> String {
        let g = self.inner.read().await;
        format!(
            "http://{}:{}/#v=1&pair={}&hub={}",
            g.lan_iface.ip, g.lan_port, g.pair_token.token, g.hub_id
        )
    }

    pub async fn list_pending_approvals(&self) -> Vec<PendingApprovalSummary> {
        let g = self.inner.read().await;
        g.pending_approvals
            .values()
            .map(|p| PendingApprovalSummary {
                request_id: p.request_id.clone(),
                approval_code: p.approval_code.clone(),
                device_name: p.device_name.clone(),
                peer_ip: p.peer_ip.to_string(),
            })
            .collect()
    }

    pub async fn decide_approval(&self, request_id: &str, approved: bool) -> bool {
        let mut g = self.inner.write().await;
        if let Some(pending) = g.pending_approvals.remove(request_id) {
            let _ = pending.decision_tx.send(approved);
            true
        } else {
            false
        }
    }

    pub async fn list_connected_clients(&self) -> Vec<ConnectedClientSummary> {
        let g = self.inner.read().await;
        g.sessions
            .values()
            .map(|s| ConnectedClientSummary {
                client_id: s.client_id.clone(),
                device_name: s.device_name.clone(),
                peer_ip: s.peer_ip.to_string(),
                connected: s.active_tx.is_some(),
            })
            .collect()
    }

    pub async fn revoke_client(&self, client_id: &str) -> bool {
        let (removed, plugin_ends, meter_stops) = {
            let mut g = self.inner.write().await;
            let Some(rec) = g.sessions.remove(client_id) else {
                return false;
            };
            drop(rec.active_tx);
            let ends = release_client_gestures_locked(&mut g, client_id);
            let stops = release_client_subscriptions_locked(&mut g, client_id);
            (true, ends, stops)
        };
        self.dispatch_gesture_ends(plugin_ends).await;
        self.dispatch_meter_controls(meter_stops).await;
        removed
    }

    pub async fn revoke_all_clients(&self) {
        let ids: Vec<String> = {
            let g = self.inner.read().await;
            g.sessions.keys().cloned().collect()
        };
        for id in ids {
            self.revoke_client(&id).await;
        }
    }

    pub async fn acquire_unauth_slot(&self, peer_ip: IpAddr) -> bool {
        let mut g = self.inner.write().await;
        if g.unauth_total >= MAX_UNAUTH_CONNECTIONS {
            return false;
        }
        let entry = g.unauth_per_ip.entry(peer_ip).or_insert(0);
        if *entry >= MAX_UNAUTH_PER_IP {
            return false;
        }
        *entry += 1;
        g.unauth_total += 1;
        true
    }

    pub async fn release_unauth_slot(&self, peer_ip: IpAddr) {
        let mut g = self.inner.write().await;
        if g.unauth_total > 0 {
            g.unauth_total -= 1;
        }
        if let Some(c) = g.unauth_per_ip.get_mut(&peer_ip) {
            if *c > 1 {
                *c -= 1;
            } else {
                g.unauth_per_ip.remove(&peer_ip);
            }
        }
    }

    pub async fn is_ip_blocked(&self, peer_ip: IpAddr) -> bool {
        let mut g = self.inner.write().await;
        if let Some(st) = g.ip_failures.get_mut(&peer_ip) {
            if let Some(until) = st.blocked_until {
                if Instant::now() < until {
                    return true;
                }
                st.blocked_until = None;
                st.failures = 0;
            }
        }
        false
    }

    pub async fn record_auth_failure(&self, peer_ip: IpAddr) {
        let mut g = self.inner.write().await;
        let st = g.ip_failures.entry(peer_ip).or_default();
        st.failures += 1;
        if st.failures >= 5 {
            st.blocked_until = Some(Instant::now() + Duration::from_secs(60));
            st.failures = 0;
        }
    }

    /// Registers a plugin after validating local_secret.
    pub async fn register_plugin(
        &self,
        reg: PluginRegisterPayload,
        tx: mpsc::Sender<OutboundMsg>,
    ) -> Result<(u32, String), &'static str> {
        let (short_id, hub_id, list_msg, client_txs) = {
            let mut g = self.inner.write().await;
            if !ct_eq(&reg.local_secret, &g.local_secret) {
                return Err("AUTH_INVALID");
            }
            if g.plugins.len() >= MAX_PLUGIN_CONNECTIONS {
                return Err("RATE_LIMITED");
            }
            let short_id = g.next_short_id;
            g.next_short_id = g.next_short_id.wrapping_add(1).max(1);
            let instance_id = reg.instance_id.clone();

            let entry = PluginEntry {
                instance_id: instance_id.clone(),
                short_id,
                plugin_type: reg.plugin_type,
                plugin_name: reg.plugin_name,
                plugin_version: reg.plugin_version,
                schema_hash: reg.schema_hash,
                format: reg.format,
                track_name: reg.track_name,
                nickname: reg.nickname,
                capabilities: reg.capabilities,
                meter_layout: reg.meter_layout,
                params: reg.params,
                state: reg.initial_state,
                tx,
                meter_subscribers: HashSet::new(),
                meter_hz: 30,
            };
            g.plugins.insert(instance_id.clone(), entry);
            g.short_id_to_instance.insert(short_id, instance_id);

            let list_msg = build_instances_list_text(&g);
            let client_txs: Vec<_> = g
                .sessions
                .values()
                .filter_map(|s| s.active_tx.clone())
                .collect();
            (short_id, g.hub_id.clone(), list_msg, client_txs)
        };

        for ctx in client_txs {
            let _ = ctx.try_send(OutboundMsg::Text(list_msg.clone()));
        }
        Ok((short_id, hub_id))
    }

    pub async fn unregister_plugin(&self, instance_id: &str) {
        let (list_msg, client_txs) = {
            let mut g = self.inner.write().await;
            if let Some(removed) = g.plugins.remove(instance_id) {
                g.short_id_to_instance.remove(&removed.short_id);
            }
            g.gestures.retain(|(inst, _), _| inst != instance_id);
            for sess in g.sessions.values_mut() {
                sess.subscribed_instances.remove(instance_id);
            }
            let list_msg = build_instances_list_text(&g);
            let client_txs: Vec<_> = g
                .sessions
                .values()
                .filter_map(|s| s.active_tx.clone())
                .collect();
            (list_msg, client_txs)
        };
        for ctx in client_txs {
            let _ = ctx.try_send(OutboundMsg::Text(list_msg.clone()));
        }
    }

    /// Authenticates with an existing sessionToken (enforcing 1 concurrent connection + token rotation).
    pub async fn authenticate_session(
        &self,
        token: &str,
        tx: mpsc::Sender<OutboundMsg>,
    ) -> Result<(String, String, String), &'static str> {
        let mut g = self.inner.write().await;
        let now = Instant::now();
        let matched_id = g
            .sessions
            .iter()
            .find(|(_, s)| ct_eq(&s.session_token, token))
            .map(|(id, _)| id.clone());

        let Some(client_id) = matched_id else {
            return Err("AUTH_INVALID");
        };

        let is_expired = {
            let s = &g.sessions[&client_id];
            now.duration_since(s.last_active) > SESSION_IDLE_TTL
                || now.duration_since(s.created_at) > SESSION_ABSOLUTE_TTL
        };
        if is_expired {
            g.sessions.remove(&client_id);
            return Err("AUTH_INVALID");
        }

        // Enforce 1 token = 1 concurrent connection; duplicate triggers immediate revoke of both.
        if g.sessions[&client_id].active_tx.is_some() {
            if let Some(rec) = g.sessions.remove(&client_id) {
                if let Some(old_tx) = rec.active_tx {
                    let err_txt = serde_json::to_string(&Envelope::error(
                        "SESSION_CONFLICT",
                        "Duplicate session connection detected; session revoked",
                        None,
                    ))
                    .unwrap_or_default();
                    let _ = old_tx.try_send(OutboundMsg::Text(err_txt));
                }
            }
            return Err("SESSION_CONFLICT");
        }

        // Rotate session token on every reconnect
        let new_token = generate_token_256();
        let hub_id = g.hub_id.clone();
        let s = g.sessions.get_mut(&client_id).unwrap();
        s.session_token = new_token.clone();
        s.last_active = now;
        s.active_tx = Some(tx);
        Ok((client_id, new_token, hub_id))
    }

    /// Starts pairing with pairToken; marks token consumed immediately to prevent MFA fatigue.
    pub async fn start_pairing(
        &self,
        pair_token: &str,
        raw_device_name: &str,
        peer_ip: IpAddr,
    ) -> Result<(String, String, oneshot::Receiver<bool>), &'static str> {
        let mut g = self.inner.write().await;
        if g.pair_token.consumed
            || Instant::now().duration_since(g.pair_token.created_at) > PAIR_TOKEN_TTL
            || !ct_eq(&g.pair_token.token, pair_token)
        {
            return Err("AUTH_INVALID");
        }
        // Single-use: consume immediately upon verification.
        g.pair_token.consumed = true;

        let device_name = sanitize_device_name(raw_device_name);
        let request_id = Uuid::new_v4().to_string();
        let approval_code = generate_approval_code();
        let (tx, rx) = oneshot::channel();

        if g.auto_approve_for_tests {
            let _ = tx.send(true);
        } else {
            g.pending_approvals.insert(
                request_id.clone(),
                PendingApproval {
                    request_id: request_id.clone(),
                    approval_code: approval_code.clone(),
                    device_name,
                    peer_ip,
                    created_at: Instant::now(),
                    decision_tx: tx,
                },
            );
        }
        Ok((request_id, approval_code, rx))
    }

    pub async fn finalize_pairing(
        &self,
        raw_device_name: &str,
        peer_ip: IpAddr,
        tx: mpsc::Sender<OutboundMsg>,
    ) -> (String, String, String) {
        let mut g = self.inner.write().await;
        let client_id = format!("client-{}", &Uuid::new_v4().to_string()[..8]);
        let session_token = generate_token_256();
        let hub_id = g.hub_id.clone();
        let now = Instant::now();
        g.sessions.insert(
            client_id.clone(),
            ClientSessionRecord {
                client_id: client_id.clone(),
                session_token: session_token.clone(),
                device_name: sanitize_device_name(raw_device_name),
                peer_ip,
                created_at: now,
                last_active: now,
                active_tx: Some(tx),
                subscribed_instances: HashSet::new(),
            },
        );
        (client_id, session_token, hub_id)
    }

    pub async fn on_client_disconnected(&self, client_id: &str) {
        let (plugin_ends, meter_stops) = {
            let mut g = self.inner.write().await;
            if let Some(s) = g.sessions.get_mut(client_id) {
                s.active_tx = None;
                s.last_active = Instant::now();
            }
            let ends = release_client_gestures_locked(&mut g, client_id);
            let stops = release_client_subscriptions_locked(&mut g, client_id);
            (ends, stops)
        };
        self.dispatch_gesture_ends(plugin_ends).await;
        self.dispatch_meter_controls(meter_stops).await;
    }

    /// Reference-counted gesture begin: sends param.begin to plugin only on 0 -> 1.
    pub async fn handle_param_begin(
        &self,
        client_id: &str,
        instance_id: &str,
        param_id: &str,
    ) -> Result<(), &'static str> {
        let forward_tx = {
            let mut g = self.inner.write().await;
            let Some(plugin) = g.plugins.get(instance_id) else {
                return Err("INSTANCE_NOT_FOUND");
            };
            let plugin_tx = plugin.tx.clone();

            // Count active gestures for this client
            let client_count = g
                .gestures
                .values()
                .filter(|e| e.clients.contains_key(client_id))
                .count();
            let key = (instance_id.to_string(), param_id.to_string());
            let already_active = g
                .gestures
                .get(&key)
                .map(|e| e.clients.contains_key(client_id))
                .unwrap_or(false);
            if !already_active && client_count >= MAX_CLIENT_CONCURRENT_GESTURES {
                return Err("RATE_LIMITED");
            }

            let entry = g.gestures.entry(key).or_insert_with(|| GestureEntry {
                clients: HashMap::new(),
            });
            let was_empty = entry.clients.is_empty();
            entry.clients.insert(client_id.to_string(), Instant::now());
            if was_empty {
                Some(plugin_tx)
            } else {
                None
            }
        };

        if let Some(tx) = forward_tx {
            let msg = Envelope::new(
                "param.begin",
                json!({ "instanceId": instance_id, "paramId": param_id }),
            );
            let _ = tx.try_send(OutboundMsg::Text(serde_json::to_string(&msg).unwrap()));
        }
        Ok(())
    }

    pub async fn handle_param_set(
        &self,
        client_id: &str,
        instance_id: &str,
        param_id: &str,
        value: f64,
    ) -> Result<(), &'static str> {
        let plugin_tx = {
            let mut g = self.inner.write().await;
            let key = (instance_id.to_string(), param_id.to_string());
            if let Some(entry) = g.gestures.get_mut(&key) {
                if let Some(ts) = entry.clients.get_mut(client_id) {
                    *ts = Instant::now();
                }
            }
            let Some(plugin) = g.plugins.get_mut(instance_id) else {
                return Err("INSTANCE_NOT_FOUND");
            };
            if let Some(p) = plugin.params.iter_mut().find(|p| p.id == param_id) {
                p.value = value;
            }
            plugin.tx.clone()
        };

        let msg = Envelope::new(
            "param.set",
            json!({
                "instanceId": instance_id,
                "paramId": param_id,
                "value": value,
                "originClientId": client_id
            }),
        );
        let _ = plugin_tx.try_send(OutboundMsg::Text(serde_json::to_string(&msg).unwrap()));
        Ok(())
    }

    /// Reference-counted gesture end: sends param.end to plugin only on 1 -> 0.
    pub async fn handle_param_end(
        &self,
        client_id: &str,
        instance_id: &str,
        param_id: &str,
    ) -> Result<(), &'static str> {
        let forward_tx = {
            let mut g = self.inner.write().await;
            let key = (instance_id.to_string(), param_id.to_string());
            let mut became_empty = false;
            if let Some(entry) = g.gestures.get_mut(&key) {
                if entry.clients.remove(client_id).is_some() && entry.clients.is_empty() {
                    became_empty = true;
                }
            }
            if became_empty {
                g.gestures.remove(&key);
                g.plugins.get(instance_id).map(|p| p.tx.clone())
            } else {
                None
            }
        };

        if let Some(tx) = forward_tx {
            let msg = Envelope::new(
                "param.end",
                json!({ "instanceId": instance_id, "paramId": param_id }),
            );
            let _ = tx.try_send(OutboundMsg::Text(serde_json::to_string(&msg).unwrap()));
        }
        Ok(())
    }

    /// Periodic sweeper: auto-closes idle gestures (>10s) and expired pending approvals (>60s).
    pub async fn sweep_timeouts(&self) {
        let plugin_ends = {
            let mut g = self.inner.write().await;
            let now = Instant::now();

            // Expire pending approvals
            let expired_approvals: Vec<String> = g
                .pending_approvals
                .iter()
                .filter(|(_, p)| now.duration_since(p.created_at) > APPROVAL_TIMEOUT)
                .map(|(k, _)| k.clone())
                .collect();
            for k in expired_approvals {
                if let Some(p) = g.pending_approvals.remove(&k) {
                    let _ = p.decision_tx.send(false);
                }
            }

            // Expire idle gestures
            let mut ends = Vec::new();
            let keys: Vec<(String, String)> = g.gestures.keys().cloned().collect();
            for key in keys {
                let mut became_empty = false;
                if let Some(entry) = g.gestures.get_mut(&key) {
                    entry
                        .clients
                        .retain(|_, ts| now.duration_since(*ts) <= GESTURE_IDLE_TIMEOUT);
                    if entry.clients.is_empty() {
                        became_empty = true;
                    }
                }
                if became_empty {
                    g.gestures.remove(&key);
                    if let Some(plugin) = g.plugins.get(&key.0) {
                        ends.push((plugin.tx.clone(), key.0, key.1));
                    }
                }
            }
            ends
        };
        self.dispatch_gesture_ends(plugin_ends).await;
    }

    pub async fn handle_subscribe(
        &self,
        client_id: &str,
        instance_id: &str,
        meters: bool,
        meter_hz: u32,
        known_schema_hash: Option<&str>,
    ) -> Result<Envelope, &'static str> {
        let clamped_hz = meter_hz.clamp(1, 30);
        let (snapshot, meter_ctrl) = {
            let mut g = self.inner.write().await;
            if let Some(s) = g.sessions.get_mut(client_id) {
                s.subscribed_instances.insert(instance_id.to_string());
            }
            let Some(plugin) = g.plugins.get_mut(instance_id) else {
                return Err("INSTANCE_NOT_FOUND");
            };

            let mut meter_ctrl = None;
            if meters {
                let was_empty = plugin.meter_subscribers.is_empty();
                plugin.meter_subscribers.insert(client_id.to_string());
                plugin.meter_hz = clamped_hz;
                if was_empty {
                    meter_ctrl = Some((plugin.tx.clone(), instance_id.to_string(), true, clamped_hz));
                }
            }

            let compact = known_schema_hash
                .map(|h| !h.is_empty() && h == plugin.schema_hash)
                .unwrap_or(false);
            let params_json = if compact {
                Value::Array(
                    plugin
                        .params
                        .iter()
                        .map(|p| {
                            json!({
                                "id": p.id,
                                "value": p.value,
                                "displayText": p.display_text
                            })
                        })
                        .collect(),
                )
            } else {
                serde_json::to_value(&plugin.params).unwrap_or(Value::Array(vec![]))
            };

            let snapshot = Envelope::new(
                "instance.snapshot",
                json!({
                    "instanceId": plugin.instance_id,
                    "instanceShortId": plugin.short_id,
                    "schemaHash": plugin.schema_hash,
                    "compact": compact,
                    "meterLayout": plugin.meter_layout,
                    "params": params_json,
                    "state": plugin.state
                }),
            );
            (snapshot, meter_ctrl)
        };

        if let Some(ctrl) = meter_ctrl {
            self.dispatch_meter_controls(vec![ctrl]).await;
        }
        Ok(snapshot)
    }

    pub async fn handle_unsubscribe(&self, client_id: &str, instance_id: &str) {
        let meter_ctrl = {
            let mut g = self.inner.write().await;
            if let Some(s) = g.sessions.get_mut(client_id) {
                s.subscribed_instances.remove(instance_id);
            }
            if let Some(plugin) = g.plugins.get_mut(instance_id) {
                if plugin.meter_subscribers.remove(client_id) && plugin.meter_subscribers.is_empty()
                {
                    Some((plugin.tx.clone(), instance_id.to_string(), false, 0))
                } else {
                    None
                }
            } else {
                None
            }
        };
        if let Some(ctrl) = meter_ctrl {
            self.dispatch_meter_controls(vec![ctrl]).await;
        }
    }

    pub async fn broadcast_param_update(&self, upd: ParamUpdatePayload) {
        let (msg_text, targets) = {
            let mut g = self.inner.write().await;
            if let Some(plugin) = g.plugins.get_mut(&upd.instance_id) {
                for ch in &upd.changes {
                    if let Some(p) = plugin.params.iter_mut().find(|p| p.id == ch.id) {
                        p.value = ch.value;
                        if let Some(dt) = &ch.display_text {
                            p.display_text = dt.clone();
                        }
                    }
                }
            }
            let env = Envelope::new(
                "param.update",
                json!({
                    "instanceId": upd.instance_id,
                    "originClientId": upd.origin_client_id,
                    "changes": upd.changes.iter().map(|c| json!({
                        "id": c.id,
                        "value": c.value,
                        "displayText": c.display_text
                    })).collect::<Vec<_>>()
                }),
            );
            let txt = serde_json::to_string(&env).unwrap();
            let targets: Vec<_> = g
                .sessions
                .values()
                .filter(|s| s.subscribed_instances.contains(&upd.instance_id))
                .filter_map(|s| s.active_tx.clone())
                .collect();
            (txt, targets)
        };
        for tx in targets {
            let _ = tx.try_send(OutboundMsg::Text(msg_text.clone()));
        }
    }

    pub async fn broadcast_state_update(&self, instance_id: String, patch: Value) {
        let (msg_text, targets) = {
            let mut g = self.inner.write().await;
            if let Some(plugin) = g.plugins.get_mut(&instance_id) {
                if let (Some(base), Some(obj)) = (plugin.state.as_object_mut(), patch.as_object()) {
                    for (k, v) in obj {
                        base.insert(k.clone(), v.clone());
                    }
                } else {
                    plugin.state = patch.clone();
                }
            }
            let env = Envelope::new(
                "state.update",
                json!({
                    "instanceId": instance_id,
                    "patch": patch
                }),
            );
            let txt = serde_json::to_string(&env).unwrap();
            let targets: Vec<_> = g
                .sessions
                .values()
                .filter(|s| s.subscribed_instances.contains(&instance_id))
                .filter_map(|s| s.active_tx.clone())
                .collect();
            (txt, targets)
        };
        for tx in targets {
            let _ = tx.try_send(OutboundMsg::Text(msg_text.clone()));
        }
    }

    pub async fn forward_binary_meter(&self, short_id: u32, frame: Vec<u8>) {
        let targets = {
            let g = self.inner.read().await;
            let Some(instance_id) = g.short_id_to_instance.get(&short_id) else {
                return;
            };
            let Some(plugin) = g.plugins.get(instance_id) else {
                return;
            };
            plugin
                .meter_subscribers
                .iter()
                .filter_map(|cid| g.sessions.get(cid).and_then(|s| s.active_tx.clone()))
                .collect::<Vec<_>>()
        };
        for tx in targets {
            // Drop meter frame gracefully if client queue is full (never block plugin)
            let _ = tx.try_send(OutboundMsg::Binary(frame.clone()));
        }
    }

    async fn dispatch_gesture_ends(&self, ends: Vec<(mpsc::Sender<OutboundMsg>, String, String)>) {
        for (tx, instance_id, param_id) in ends {
            let msg = Envelope::new(
                "param.end",
                json!({ "instanceId": instance_id, "paramId": param_id }),
            );
            let _ = tx.try_send(OutboundMsg::Text(serde_json::to_string(&msg).unwrap()));
        }
    }

    async fn dispatch_meter_controls(
        &self,
        ctrls: Vec<(mpsc::Sender<OutboundMsg>, String, bool, u32)>,
    ) {
        for (tx, instance_id, enabled, hz) in ctrls {
            let msg = Envelope::new(
                "meter.control",
                json!({ "instanceId": instance_id, "enabled": enabled, "hz": hz }),
            );
            let _ = tx.try_send(OutboundMsg::Text(serde_json::to_string(&msg).unwrap()));
        }
    }
}

pub fn build_instances_list_text(g: &HubInner) -> String {
    let list: Vec<PublicInstanceInfo> = g.plugins.values().map(|p| p.to_public_info()).collect();
    let env = Envelope::new("instances.list", json!({ "instances": list }));
    serde_json::to_string(&env).unwrap_or_default()
}

fn release_client_gestures_locked(
    g: &mut HubInner,
    client_id: &str,
) -> Vec<(mpsc::Sender<OutboundMsg>, String, String)> {
    let mut ends = Vec::new();
    let keys: Vec<(String, String)> = g.gestures.keys().cloned().collect();
    for key in keys {
        let mut became_empty = false;
        if let Some(entry) = g.gestures.get_mut(&key) {
            if entry.clients.remove(client_id).is_some() && entry.clients.is_empty() {
                became_empty = true;
            }
        }
        if became_empty {
            g.gestures.remove(&key);
            if let Some(plugin) = g.plugins.get(&key.0) {
                ends.push((plugin.tx.clone(), key.0, key.1));
            }
        }
    }
    ends
}

fn release_client_subscriptions_locked(
    g: &mut HubInner,
    client_id: &str,
) -> Vec<(mpsc::Sender<OutboundMsg>, String, bool, u32)> {
    let mut stops = Vec::new();
    for (inst_id, plugin) in g.plugins.iter_mut() {
        if plugin.meter_subscribers.remove(client_id) && plugin.meter_subscribers.is_empty() {
            stops.push((plugin.tx.clone(), inst_id.clone(), false, 0));
        }
    }
    stops
}
