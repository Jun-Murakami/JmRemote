use crate::devices::{self, DeviceStore};
use crate::order::InstanceOrder;
use crate::protocol::{
    encode, CommandInvokePayload, CommandResultPayload, ErrorCode, HubParamSetPayload, HubToClient,
    HubToPlugin, InstanceSnapshotPayload, InstancesListPayload, MeterControlPayload, MeterLayout,
    ParamDescriptor, ParamGesturePayload, ParamUpdatePayload, ParamValue, PluginRegisterPayload,
    PublicInstanceInfo, SnapshotParam, StateUpdatePayload, MAX_ID_CHARS, MAX_PRESET_NAME_CHARS,
    MAX_TRACK_NAME_CHARS,
};
use crate::security::{
    ct_eq, generate_approval_code, generate_pair_code, generate_token_256, sanitize_device_name,
    sanitize_preset_name, sanitize_track_name, LanInterface,
};
use axum::extract::ws::Message;
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot, watch, Notify, RwLock};
use uuid::Uuid;

pub const MAX_CLIENT_CONCURRENT_GESTURES: usize = 4;
/// Failed authentications from one IP before it is blocked for `HubTimings::auth_failure_block`.
pub const MAX_AUTH_FAILURES: u32 = 5;
pub const MAX_UNAUTH_CONNECTIONS: usize = 8;
pub const MAX_UNAUTH_PER_IP: usize = 2;
pub const MAX_CLIENT_QUEUE: usize = 128;

/// Timeouts and lifetimes from docs/02-protocol.md and docs/03-security.md. The defaults are the
/// documented values; tests shorten them to exercise expiry without waiting.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HubTimings {
    /// First message on a socket (`auth.hello` / `plugin.register`). Docs: 5 s.
    pub first_message_timeout: Duration,
    /// A connection with no traffic is dropped (both sides ping every 5 s). Docs: 15 s.
    pub idle_timeout: Duration,
    /// How long a registration waits when its instance id is still connected: a plugin that
    /// reconnects gets its id back once its old connection is gone, a duplicate (the DAW copied
    /// the saved id) is registered under an id of its own after this. Docs: 500 ms.
    pub reconnect_grace: Duration,
    /// Lifetime of the QR pair token. Docs: 5 min.
    pub pair_token_ttl: Duration,
    /// How long a pairing waits for the PC-side approval. Docs: 60 s.
    pub approval_timeout: Duration,
    /// A gesture with no `param.set` for this long is ended by the hub. Docs: 10 s.
    pub gesture_idle_timeout: Duration,
    /// A disconnected session expires after this long without activity. Docs: 60 min.
    pub session_idle_ttl: Duration,
    /// Any session expires this long after pairing, connected or not. Docs: 12 h.
    pub session_absolute_ttl: Duration,
    /// Block after `MAX_AUTH_FAILURES` failed authentications from one IP. Docs: 60 s.
    pub auth_failure_block: Duration,
    /// Unanswered `command.invoke` routes are forgotten after this long.
    pub command_result_timeout: Duration,
    /// How often the hub checks the timeouts above.
    pub sweep_interval: Duration,
}

impl Default for HubTimings {
    fn default() -> Self {
        Self {
            first_message_timeout: Duration::from_secs(5),
            idle_timeout: Duration::from_secs(15),
            reconnect_grace: Duration::from_millis(500),
            pair_token_ttl: Duration::from_secs(300),
            approval_timeout: Duration::from_secs(60),
            gesture_idle_timeout: Duration::from_secs(10),
            session_idle_ttl: Duration::from_secs(3600),
            session_absolute_ttl: Duration::from_secs(12 * 3600),
            auth_failure_block: Duration::from_secs(60),
            command_result_timeout: Duration::from_secs(30),
            sweep_interval: Duration::from_secs(2),
        }
    }
}

/// A reserved unauthenticated-connection slot. Released when authentication finishes
/// ([`UnauthSlot::release`]) or, if the connection never gets that far (failed WebSocket
/// upgrade, early close, panic), when the guard is dropped, so slots cannot leak.
pub struct UnauthSlot {
    state: HubState,
    peer_ip: IpAddr,
    held: bool,
}

impl UnauthSlot {
    pub async fn release(mut self) {
        self.held = false;
        self.state.release_unauth_slot(self.peer_ip).await;
    }
}

impl Drop for UnauthSlot {
    fn drop(&mut self) {
        if !self.held {
            return;
        }
        let state = self.state.clone();
        let peer_ip = self.peer_ip;
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            runtime.spawn(async move { state.release_unauth_slot(peer_ip).await });
        }
    }
}

/// (plugin, param id) of a gesture whose last holder went away.
pub type GestureEnd = (PluginLink, String);
/// (plugin, enabled, hz) of a `meter.control` to send.
pub type MeterControl = (PluginLink, bool, u32);

#[derive(Debug, Clone)]
pub enum OutboundMsg {
    Text(String),
    Binary(Vec<u8>),
    /// Sends a Close frame (code 1008 policy violation) with this reason; the peer's close reply
    /// then ends the connection handler.
    Close(String),
    /// Sends nothing itself: from here on the connection gets `instances.list`, now and after
    /// every change (queued once, behind `auth.ok`).
    FollowInstances,
}

impl OutboundMsg {
    /// The WebSocket frame, or `None` for [`OutboundMsg::FollowInstances`].
    pub fn into_frame(self) -> Option<Message> {
        Some(match self {
            OutboundMsg::Text(s) => Message::Text(s.into()),
            OutboundMsg::Binary(b) => Message::Binary(b.into()),
            OutboundMsg::Close(reason) => Message::Close(Some(axum::extract::ws::CloseFrame {
                code: axum::extract::ws::close_code::POLICY,
                reason: reason.into(),
            })),
            OutboundMsg::FollowInstances => return None,
        })
    }
}

/// The way to one plugin connection.
#[derive(Debug, Clone)]
pub struct PluginLink {
    /// The id the plugin registered with. Messages to it carry this one: it differs from the
    /// listed [`PluginEntry::instance_id`] when another plugin already had that id.
    pub own_id: String,
    pub tx: mpsc::Sender<OutboundMsg>,
}

impl PluginLink {
    /// Queues a message without waiting (dropped if the plugin's queue is full).
    fn send(&self, msg: &HubToPlugin, id: Option<&str>) {
        let _ = self.tx.try_send(OutboundMsg::Text(encode(msg, id)));
    }
}

/// What a plugin connection got from [`HubState::register_plugin`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegisteredPlugin {
    /// The id the hub lists it under.
    pub instance_id: String,
    /// Unique per connection; [`HubState::unregister_plugin`] takes it.
    pub short_id: u32,
    pub hub_id: String,
}

pub struct PluginEntry {
    /// The id phones and the hub window know it by; unique among the connected plugins.
    pub instance_id: String,
    pub short_id: u32,
    pub plugin_type: String,
    pub plugin_name: String,
    pub plugin_version: String,
    pub schema_hash: String,
    pub format: String,
    pub track_name: String,
    /// `#rrggbb` or empty.
    pub track_color: String,
    pub nickname: String,
    pub capabilities: Vec<String>,
    pub meter_layout: MeterLayout,
    pub params: Vec<ParamDescriptor>,
    pub state: Value,
    pub link: PluginLink,
    pub meter_subscribers: HashSet<String>,
    pub meter_hz: u32,
}

impl PluginEntry {
    pub fn to_public_info(&self) -> PublicInstanceInfo {
        PublicInstanceInfo {
            instance_id: self.instance_id.clone(),
            instance_short_id: self.short_id,
            plugin_type: self.plugin_type.clone(),
            plugin_name: self.plugin_name.clone(),
            track_name: self.track_name.clone(),
            track_color: self.track_color.clone(),
            preset_name: current_preset_name(&self.plugin_type, &self.state),
            bypassed: bypass_state(&self.params),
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
    /// The remembered device this session belongs to.
    pub device_id: Option<String>,
}

/// A remembered device as the hub window lists it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RememberedDeviceSummary {
    pub device_id: String,
    pub name: String,
    /// Unix seconds.
    pub last_seen_at: u64,
    pub connected: bool,
    pub peer_ip: Option<String>,
}

/// The PC-side answer to a pairing request. `replace`: also forget the older entries the request
/// lists as replaced (only with `remember`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApprovalDecision {
    Reject,
    Approve { remember: bool, replace: bool },
}

/// What a waiting pairing receives: the decision with the entries to forget.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PairingVerdict {
    Rejected,
    Approved {
        remember: bool,
        replace: Vec<String>,
    },
}

/// An older entry a pairing request would replace.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceCandidate {
    pub device_id: String,
    pub name: String,
    /// Unix seconds.
    pub last_seen_at: u64,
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
    /// Set when the session came from (or created) a remembered device.
    pub device_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingApprovalSummary {
    pub request_id: String,
    pub approval_code: String,
    pub device_name: String,
    pub peer_ip: String,
    /// The phone sent a key, so it can be remembered.
    pub can_remember: bool,
    /// Remembered entries that look like this phone before its storage was cleared (same name,
    /// same address, offline, another key): the window offers to replace them.
    pub replaces: Vec<ReplaceCandidate>,
}

pub struct PendingApproval {
    pub request_id: String,
    pub approval_code: String,
    pub device_name: String,
    pub peer_ip: IpAddr,
    pub created_at: Instant,
    pub device_public_key: Option<String>,
    /// Device ids of [`PendingApprovalSummary::replaces`].
    pub replaces: Vec<String>,
    pub decision_tx: oneshot::Sender<PairingVerdict>,
}

#[derive(Debug, Clone)]
pub struct PairTokenState {
    pub token: String,
    /// The same pairing as a code to type in ([`generate_pair_code`]); used up with the token.
    pub code: String,
    pub created_at: Instant,
    pub consumed: bool,
}

/// What a phone pairs with: the QR's token or the typed code (one pairing for both).
#[derive(Debug, Clone, Copy)]
pub enum PairSecret<'a> {
    Token(&'a str),
    Code(&'a str),
}

pub struct PendingCommand {
    pub client_id: String,
    pub client_command_id: String,
    pub created_at: Instant,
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
    pub timings: HubTimings,
    pub hub_id: String,
    pub local_secret: String,
    pub lan_iface: LanInterface,
    pub lan_port: u16,
    pub loopback_port: u16,
    pub auto_approve_for_tests: bool,

    pub next_short_id: u32,
    pub plugins: HashMap<String, PluginEntry>,
    /// Order of the plugin list set by a phone (`instances.reorder`), shared by every phone and
    /// the hub window.
    pub instance_order: InstanceOrder,
    /// Where the order is saved; `None` keeps it in memory only (tests).
    pub instance_order_path: Option<PathBuf>,
    /// Bumped on every order change, so an older save never overwrites a newer one.
    pub instance_order_version: u64,
    /// Devices the user chose to remember (public keys only).
    pub devices: DeviceStore,
    /// Where they are saved; `None` keeps them in memory only (tests).
    pub device_store_path: Option<PathBuf>,
    /// Bumped on every change to `devices` (saves, hub window refresh).
    pub devices_version: u64,
    pub short_id_to_instance: HashMap<u32, String>,

    pub pair_token: PairTokenState,
    pub pending_approvals: HashMap<String, PendingApproval>,
    pub sessions: HashMap<String, ClientSessionRecord>, // client_id -> record

    // (instance_id, param_id) -> GestureEntry
    pub gestures: HashMap<(String, String), GestureEntry>,
    // hub-assigned command id -> origin (for routing command.result back).
    // Client command ids are only unique per client ("cmd-1" from two phones), so the hub forwards
    // command.invoke to the plugin under its own id and maps the result back.
    pub pending_commands: HashMap<String, PendingCommand>,
    pub next_command_seq: u64,

    // unauth connection accounting & rate limits
    pub unauth_total: usize,
    pub unauth_per_ip: HashMap<IpAddr, usize>,
    pub ip_failures: HashMap<IpAddr, IpFailureState>,
}

/// Files the hub keeps between runs; `None` keeps the data in memory for this run (tests).
#[derive(Debug, Clone, Default)]
pub struct HubStorage {
    /// The plugin list order ([`InstanceOrder`]).
    pub instance_order: Option<PathBuf>,
    /// The remembered devices ([`DeviceStore`]).
    pub devices: Option<PathBuf>,
}

#[derive(Clone)]
pub struct HubState {
    pub inner: Arc<RwLock<HubInner>>,
    /// Version of the order last written to disk (saves run on a blocking thread).
    order_saved_version: Arc<std::sync::Mutex<u64>>,
    /// Version of the devices last written to disk.
    devices_saved_version: Arc<std::sync::Mutex<u64>>,
    /// Becomes `true` when the hub shuts down; every connection handler watches it.
    shutdown: Arc<watch::Sender<bool>>,
    /// Notified when a plugin connection ends (registrations waiting for its id).
    plugin_left: Arc<Notify>,
    /// Marked when `instances.list` changes. Lists do not go through the phones' queues: those
    /// drop what does not fit, and the list dropped would be the newest. Each phone's writer
    /// sends the current list when it sees the mark, so many changes in a row become one list
    /// for a slow phone and the last one always arrives.
    instances_changed: Arc<watch::Sender<()>>,
}

impl HubState {
    pub fn new(
        lan_iface: LanInterface,
        lan_port: u16,
        loopback_port: u16,
        auto_approve_for_tests: bool,
        hub_id: Option<String>,
        timings: HubTimings,
        storage: HubStorage,
    ) -> Self {
        let HubStorage {
            instance_order: instance_order_path,
            devices: device_store_path,
        } = storage;
        let hub_id = hub_id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let instance_order = instance_order_path
            .as_deref()
            .map(InstanceOrder::load)
            .unwrap_or_default();
        let devices = device_store_path
            .as_deref()
            .map(DeviceStore::load)
            .unwrap_or_default();
        let local_secret = generate_token_256();
        let pair_token = PairTokenState {
            token: generate_token_256(),
            code: generate_pair_code(),
            created_at: Instant::now(),
            consumed: false,
        };
        Self {
            inner: Arc::new(RwLock::new(HubInner {
                timings,
                hub_id,
                local_secret,
                lan_iface,
                lan_port,
                loopback_port,
                auto_approve_for_tests,
                next_short_id: 1,
                plugins: HashMap::new(),
                instance_order,
                instance_order_path,
                instance_order_version: 0,
                devices,
                device_store_path,
                devices_version: 0,
                short_id_to_instance: HashMap::new(),
                pair_token,
                pending_approvals: HashMap::new(),
                sessions: HashMap::new(),
                gestures: HashMap::new(),
                pending_commands: HashMap::new(),
                next_command_seq: 1,
                unauth_total: 0,
                unauth_per_ip: HashMap::new(),
                ip_failures: HashMap::new(),
            })),
            shutdown: Arc::new(watch::channel(false).0),
            plugin_left: Arc::new(Notify::new()),
            instances_changed: Arc::new(watch::channel(()).0),
            order_saved_version: Arc::new(std::sync::Mutex::new(0)),
            devices_saved_version: Arc::new(std::sync::Mutex::new(0)),
        }
    }

    pub async fn timings(&self) -> HubTimings {
        self.inner.read().await.timings
    }

    /// A receiver that turns `true` when the hub begins shutting down.
    pub fn shutdown_signal(&self) -> watch::Receiver<bool> {
        self.shutdown.subscribe()
    }

    /// Tells every listener and connection handler to stop.
    pub fn begin_shutdown(&self) {
        self.shutdown.send_replace(true);
    }

    /// A receiver that is marked whenever `instances.list` changes.
    pub fn instances_changed(&self) -> watch::Receiver<()> {
        self.instances_changed.subscribe()
    }

    /// The current `instances.list` message.
    pub async fn instances_list_text(&self) -> String {
        build_instances_list_text(&*self.inner.read().await)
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
            code: generate_pair_code(),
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
                can_remember: p.device_public_key.is_some(),
                replaces: p
                    .replaces
                    .iter()
                    .filter_map(|id| g.devices.get(id))
                    .map(|d| ReplaceCandidate {
                        device_id: d.device_id.clone(),
                        name: d.name.clone(),
                        last_seen_at: d.last_seen_at,
                    })
                    .collect(),
            })
            .collect()
    }

    /// Approves (remembering the device when it sent a key) or rejects a pairing request.
    pub async fn decide_approval(&self, request_id: &str, approved: bool) -> bool {
        let decision = if approved {
            ApprovalDecision::Approve {
                remember: true,
                replace: true,
            }
        } else {
            ApprovalDecision::Reject
        };
        self.decide_pairing(request_id, decision).await
    }

    pub async fn decide_pairing(&self, request_id: &str, decision: ApprovalDecision) -> bool {
        let mut g = self.inner.write().await;
        if let Some(pending) = g.pending_approvals.remove(request_id) {
            let verdict = match decision {
                ApprovalDecision::Reject => PairingVerdict::Rejected,
                ApprovalDecision::Approve { remember, replace } => PairingVerdict::Approved {
                    remember,
                    replace: if remember && replace {
                        pending.replaces
                    } else {
                        Vec::new()
                    },
                },
            };
            let _ = pending.decision_tx.send(verdict);
            true
        } else {
            false
        }
    }

    /// Remembered devices, most recently seen first.
    pub async fn list_remembered_devices(&self) -> Vec<RememberedDeviceSummary> {
        let g = self.inner.read().await;
        let mut list: Vec<RememberedDeviceSummary> = g
            .devices
            .devices()
            .iter()
            .map(|d| {
                let live = g.sessions.values().find(|s| {
                    s.device_id.as_deref() == Some(d.device_id.as_str()) && s.active_tx.is_some()
                });
                RememberedDeviceSummary {
                    device_id: d.device_id.clone(),
                    name: d.name.clone(),
                    last_seen_at: d.last_seen_at,
                    connected: live.is_some(),
                    peer_ip: live.map(|s| s.peer_ip.to_string()),
                }
            })
            .collect();
        list.sort_by(|a, b| b.last_seen_at.cmp(&a.last_seen_at));
        list
    }

    /// Forgets a remembered device: it can no longer reconnect, and its sessions end now.
    pub async fn forget_device(&self, device_id: &str) -> bool {
        let session_ids: Vec<String> = {
            let mut g = self.inner.write().await;
            if !g.devices.forget(device_id) {
                return false;
            }
            g.devices_version += 1;
            g.sessions
                .values()
                .filter(|s| s.device_id.as_deref() == Some(device_id))
                .map(|s| s.client_id.clone())
                .collect()
        };
        // AUTH_INVALID: its credential no longer works (the phone drops its key and asks for
        // the QR code), unlike a plain disconnect (AUTH_REJECTED).
        for id in session_ids {
            self.end_session(
                &id,
                ErrorCode::AuthInvalid,
                "This device was forgotten on the PC",
            )
            .await;
        }
        self.persist_devices().await;
        true
    }

    /// Writes the remembered devices to disk (when a path is set) on a blocking thread; an older
    /// snapshot never overwrites a newer one.
    async fn persist_devices(&self) {
        let save = {
            let g = self.inner.read().await;
            g.device_store_path
                .clone()
                .map(|path| (path, g.devices.clone(), g.devices_version))
        };
        let Some((path, store, version)) = save else {
            return;
        };
        let saved = self.devices_saved_version.clone();
        let _ = tokio::task::spawn_blocking(move || {
            let mut last = saved.lock().unwrap_or_else(|e| e.into_inner());
            if version <= *last {
                return;
            }
            match store.save(&path) {
                Ok(()) => *last = version,
                Err(e) => tracing::warn!("could not save remembered devices: {e}"),
            }
        })
        .await;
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
                device_id: s.device_id.clone(),
            })
            .collect()
    }

    pub async fn revoke_client(&self, client_id: &str) -> bool {
        self.end_session(
            client_id,
            ErrorCode::AuthRejected,
            "Disconnected from the PC",
        )
        .await
    }

    /// Ends a session: tells a connected phone why (`code`), closes its connection, and releases
    /// its gestures and meter subscriptions.
    async fn end_session(&self, client_id: &str, code: ErrorCode, message: &str) -> bool {
        let (removed, plugin_ends, meter_stops) = {
            let mut g = self.inner.write().await;
            let Some(rec) = g.sessions.remove(client_id) else {
                return false;
            };
            // Tell the phone why (the web app returns to the pairing screen on AUTH_REJECTED),
            // then close its connection right away instead of at its next message.
            if let Some(tx) = rec.active_tx {
                let notice = encode(&HubToClient::error(code, message), None);
                let _ = tx.try_send(OutboundMsg::Text(notice));
                let _ = tx.try_send(OutboundMsg::Close("revoked".into()));
            }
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

    /// Reserves one of the unauthenticated-connection slots (docs/03: 8 in total, 2 per IP).
    pub async fn acquire_unauth_slot(&self, peer_ip: IpAddr) -> Option<UnauthSlot> {
        let mut g = self.inner.write().await;
        if g.unauth_total >= MAX_UNAUTH_CONNECTIONS {
            return None;
        }
        let entry = g.unauth_per_ip.entry(peer_ip).or_insert(0);
        if *entry >= MAX_UNAUTH_PER_IP {
            return None;
        }
        *entry += 1;
        g.unauth_total += 1;
        Some(UnauthSlot {
            state: self.clone(),
            peer_ip,
            held: true,
        })
    }

    /// Number of reserved unauthenticated slots (for tests and diagnostics).
    pub async fn unauth_in_use(&self) -> usize {
        self.inner.read().await.unauth_total
    }

    async fn release_unauth_slot(&self, peer_ip: IpAddr) {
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
        let block = g.timings.auth_failure_block;
        let st = g.ip_failures.entry(peer_ip).or_default();
        st.failures += 1;
        if st.failures >= MAX_AUTH_FAILURES {
            st.blocked_until = Some(Instant::now() + block);
            st.failures = 0;
        }
    }

    /// Registers a plugin after validating local_secret.
    ///
    /// The instance id is part of the state the DAW saves, so a duplicated track is a second
    /// live plugin with the same id. A connection that still holds the id is therefore never
    /// replaced: the registration waits up to `HubTimings::reconnect_grace` for it to go (the
    /// same plugin reconnecting; its old socket is closed already and only has to be noticed),
    /// then takes an id of its own ([`duplicate_instance_id`]).
    pub async fn register_plugin(
        &self,
        reg: PluginRegisterPayload,
        tx: mpsc::Sender<OutboundMsg>,
    ) -> Result<RegisteredPlugin, ErrorCode> {
        let mut deadline = None;
        let registered = loop {
            // Created before the check: a connection that ends right after it is not missed.
            let left = self.plugin_left.notified();
            let mut g = self.inner.write().await;
            if !ct_eq(&reg.local_secret, &g.local_secret) {
                return Err(ErrorCode::AuthInvalid);
            }
            let id_in_use = g.plugins.contains_key(&reg.instance_id);
            if id_in_use {
                let now = tokio::time::Instant::now();
                let until = *deadline.get_or_insert(now + g.timings.reconnect_grace);
                if now < until {
                    drop(g);
                    let _ = tokio::time::timeout_at(until, left).await;
                    continue;
                }
            }
            let short_id = g.next_short_id;
            g.next_short_id = g.next_short_id.wrapping_add(1).max(1);
            let instance_id = if id_in_use {
                duplicate_instance_id(&reg.instance_id, |id| g.plugins.contains_key(id))
            } else {
                reg.instance_id.clone()
            };

            let entry = PluginEntry {
                instance_id: instance_id.clone(),
                short_id,
                plugin_type: reg.plugin_type,
                plugin_name: reg.plugin_name,
                plugin_version: reg.plugin_version,
                schema_hash: reg.schema_hash,
                format: reg.format,
                track_name: sanitize_track_name(&reg.track_name, MAX_TRACK_NAME_CHARS),
                track_color: reg.track_color.unwrap_or_default(),
                nickname: reg.nickname,
                capabilities: reg.capabilities,
                meter_layout: reg.meter_layout,
                params: reg.params,
                state: reg.initial_state,
                link: PluginLink {
                    own_id: reg.instance_id,
                    tx,
                },
                meter_subscribers: HashSet::new(),
                meter_hz: 30,
            };
            g.plugins.insert(instance_id.clone(), entry);
            g.short_id_to_instance.insert(short_id, instance_id.clone());
            break RegisteredPlugin {
                instance_id,
                short_id,
                hub_id: g.hub_id.clone(),
            };
        };
        self.instances_changed.send_replace(());
        Ok(registered)
    }

    /// `track.update` from the plugin connection that owns `instance_id`: replaces the track name
    /// and colour and sends every phone a new `instances.list`. Nothing is sent when nothing
    /// changed (hosts repeat the same information).
    pub async fn update_track(
        &self,
        instance_id: &str,
        track_name: &str,
        track_color: Option<&str>,
    ) {
        {
            let mut g = self.inner.write().await;
            let Some(entry) = g.plugins.get_mut(instance_id) else {
                return;
            };
            let name = sanitize_track_name(track_name, MAX_TRACK_NAME_CHARS);
            let color = track_color.unwrap_or_default().to_string();
            if entry.track_name == name && entry.track_color == color {
                return;
            }
            entry.track_name = name;
            entry.track_color = color;
        }
        self.instances_changed.send_replace(());
    }

    /// `instances.reorder` from a phone: applies the order (see [`InstanceOrder::reorder`]),
    /// sends every phone the reordered `instances.list` and saves the order. Nothing happens
    /// when the order is unchanged.
    pub async fn reorder_instances(&self, requested: &[String]) {
        let save = {
            let mut g = self.inner.write().await;
            let connected: Vec<String> = sorted_public_instances(&g)
                .into_iter()
                .map(|i| i.instance_id)
                .collect();
            if !g.instance_order.reorder(requested, &connected) {
                return;
            }
            g.instance_order_version += 1;
            g.instance_order_path
                .clone()
                .map(|path| (path, g.instance_order.clone(), g.instance_order_version))
        };
        self.instances_changed.send_replace(());
        if let Some((path, order, version)) = save {
            let saved = self.order_saved_version.clone();
            let _ = tokio::task::spawn_blocking(move || {
                let mut last = saved.lock().unwrap_or_else(|e| e.into_inner());
                if version <= *last {
                    return;
                }
                match order.save(&path) {
                    Ok(()) => *last = version,
                    Err(e) => tracing::warn!("could not save the plugin order: {e}"),
                }
            })
            .await;
        }
    }

    /// The plugin connection that got `short_id` ended: removes what it registered, and nothing
    /// of another connection.
    pub async fn unregister_plugin(&self, short_id: u32) {
        {
            let mut g = self.inner.write().await;
            let Some(instance_id) = g.short_id_to_instance.remove(&short_id) else {
                return;
            };
            g.plugins.remove(&instance_id);
            g.gestures.retain(|(inst, _), _| *inst != instance_id);
            for sess in g.sessions.values_mut() {
                sess.subscribed_instances.remove(&instance_id);
            }
        }
        self.plugin_left.notify_waiters();
        self.instances_changed.send_replace(());
    }

    /// Authenticates with an existing sessionToken (enforcing 1 concurrent connection + token rotation).
    pub async fn authenticate_session(
        &self,
        token: &str,
        tx: mpsc::Sender<OutboundMsg>,
    ) -> Result<(String, String, String), ErrorCode> {
        let mut g = self.inner.write().await;
        let now = Instant::now();
        let matched_id = g
            .sessions
            .iter()
            .find(|(_, s)| ct_eq(&s.session_token, token))
            .map(|(id, _)| id.clone());

        let Some(client_id) = matched_id else {
            return Err(ErrorCode::AuthInvalid);
        };

        let is_expired = {
            let s = &g.sessions[&client_id];
            now.duration_since(s.last_active) > g.timings.session_idle_ttl
                || now.duration_since(s.created_at) > g.timings.session_absolute_ttl
        };
        if is_expired {
            g.sessions.remove(&client_id);
            return Err(ErrorCode::AuthInvalid);
        }

        // Enforce 1 token = 1 concurrent connection; duplicate triggers immediate revoke of both.
        if g.sessions[&client_id].active_tx.is_some() {
            if let Some(rec) = g.sessions.remove(&client_id) {
                if let Some(old_tx) = rec.active_tx {
                    let err_txt = encode(
                        &HubToClient::error(
                            ErrorCode::SessionConflict,
                            "Duplicate session connection detected; session revoked",
                        ),
                        None,
                    );
                    let _ = old_tx.try_send(OutboundMsg::Text(err_txt));
                }
            }
            return Err(ErrorCode::SessionConflict);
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
    /// With `device_public_key`, the approval code is derived from it and `hub_nonce` (whose
    /// commitment the phone already holds), and the device can be remembered.
    pub async fn start_pairing(
        &self,
        secret: PairSecret<'_>,
        raw_device_name: &str,
        peer_ip: IpAddr,
        device_public_key: Option<&str>,
        hub_nonce: &[u8; 32],
    ) -> Result<(String, String, oneshot::Receiver<PairingVerdict>), ErrorCode> {
        let mut g = self.inner.write().await;
        let matches = match secret {
            PairSecret::Token(t) => ct_eq(&g.pair_token.token, t),
            PairSecret::Code(c) => ct_eq(&g.pair_token.code, c),
        };
        if g.pair_token.consumed
            || Instant::now().duration_since(g.pair_token.created_at) > g.timings.pair_token_ttl
            || !matches
        {
            return Err(ErrorCode::AuthInvalid);
        }
        // Single-use: consume immediately upon verification.
        g.pair_token.consumed = true;

        let device_name = sanitize_device_name(raw_device_name);
        let request_id = Uuid::new_v4().to_string();
        let key_bytes = device_public_key.and_then(devices::decode_hex_exact::<32>);
        let approval_code = match &key_bytes {
            Some(key) => devices::pairing_code(hub_nonce, key),
            None => generate_approval_code(),
        };
        let (tx, rx) = oneshot::channel();

        let replaces: Vec<String> = match &key_bytes {
            Some(key) => {
                let ip = peer_ip.to_string();
                g.devices
                    .replace_candidates(&device_name, &ip, &hex::encode(key))
                    .into_iter()
                    .filter(|d| !device_is_connected(&g, &d.device_id))
                    .map(|d| d.device_id.clone())
                    .collect()
            }
            None => Vec::new(),
        };

        if g.auto_approve_for_tests {
            let _ = tx.send(PairingVerdict::Approved {
                remember: true,
                replace: Vec::new(),
            });
        } else {
            g.pending_approvals.insert(
                request_id.clone(),
                PendingApproval {
                    request_id: request_id.clone(),
                    approval_code: approval_code.clone(),
                    device_name,
                    peer_ip,
                    created_at: Instant::now(),
                    device_public_key: key_bytes.map(hex::encode),
                    replaces,
                    decision_tx: tx,
                },
            );
        }
        Ok((request_id, approval_code, rx))
    }

    /// Creates the session of an approved phone. With `remember_key` (its public key), the device
    /// is remembered and its id returned.
    pub async fn finalize_pairing(
        &self,
        raw_device_name: &str,
        peer_ip: IpAddr,
        tx: mpsc::Sender<OutboundMsg>,
        remember_key: Option<&str>,
        replace: &[String],
    ) -> (String, String, String, Option<String>) {
        let device_name = sanitize_device_name(raw_device_name);
        let (client_id, session_token, hub_id, device_id) = {
            let mut g = self.inner.write().await;
            let device_id = remember_key.map(|key| {
                let id = g.devices.remember(
                    &device_name,
                    key,
                    devices::now_unix(),
                    &peer_ip.to_string(),
                );
                g.devices_version += 1;
                id
            });
            let client_id = format!("client-{}", &Uuid::new_v4().to_string()[..8]);
            let session_token = generate_token_256();
            let hub_id = g.hub_id.clone();
            let now = Instant::now();
            g.sessions.insert(
                client_id.clone(),
                ClientSessionRecord {
                    client_id: client_id.clone(),
                    session_token: session_token.clone(),
                    device_name: device_name.clone(),
                    peer_ip,
                    created_at: now,
                    last_active: now,
                    active_tx: Some(tx),
                    subscribed_instances: HashSet::new(),
                    device_id: device_id.clone(),
                },
            );
            (client_id, session_token, hub_id, device_id)
        };
        if let Some(new_id) = &device_id {
            // The PC chose to replace this phone's older entries: forget those still offline.
            for old in replace.iter().filter(|old| *old != new_id) {
                let connected = device_is_connected(&*self.inner.read().await, old);
                if !connected {
                    self.forget_device(old).await;
                }
            }
            self.persist_devices().await;
        }
        (client_id, session_token, hub_id, device_id)
    }

    /// A remembered device reconnecting: checks its signature over this connection's challenge
    /// and opens a new session (ending any older session of the same device, e.g. a reloaded
    /// page whose old socket has not timed out yet).
    pub async fn authenticate_device(
        &self,
        device_id: &str,
        signature: &[u8; 64],
        challenge: &[u8; 32],
        peer_ip: IpAddr,
        tx: mpsc::Sender<OutboundMsg>,
    ) -> Result<(String, String, String, String), ErrorCode> {
        let old_sessions: Vec<String> = {
            let mut g = self.inner.write().await;
            if g.devices.expire(devices::now_unix()) {
                g.devices_version += 1;
            }
            let Some(device) = g.devices.get(device_id) else {
                return Err(ErrorCode::AuthInvalid);
            };
            let Some(public_key) = device.public_key_bytes() else {
                return Err(ErrorCode::AuthInvalid);
            };
            if !devices::verify_device_signature(
                &public_key,
                &g.hub_id,
                device_id,
                challenge,
                signature,
            ) {
                return Err(ErrorCode::AuthInvalid);
            }
            g.sessions
                .values()
                .filter(|s| s.device_id.as_deref() == Some(device_id))
                .map(|s| s.client_id.clone())
                .collect()
        };
        for id in old_sessions {
            self.end_session(
                &id,
                ErrorCode::SessionConflict,
                "This device connected again; this connection was closed",
            )
            .await;
        }
        let out = {
            let mut g = self.inner.write().await;
            // Forgotten while the old sessions were being closed.
            let Some(device) = g.devices.get(device_id).cloned() else {
                return Err(ErrorCode::AuthInvalid);
            };
            g.devices
                .touch(device_id, devices::now_unix(), &peer_ip.to_string());
            g.devices_version += 1;
            let client_id = format!("client-{}", &Uuid::new_v4().to_string()[..8]);
            let session_token = generate_token_256();
            let now = Instant::now();
            g.sessions.insert(
                client_id.clone(),
                ClientSessionRecord {
                    client_id: client_id.clone(),
                    session_token: session_token.clone(),
                    device_name: device.name.clone(),
                    peer_ip,
                    created_at: now,
                    last_active: now,
                    active_tx: Some(tx),
                    subscribed_instances: HashSet::new(),
                    device_id: Some(device_id.to_string()),
                },
            );
            (
                client_id,
                session_token,
                g.hub_id.clone(),
                device_id.to_string(),
            )
        };
        self.persist_devices().await;
        Ok(out)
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
    ) -> Result<(), ErrorCode> {
        let forward_to = {
            let mut g = self.inner.write().await;
            let Some(plugin) = g.plugins.get(instance_id) else {
                return Err(ErrorCode::InstanceNotFound);
            };
            let link = plugin.link.clone();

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
                return Err(ErrorCode::RateLimited);
            }

            let entry = g.gestures.entry(key).or_insert_with(|| GestureEntry {
                clients: HashMap::new(),
            });
            let was_empty = entry.clients.is_empty();
            entry.clients.insert(client_id.to_string(), Instant::now());
            was_empty.then_some(link)
        };

        if let Some(link) = forward_to {
            let msg = HubToPlugin::ParamBegin(ParamGesturePayload {
                instance_id: link.own_id.clone(),
                param_id: param_id.to_string(),
            });
            link.send(&msg, None);
        }
        Ok(())
    }

    pub async fn handle_param_set(
        &self,
        client_id: &str,
        instance_id: &str,
        param_id: &str,
        value: f64,
    ) -> Result<(), ErrorCode> {
        let (link, bypass_changed) = {
            let mut g = self.inner.write().await;
            let key = (instance_id.to_string(), param_id.to_string());
            if let Some(entry) = g.gestures.get_mut(&key) {
                if let Some(ts) = entry.clients.get_mut(client_id) {
                    *ts = Instant::now();
                }
            }
            let Some(plugin) = g.plugins.get_mut(instance_id) else {
                return Err(ErrorCode::InstanceNotFound);
            };
            let bypass_before = bypass_state(&plugin.params);
            if let Some(p) = plugin.params.iter_mut().find(|p| p.id == param_id) {
                p.value = value;
            }
            let bypass_changed = bypass_state(&plugin.params) != bypass_before;
            (plugin.link.clone(), bypass_changed)
        };

        let msg = HubToPlugin::ParamSet(HubParamSetPayload {
            instance_id: link.own_id.clone(),
            param_id: param_id.to_string(),
            value,
            origin_client_id: client_id.to_string(),
        });
        link.send(&msg, None);
        if bypass_changed {
            self.instances_changed.send_replace(());
        }
        Ok(())
    }

    /// Reference-counted gesture end: sends param.end to plugin only on 1 -> 0.
    pub async fn handle_param_end(
        &self,
        client_id: &str,
        instance_id: &str,
        param_id: &str,
    ) -> Result<(), ErrorCode> {
        let forward_to = {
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
                g.plugins.get(instance_id).map(|p| p.link.clone())
            } else {
                None
            }
        };

        if let Some(link) = forward_to {
            self.dispatch_gesture_ends(vec![(link, param_id.to_string())])
                .await;
        }
        Ok(())
    }

    /// Periodic sweeper: auto-closes idle gestures (>10s) and expired pending approvals (>60s).
    pub async fn sweep_timeouts(&self) {
        let (plugin_ends, meter_stops, expired_connections) = {
            let mut g = self.inner.write().await;
            let now = Instant::now();
            let t = g.timings;

            // Expire pending approvals
            let expired_approvals: Vec<String> = g
                .pending_approvals
                .iter()
                .filter(|(_, p)| now.duration_since(p.created_at) > t.approval_timeout)
                .map(|(k, _)| k.clone())
                .collect();
            for k in expired_approvals {
                if let Some(p) = g.pending_approvals.remove(&k) {
                    let _ = p.decision_tx.send(PairingVerdict::Rejected);
                }
            }

            // Forget devices unseen for 30 days (saved on the next change).
            if g.devices.expire(devices::now_unix()) {
                g.devices_version += 1;
            }

            // Forget commands the plugin never answered
            g.pending_commands
                .retain(|_, c| now.duration_since(c.created_at) <= t.command_result_timeout);

            // Expire idle gestures
            let mut ends = Vec::new();
            let keys: Vec<(String, String)> = g.gestures.keys().cloned().collect();
            for key in keys {
                let mut became_empty = false;
                if let Some(entry) = g.gestures.get_mut(&key) {
                    entry
                        .clients
                        .retain(|_, ts| now.duration_since(*ts) <= t.gesture_idle_timeout);
                    if entry.clients.is_empty() {
                        became_empty = true;
                    }
                }
                if became_empty {
                    g.gestures.remove(&key);
                    if let Some(plugin) = g.plugins.get(&key.0) {
                        ends.push((plugin.link.clone(), key.1));
                    }
                }
            }

            // Expire sessions (docs/03 §2): any session past the absolute lifetime, connected or
            // not, and disconnected sessions idle past the idle lifetime.
            let expired: Vec<String> = g
                .sessions
                .values()
                .filter(|s| {
                    now.duration_since(s.created_at) > t.session_absolute_ttl
                        || (s.active_tx.is_none()
                            && now.duration_since(s.last_active) > t.session_idle_ttl)
                })
                .map(|s| s.client_id.clone())
                .collect();
            let mut expired_connections = Vec::new();
            let mut stops = Vec::new();
            for client_id in expired {
                if let Some(rec) = g.sessions.remove(&client_id) {
                    if let Some(tx) = rec.active_tx {
                        expired_connections.push(tx);
                    }
                }
                ends.extend(release_client_gestures_locked(&mut g, &client_id));
                stops.extend(release_client_subscriptions_locked(&mut g, &client_id));
            }
            (ends, stops, expired_connections)
        };
        for tx in expired_connections {
            let notice = encode(
                &HubToClient::error(ErrorCode::AuthInvalid, "Session expired"),
                None,
            );
            let _ = tx.try_send(OutboundMsg::Text(notice));
            let _ = tx.try_send(OutboundMsg::Close("session expired".into()));
        }
        self.dispatch_gesture_ends(plugin_ends).await;
        self.dispatch_meter_controls(meter_stops).await;
    }

    pub async fn handle_subscribe(
        &self,
        client_id: &str,
        instance_id: &str,
        meters: bool,
        meter_hz: u32,
        known_schema_hash: Option<&str>,
    ) -> Result<HubToClient, ErrorCode> {
        let clamped_hz = meter_hz.clamp(1, 30);
        let (snapshot, meter_ctrl) = {
            let mut g = self.inner.write().await;
            if let Some(s) = g.sessions.get_mut(client_id) {
                s.subscribed_instances.insert(instance_id.to_string());
            }
            let Some(plugin) = g.plugins.get_mut(instance_id) else {
                return Err(ErrorCode::InstanceNotFound);
            };

            let mut meter_ctrl = None;
            if meters {
                let was_empty = plugin.meter_subscribers.is_empty();
                plugin.meter_subscribers.insert(client_id.to_string());
                plugin.meter_hz = clamped_hz;
                if was_empty {
                    meter_ctrl = Some((plugin.link.clone(), true, clamped_hz));
                }
            }

            let compact = known_schema_hash
                .map(|h| !h.is_empty() && h == plugin.schema_hash)
                .unwrap_or(false);
            let params = plugin
                .params
                .iter()
                .map(|p| {
                    if compact {
                        SnapshotParam::Compact(ParamValue {
                            id: p.id.clone(),
                            value: p.value,
                            display_text: Some(p.display_text.clone()),
                        })
                    } else {
                        SnapshotParam::Full(p.clone())
                    }
                })
                .collect();

            let snapshot = HubToClient::InstanceSnapshot(InstanceSnapshotPayload {
                instance_id: plugin.instance_id.clone(),
                instance_short_id: plugin.short_id,
                schema_hash: plugin.schema_hash.clone(),
                compact,
                meter_layout: plugin.meter_layout.clone(),
                params,
                state: plugin.state.clone(),
            });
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
                    Some((plugin.link.clone(), false, plugin.meter_hz))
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

    /// `param.update` from a plugin: passes it on to the phones that have the plugin open. When it
    /// changes the bypass the list shows, every phone gets a new `instances.list` too.
    pub async fn broadcast_param_update(&self, upd: ParamUpdatePayload) {
        let mut bypass_changed = false;
        let (msg_text, targets) = {
            let mut g = self.inner.write().await;
            if let Some(plugin) = g.plugins.get_mut(&upd.instance_id) {
                let bypass_before = bypass_state(&plugin.params);
                for ch in &upd.changes {
                    if let Some(p) = plugin.params.iter_mut().find(|p| p.id == ch.id) {
                        p.value = ch.value;
                        if let Some(dt) = &ch.display_text {
                            p.display_text = dt.clone();
                        }
                    }
                }
                bypass_changed = bypass_state(&plugin.params) != bypass_before;
            }
            let txt = encode(&HubToClient::ParamUpdate(upd.clone()), None);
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
        if bypass_changed {
            self.instances_changed.send_replace(());
        }
    }

    /// `state.update` from a plugin: merges the patch and passes it on to the phones that have the
    /// plugin open. When it changes the preset the list shows, every phone gets a new
    /// `instances.list` too.
    pub async fn broadcast_state_update(&self, instance_id: String, patch: Value) {
        let mut preset_changed = false;
        let (msg_text, targets) = {
            let mut g = self.inner.write().await;
            if let Some(plugin) = g.plugins.get_mut(&instance_id) {
                let preset_before = current_preset_name(&plugin.plugin_type, &plugin.state);
                if let (Some(base), Some(obj)) = (plugin.state.as_object_mut(), patch.as_object()) {
                    for (k, v) in obj {
                        base.insert(k.clone(), v.clone());
                    }
                } else if patch.is_object() {
                    plugin.state = patch.clone();
                }
                preset_changed =
                    current_preset_name(&plugin.plugin_type, &plugin.state) != preset_before;
            }
            let txt = encode(
                &HubToClient::StateUpdate(StateUpdatePayload {
                    instance_id: instance_id.clone(),
                    patch,
                }),
                None,
            );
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
        if preset_changed {
            self.instances_changed.send_replace(());
        }
    }

    /// Forwards a whitelisted command to the target plugin under a hub-assigned id, remembering
    /// which client (and which of its ids) to answer.
    pub async fn forward_command(
        &self,
        client_id: &str,
        client_command_id: &str,
        mut cmd: CommandInvokePayload,
    ) -> Result<(), ErrorCode> {
        let (link, hub_command_id) = {
            let mut g = self.inner.write().await;
            let Some(plugin) = g.plugins.get(&cmd.instance_id) else {
                return Err(ErrorCode::InstanceNotFound);
            };
            let link = plugin.link.clone();
            let seq = g.next_command_seq;
            g.next_command_seq += 1;
            let hub_command_id = format!("h{seq}");
            g.pending_commands.insert(
                hub_command_id.clone(),
                PendingCommand {
                    client_id: client_id.to_string(),
                    client_command_id: client_command_id.to_string(),
                    created_at: Instant::now(),
                },
            );
            (link, hub_command_id)
        };
        cmd.instance_id = link.own_id.clone();
        link.send(&HubToPlugin::CommandInvoke(cmd), Some(&hub_command_id));
        Ok(())
    }

    /// Delivers a plugin's command.result to the client that invoked the command, under the
    /// client's own command id.
    pub async fn route_command_result(&self, hub_command_id: &str, result: CommandResultPayload) {
        let target = {
            let mut g = self.inner.write().await;
            g.pending_commands.remove(hub_command_id).and_then(|pc| {
                g.sessions
                    .get(&pc.client_id)
                    .and_then(|s| s.active_tx.clone())
                    .map(|tx| (tx, pc.client_command_id))
            })
        };
        if let Some((tx, client_command_id)) = target {
            let msg = HubToClient::CommandResult(result);
            let _ = tx.try_send(OutboundMsg::Text(encode(&msg, Some(&client_command_id))));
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

    async fn dispatch_gesture_ends(&self, ends: Vec<GestureEnd>) {
        for (link, param_id) in ends {
            let msg = HubToPlugin::ParamEnd(ParamGesturePayload {
                instance_id: link.own_id.clone(),
                param_id,
            });
            link.send(&msg, None);
        }
    }

    async fn dispatch_meter_controls(&self, ctrls: Vec<MeterControl>) {
        for (link, enabled, hz) in ctrls {
            let msg = HubToPlugin::MeterControl(MeterControlPayload {
                instance_id: link.own_id.clone(),
                enabled,
                hz: hz.clamp(1, 30),
            });
            link.send(&msg, None);
        }
    }
}

/// The id a second plugin with `id` is listed under while the first is connected: `id#2`, or the
/// lowest number that is free. Derived rather than random, so a project with duplicates gets the
/// same ids each time and the saved list order ([`InstanceOrder`]) still finds them.
fn duplicate_instance_id(id: &str, in_use: impl Fn(&str) -> bool) -> String {
    let mut n = 2u32;
    loop {
        let suffix = format!("#{n}");
        let kept: String = id.chars().take(MAX_ID_CHARS - suffix.len()).collect();
        let candidate = kept + &suffix;
        if !in_use(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// The preset a synth has loaded, for the instance list; empty for every other product. This is
/// the only place where the hub looks into a product's state (`Synth80State` / `Synth81ZState`):
/// Synth81Z keeps one current preset per kind, and its mode says which of them is playing.
fn current_preset_name(plugin_type: &str, state: &Value) -> String {
    let current = &state["current"];
    let name = match plugin_type {
        "synth80" => &current["name"],
        "synth81z" if state["mode"] == "performance" => &current["performance"]["name"],
        "synth81z" => &current["voice"]["name"],
        _ => return String::new(),
    };
    sanitize_preset_name(name.as_str().unwrap_or_default(), MAX_PRESET_NAME_CHARS)
}

/// The parameter a plugin reports its bypass as; the phones show a bypass button for every plugin
/// that has it (docs/04-plugin-integration.md).
const BYPASS_PARAM_ID: &str = "BYPASS";

/// Whether the plugin is bypassed, for the instance list; `None` when it cannot be bypassed from
/// the phone.
fn bypass_state(params: &[ParamDescriptor]) -> Option<bool> {
    params
        .iter()
        .find(|p| p.id == BYPASS_PARAM_ID)
        .map(|p| p.value >= 0.5)
}

/// Whether a remembered device has a live connection.
fn device_is_connected(g: &HubInner, device_id: &str) -> bool {
    g.sessions
        .values()
        .any(|s| s.device_id.as_deref() == Some(device_id) && s.active_tx.is_some())
}

/// The connected instances in list order (the order a phone set, then the connection order).
pub fn sorted_public_instances(g: &HubInner) -> Vec<PublicInstanceInfo> {
    let mut instances: Vec<PublicInstanceInfo> =
        g.plugins.values().map(|p| p.to_public_info()).collect();
    g.instance_order.sort(&mut instances);
    instances
}

pub fn build_instances_list_text(g: &HubInner) -> String {
    let instances = sorted_public_instances(g);
    encode(
        &HubToClient::InstancesList(InstancesListPayload { instances }),
        None,
    )
}

fn release_client_gestures_locked(g: &mut HubInner, client_id: &str) -> Vec<GestureEnd> {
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
                ends.push((plugin.link.clone(), key.1));
            }
        }
    }
    ends
}

fn release_client_subscriptions_locked(g: &mut HubInner, client_id: &str) -> Vec<MeterControl> {
    let mut stops = Vec::new();
    for plugin in g.plugins.values_mut() {
        if plugin.meter_subscribers.remove(client_id) && plugin.meter_subscribers.is_empty() {
            stops.push((plugin.link.clone(), false, plugin.meter_hz));
        }
    }
    stops
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicates_get_the_lowest_free_number() {
        assert_eq!(duplicate_instance_id("a", |_| false), "a#2");
        let used = ["a#2", "a#3", "a#5"];
        assert_eq!(duplicate_instance_id("a", |id| used.contains(&id)), "a#4");
    }

    #[test]
    fn duplicate_ids_stay_within_the_id_length() {
        let longest = "x".repeat(MAX_ID_CHARS);
        let first = duplicate_instance_id(&longest, |_| false);
        assert_eq!(first.chars().count(), MAX_ID_CHARS);
        assert!(first.ends_with("#2"));
        let second = duplicate_instance_id(&longest, |id| id == first);
        assert_eq!(second.chars().count(), MAX_ID_CHARS);
        assert_ne!(first, second);
    }
}
