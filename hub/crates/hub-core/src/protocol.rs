//! Protocol v1 message types.
//!
//! The source of truth is `protocol/schema/messages.schema.json` (ADR-06). The types here mirror
//! its four per-channel unions:
//!
//! | Channel          | Direction       | Rust type      |
//! | ---------------- | --------------- | -------------- |
//! | `/plugin`        | plugin -> hub   | [`PluginToHub`] (decoded with [`decode_plugin_text`]) |
//! | `/plugin`        | hub -> plugin   | [`HubToPlugin`] (encoded with [`encode`]) |
//! | `/client`        | client -> hub   | [`ClientToHub`] (decoded with [`decode_client_text`]) |
//! | `/client`        | hub -> client   | [`HubToClient`] (encoded with [`encode`]) |
//!
//! `tests/protocol_fixtures.rs` checks these types against `protocol/fixtures/`.
//!
//! Receivers are tolerant (unknown fields are ignored, see docs/02-protocol.md §7); senders are
//! strict (optional fields are omitted rather than sent as `null`).

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

pub const PROTOCOL_VERSION: u8 = 1;
pub const MAX_CLIENT_JSON_BYTES: usize = 64 * 1024;
pub const MAX_PLUGIN_JSON_BYTES: usize = 512 * 1024;
/// Nesting limit on `/client` (outermost value = depth 0).
pub const MAX_CLIENT_JSON_DEPTH: usize = 16;
/// Nesting limit on `/plugin`. Plugins embed product state (`initialState`, `patch`) two levels
/// down; the C++ client lets that state nest up to 30 levels, so the hub must accept 32.
pub const MAX_PLUGIN_JSON_DEPTH: usize = 32;
pub const BINARY_MAGIC: [u8; 2] = [0x4A, 0x4D]; // "JM"
pub const BINARY_HEADER_BYTES: usize = 16;
pub const MAX_BINARY_PAYLOAD_BYTES: usize = 4096;
pub const MAX_ID_CHARS: usize = 64;
/// Most parameters one plugin may register (ZeroStrip exposes more than 500).
pub const MAX_PARAMS: usize = 1024;

// ---------------------------------------------------------------------------------------------
// Error codes
// ---------------------------------------------------------------------------------------------

/// `ErrorCode` in the schema.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    AuthRequired,
    AuthInvalid,
    AuthRejected,
    SessionConflict,
    InstanceNotFound,
    CommandForbidden,
    RateLimited,
    InvalidPayload,
}

impl ErrorCode {
    pub const ALL: [ErrorCode; 8] = [
        ErrorCode::AuthRequired,
        ErrorCode::AuthInvalid,
        ErrorCode::AuthRejected,
        ErrorCode::SessionConflict,
        ErrorCode::InstanceNotFound,
        ErrorCode::CommandForbidden,
        ErrorCode::RateLimited,
        ErrorCode::InvalidPayload,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            ErrorCode::AuthRequired => "AUTH_REQUIRED",
            ErrorCode::AuthInvalid => "AUTH_INVALID",
            ErrorCode::AuthRejected => "AUTH_REJECTED",
            ErrorCode::SessionConflict => "SESSION_CONFLICT",
            ErrorCode::InstanceNotFound => "INSTANCE_NOT_FOUND",
            ErrorCode::CommandForbidden => "COMMAND_FORBIDDEN",
            ErrorCode::RateLimited => "RATE_LIMITED",
            ErrorCode::InvalidPayload => "INVALID_PAYLOAD",
        }
    }
}

impl std::fmt::Display for ErrorCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

// ---------------------------------------------------------------------------------------------
// Envelope (wire level)
// ---------------------------------------------------------------------------------------------

/// Untyped envelope as it appears on the wire. Prefer [`encode`] / [`decode_client_text`] /
/// [`decode_plugin_text`]; this stays public for tests and diagnostics.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Envelope {
    pub v: u8,
    #[serde(rename = "type")]
    pub msg_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ts: Option<u64>,
    #[serde(default)]
    pub payload: Value,
}

impl Envelope {
    pub fn new(msg_type: impl Into<String>, payload: Value) -> Self {
        Self {
            v: PROTOCOL_VERSION,
            msg_type: msg_type.into(),
            id: None,
            ts: Some(now_ms()),
            payload,
        }
    }

    pub fn with_id(mut self, id: Option<String>) -> Self {
        self.id = id;
        self
    }
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Parses a text frame into an [`Envelope`], enforcing the byte limit, the nesting limit and the
/// protocol version.
pub fn parse_bounded_json(
    text: &str,
    max_bytes: usize,
    max_depth: usize,
) -> Result<Envelope, ErrorCode> {
    if text.len() > max_bytes {
        return Err(ErrorCode::InvalidPayload);
    }
    let val: Value = serde_json::from_str(text).map_err(|_| ErrorCode::InvalidPayload)?;
    if !check_depth(&val, 0, max_depth) {
        return Err(ErrorCode::InvalidPayload);
    }
    let env: Envelope = serde_json::from_value(val).map_err(|_| ErrorCode::InvalidPayload)?;
    if env.v != PROTOCOL_VERSION {
        return Err(ErrorCode::InvalidPayload);
    }
    if let Some(id) = &env.id {
        if id.is_empty() || id.chars().count() > MAX_ID_CHARS {
            return Err(ErrorCode::InvalidPayload);
        }
    }
    Ok(env)
}

fn check_depth(v: &Value, depth: usize, max_depth: usize) -> bool {
    if depth > max_depth {
        return false;
    }
    match v {
        Value::Array(arr) => arr
            .iter()
            .all(|item| check_depth(item, depth + 1, max_depth)),
        Value::Object(map) => map
            .values()
            .all(|val| check_depth(val, depth + 1, max_depth)),
        _ => true,
    }
}

/// Validates a normalized parameter value (must be finite and within [0.0, 1.0]).
pub fn validate_normalized(v: f64) -> Option<f64> {
    if v.is_finite() && (0.0..=1.0).contains(&v) {
        Some(v)
    } else {
        None
    }
}

// ---------------------------------------------------------------------------------------------
// Typed encode / decode
// ---------------------------------------------------------------------------------------------

/// A decoded inbound message: the envelope `id` plus the typed body.
#[derive(Debug, Clone)]
pub struct Inbound<B> {
    pub id: Option<String>,
    pub body: B,
}

/// Why an inbound text frame was not accepted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DecodeError {
    /// Not JSON, too large, too deep, wrong `v`, or a payload that violates the schema.
    Invalid,
    /// A message type this receiver does not know. Receivers ignore these (docs/02 §7); the hub
    /// answers `/client` with `INVALID_PAYLOAD`.
    UnknownType,
    /// `command.invoke` with a command outside the whitelist.
    CommandForbidden,
}

impl DecodeError {
    pub fn code(self) -> ErrorCode {
        match self {
            DecodeError::Invalid | DecodeError::UnknownType => ErrorCode::InvalidPayload,
            DecodeError::CommandForbidden => ErrorCode::CommandForbidden,
        }
    }
}

/// Serializes a typed body (one of the `*To*` enums) into a protocol text frame.
/// `ts` is always set; `id` is included when given.
pub fn encode<B: Serialize>(body: &B, id: Option<&str>) -> String {
    let value = serde_json::to_value(body).expect("protocol bodies are always serializable");
    let Value::Object(mut tagged) = value else {
        unreachable!("protocol bodies serialize as {{type, payload}}");
    };
    let mut out = Map::new();
    out.insert("v".into(), json!(PROTOCOL_VERSION));
    out.insert("type".into(), tagged.remove("type").unwrap_or(Value::Null));
    if let Some(id) = id {
        out.insert("id".into(), json!(id));
    }
    out.insert("ts".into(), json!(now_ms()));
    out.insert(
        "payload".into(),
        tagged.remove("payload").unwrap_or_else(|| json!({})),
    );
    Value::Object(out).to_string()
}

/// Turns a parsed envelope into a typed body. Shared by the decoders and by the fixture tests.
pub fn body_from_envelope<B: DeserializeOwned>(
    env: &Envelope,
    known_types: &[&str],
) -> Result<B, DecodeError> {
    if !known_types.contains(&env.msg_type.as_str()) {
        return Err(DecodeError::UnknownType);
    }
    let payload = if env.payload.is_null() {
        json!({})
    } else {
        env.payload.clone()
    };
    serde_json::from_value(json!({ "type": env.msg_type, "payload": payload }))
        .map_err(|_| DecodeError::Invalid)
}

/// Decodes and validates a text frame received on `/client`.
pub fn decode_client_text(text: &str) -> Result<Inbound<ClientToHub>, DecodeError> {
    let env = parse_bounded_json(text, MAX_CLIENT_JSON_BYTES, MAX_CLIENT_JSON_DEPTH)
        .map_err(|_| DecodeError::Invalid)?;
    let body: ClientToHub = body_from_envelope(&env, ClientToHub::TYPES)?;
    body.validate(env.id.as_deref())?;
    Ok(Inbound { id: env.id, body })
}

/// Decodes and validates a text frame received on `/plugin`.
pub fn decode_plugin_text(text: &str) -> Result<Inbound<PluginToHub>, DecodeError> {
    let env = parse_bounded_json(text, MAX_PLUGIN_JSON_BYTES, MAX_PLUGIN_JSON_DEPTH)
        .map_err(|_| DecodeError::Invalid)?;
    let body: PluginToHub = body_from_envelope(&env, PluginToHub::TYPES)?;
    body.validate(env.id.as_deref())?;
    Ok(Inbound { id: env.id, body })
}

fn require(cond: bool) -> Result<(), DecodeError> {
    if cond {
        Ok(())
    } else {
        Err(DecodeError::Invalid)
    }
}

fn valid_id(s: &str) -> bool {
    !s.is_empty() && s.chars().count() <= MAX_ID_CHARS
}

/// Longest `trackName` the schema allows (code points).
pub const MAX_TRACK_NAME_CHARS: usize = 128;
pub const MAX_PRESET_NAME_CHARS: usize = 128;

/// `TrackColor`: lower-case `#rrggbb`.
pub fn valid_track_color(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 7
        && b[0] == b'#'
        && b[1..]
            .iter()
            .all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'))
}

fn valid_track(name: &str, color: Option<&str>) -> bool {
    name.chars().count() <= MAX_TRACK_NAME_CHARS && color.is_none_or(valid_track_color)
}

// ---------------------------------------------------------------------------------------------
// Channel unions
// ---------------------------------------------------------------------------------------------

/// `ClientToHubMessage`: what a smartphone may send on `/client`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", content = "payload")]
pub enum ClientToHub {
    #[serde(rename = "auth.hello")]
    AuthHello(AuthHelloPayload),
    #[serde(rename = "sys.ping")]
    SysPing(EmptyPayload),
    #[serde(rename = "instance.subscribe")]
    InstanceSubscribe(SubscribePayload),
    #[serde(rename = "instance.unsubscribe")]
    InstanceUnsubscribe(UnsubscribePayload),
    #[serde(rename = "instances.reorder")]
    InstancesReorder(InstancesReorderPayload),
    #[serde(rename = "param.begin")]
    ParamBegin(ParamGesturePayload),
    #[serde(rename = "param.set")]
    ParamSet(ClientParamSetPayload),
    #[serde(rename = "param.end")]
    ParamEnd(ParamGesturePayload),
    #[serde(rename = "command.invoke")]
    CommandInvoke(CommandInvokePayload),
}

impl ClientToHub {
    pub const TYPES: &'static [&'static str] = &[
        "auth.hello",
        "sys.ping",
        "instance.subscribe",
        "instance.unsubscribe",
        "instances.reorder",
        "param.begin",
        "param.set",
        "param.end",
        "command.invoke",
    ];

    fn validate(&self, id: Option<&str>) -> Result<(), DecodeError> {
        match self {
            ClientToHub::AuthHello(p) => {
                require(p.min_v >= 1 && p.min_v <= p.max_v)?;
                require(p.device_name.chars().count() <= 64)?;
                require(
                    p.device_public_key
                        .as_deref()
                        .is_none_or(|k| crate::devices::decode_hex_exact::<32>(k).is_some()),
                )?;
                require(
                    p.device_id
                        .as_deref()
                        .is_none_or(crate::devices::valid_device_id),
                )?;
                require(
                    p.device_signature
                        .as_deref()
                        .is_none_or(|s| crate::devices::decode_hex_exact::<64>(s).is_some()),
                )?;
                require(
                    p.pair_code
                        .as_deref()
                        .is_none_or(crate::security::valid_pair_code),
                )?;
                // A QR token or a typed code, not both.
                require(!(p.pair_token.is_some() && p.pair_code.is_some()))?;
                // A device id and its signature come together.
                require(p.device_id.is_some() == p.device_signature.is_some())
            }
            ClientToHub::SysPing(_) => Ok(()),
            ClientToHub::InstanceSubscribe(p) => require(valid_id(&p.instance_id)),
            ClientToHub::InstanceUnsubscribe(p) => require(valid_id(&p.instance_id)),
            ClientToHub::InstancesReorder(p) => {
                let ids = &p.instance_ids;
                require(!ids.is_empty() && ids.len() <= MAX_REORDER_IDS)?;
                require(ids.iter().all(|i| valid_id(i)))?;
                let unique: std::collections::HashSet<&str> =
                    ids.iter().map(String::as_str).collect();
                require(unique.len() == ids.len())
            }
            ClientToHub::ParamBegin(p) | ClientToHub::ParamEnd(p) => p.validate(),
            ClientToHub::ParamSet(p) => {
                require(valid_id(&p.instance_id) && valid_id(&p.param_id))?;
                require(validate_normalized(p.value).is_some())
            }
            ClientToHub::CommandInvoke(p) => {
                // id is required: the result is routed back by it.
                require(id.is_some())?;
                p.validate()
            }
        }
    }
}

/// `PluginToHubMessage`: what a plugin may send on `/plugin`.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", content = "payload")]
pub enum PluginToHub {
    #[serde(rename = "plugin.register")]
    PluginRegister(Box<PluginRegisterPayload>),
    #[serde(rename = "param.update")]
    ParamUpdate(ParamUpdatePayload),
    #[serde(rename = "state.update")]
    StateUpdate(StateUpdatePayload),
    #[serde(rename = "track.update")]
    TrackUpdate(TrackUpdatePayload),
    #[serde(rename = "command.result")]
    CommandResult(CommandResultPayload),
    #[serde(rename = "sys.ping")]
    SysPing(EmptyPayload),
}

impl PluginToHub {
    pub const TYPES: &'static [&'static str] = &[
        "plugin.register",
        "param.update",
        "state.update",
        "track.update",
        "command.result",
        "sys.ping",
    ];

    fn validate(&self, id: Option<&str>) -> Result<(), DecodeError> {
        match self {
            PluginToHub::PluginRegister(p) => {
                require(p.min_v >= 1 && p.min_v <= p.max_v)?;
                require(valid_id(&p.instance_id) && !p.plugin_type.is_empty())?;
                require(valid_track(&p.track_name, p.track_color.as_deref()))?;
                require(p.params.len() <= MAX_PARAMS)?;
                for d in &p.params {
                    require(valid_id(&d.id))?;
                    require(validate_normalized(d.value).is_some())?;
                    require(validate_normalized(d.default_norm).is_some())?;
                }
                require(p.initial_state.is_object())
            }
            PluginToHub::ParamUpdate(p) => {
                require(valid_id(&p.instance_id))?;
                require(!p.changes.is_empty() && p.changes.len() <= 512)?;
                for c in &p.changes {
                    require(valid_id(&c.id))?;
                    require(validate_normalized(c.value).is_some())?;
                }
                Ok(())
            }
            PluginToHub::StateUpdate(p) => {
                require(valid_id(&p.instance_id))?;
                require(p.patch.is_object())
            }
            PluginToHub::TrackUpdate(p) => {
                require(valid_id(&p.instance_id))?;
                require(valid_track(&p.track_name, p.track_color.as_deref()))
            }
            PluginToHub::CommandResult(p) => {
                require(id.is_some())?;
                require(p.data.as_ref().is_none_or(Value::is_object))
            }
            PluginToHub::SysPing(_) => Ok(()),
        }
    }
}

/// `HubToPluginMessage`: what the hub sends on `/plugin`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", content = "payload")]
pub enum HubToPlugin {
    #[serde(rename = "plugin.register.ack")]
    PluginRegisterAck(PluginRegisterAckPayload),
    #[serde(rename = "param.begin")]
    ParamBegin(ParamGesturePayload),
    #[serde(rename = "param.set")]
    ParamSet(HubParamSetPayload),
    #[serde(rename = "param.end")]
    ParamEnd(ParamGesturePayload),
    #[serde(rename = "meter.control")]
    MeterControl(MeterControlPayload),
    #[serde(rename = "command.invoke")]
    CommandInvoke(CommandInvokePayload),
    #[serde(rename = "sys.pong")]
    SysPong(EmptyPayload),
    #[serde(rename = "sys.error")]
    SysError(SysErrorPayload),
}

impl HubToPlugin {
    pub const TYPES: &'static [&'static str] = &[
        "plugin.register.ack",
        "param.begin",
        "param.set",
        "param.end",
        "meter.control",
        "command.invoke",
        "sys.pong",
        "sys.error",
    ];
}

/// `HubToClientMessage`: what the hub sends on `/client`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", content = "payload")]
pub enum HubToClient {
    #[serde(rename = "auth.challenge")]
    AuthChallenge(AuthChallengePayload),
    #[serde(rename = "auth.pending")]
    AuthPending(AuthPendingPayload),
    #[serde(rename = "auth.ok")]
    AuthOk(AuthOkPayload),
    #[serde(rename = "sys.error")]
    SysError(SysErrorPayload),
    #[serde(rename = "sys.pong")]
    SysPong(EmptyPayload),
    #[serde(rename = "instances.list")]
    InstancesList(InstancesListPayload),
    #[serde(rename = "instance.snapshot")]
    InstanceSnapshot(InstanceSnapshotPayload),
    #[serde(rename = "param.update")]
    ParamUpdate(ParamUpdatePayload),
    #[serde(rename = "state.update")]
    StateUpdate(StateUpdatePayload),
    #[serde(rename = "command.result")]
    CommandResult(CommandResultPayload),
}

impl HubToClient {
    pub const TYPES: &'static [&'static str] = &[
        "auth.challenge",
        "auth.pending",
        "auth.ok",
        "sys.error",
        "sys.pong",
        "instances.list",
        "instance.snapshot",
        "param.update",
        "state.update",
        "command.result",
    ];

    pub fn error(code: ErrorCode, message: &str) -> Self {
        HubToClient::SysError(SysErrorPayload {
            code,
            message: message.to_string(),
        })
    }
}

// ---------------------------------------------------------------------------------------------
// Shared structures
// ---------------------------------------------------------------------------------------------

/// `EmptyObject`. Extra fields from a newer peer are ignored.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct EmptyPayload {}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamDescriptor {
    pub id: String,
    pub name: String,
    /// `float` | `bool` | `enum`. Kept as a string so that a newer plugin with a new kind can
    /// still register; the web UI falls back to a generic control for unknown kinds.
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_real: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_real: Option<f64>,
    pub default_norm: f64,
    pub value: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub labels: Option<Vec<String>>,
    #[serde(default)]
    pub display_text: String,
}

/// `ParamValue`: id + current value (+ display text).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamValue {
    pub id: String,
    pub value: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_text: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeterLayout {
    #[serde(default)]
    pub level_fields: Vec<String>,
    #[serde(default)]
    pub spectrum_bins: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicInstanceInfo {
    pub instance_id: String,
    pub instance_short_id: u32,
    pub plugin_type: String,
    pub plugin_name: String,
    pub track_name: String,
    /// `#rrggbb`; omitted when the DAW gave no colour.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub track_color: String,
    /// The preset a synth has loaded; omitted for products without presets.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub preset_name: String,
    /// Whether the plugin is bypassed; omitted for plugins without a `BYPASS` parameter.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bypassed: Option<bool>,
    pub nickname: String,
    pub format: String,
    pub schema_hash: String,
}

/// An element of `instance.snapshot.params`: a full descriptor, or only the current value when
/// the client already has the definitions (`compact: true`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum SnapshotParam {
    Full(ParamDescriptor),
    Compact(ParamValue),
}

// ---------------------------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------------------------

fn default_version() -> u32 {
    1
}

fn empty_object() -> Value {
    json!({})
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginRegisterPayload {
    #[serde(default = "default_version")]
    pub min_v: u32,
    #[serde(default = "default_version")]
    pub max_v: u32,
    pub local_secret: String,
    pub instance_id: String,
    pub plugin_type: String,
    pub plugin_name: String,
    #[serde(default)]
    pub plugin_version: String,
    #[serde(default)]
    pub schema_hash: String,
    #[serde(default)]
    pub format: String,
    #[serde(default)]
    pub track_name: String,
    #[serde(default)]
    pub track_color: Option<String>,
    #[serde(default)]
    pub nickname: String,
    #[serde(default)]
    pub capabilities: Vec<String>,
    #[serde(default)]
    pub meter_layout: MeterLayout,
    #[serde(default)]
    pub params: Vec<ParamDescriptor>,
    #[serde(default = "empty_object")]
    pub initial_state: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginRegisterAckPayload {
    pub instance_id: String,
    pub instance_short_id: u32,
    pub hub_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeterControlPayload {
    pub instance_id: String,
    pub enabled: bool,
    pub hz: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamUpdatePayload {
    pub instance_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin_client_id: Option<String>,
    pub changes: Vec<ParamValue>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateUpdatePayload {
    pub instance_id: String,
    pub patch: Value,
}

/// `track.update`: the DAW's track name and colour, replacing what the hub holds. A missing
/// `trackColor` means "no colour".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackUpdatePayload {
    pub instance_id: String,
    pub track_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub track_color: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandResultPayload {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
    /// Forwarded as-is from the plugin (an `ErrorCode` string per the schema).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamGesturePayload {
    pub instance_id: String,
    pub param_id: String,
}

impl ParamGesturePayload {
    fn validate(&self) -> Result<(), DecodeError> {
        require(valid_id(&self.instance_id) && valid_id(&self.param_id))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientParamSetPayload {
    pub instance_id: String,
    pub param_id: String,
    pub value: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubParamSetPayload {
    pub instance_id: String,
    pub param_id: String,
    pub value: f64,
    pub origin_client_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthHelloPayload {
    #[serde(default = "default_version")]
    pub min_v: u32,
    #[serde(default = "default_version")]
    pub max_v: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pair_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_token: Option<String>,
    /// Instead of `pair_token`: the 8-character code the hub window shows under the QR code.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pair_code: Option<String>,
    #[serde(default)]
    pub device_name: String,
    /// With `pair_token`: the phone's Ed25519 public key (hex), to remember the device.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_public_key: Option<String>,
    /// A remembered device reconnecting (with `device_signature`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    /// Ed25519 signature (hex) over [`crate::devices::auth_message`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_signature: Option<String>,
}

/// First message on `/client`: the challenge a remembered device signs, and the commitment to
/// the nonce that the pairing code is derived from.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthChallengePayload {
    pub challenge: String,
    pub pair_commitment: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthPendingPayload {
    pub approval_code: String,
    /// Revealed when the phone sent a public key (its SHA-256 is the commitment).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hub_nonce: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthOkPayload {
    pub hub_id: String,
    pub hub_version: String,
    pub client_id: String,
    pub session_token: String,
    pub capabilities: Vec<String>,
    /// Set when the device is remembered.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SysErrorPayload {
    pub code: ErrorCode,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstancesListPayload {
    pub instances: Vec<PublicInstanceInfo>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscribePayload {
    pub instance_id: String,
    #[serde(default)]
    pub meters: bool,
    /// Clamped to 1..=30 by the hub (tolerant receiver).
    #[serde(default = "default_meter_hz")]
    pub meter_hz: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub known_schema_hash: Option<String>,
}

fn default_meter_hz() -> u32 {
    30
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnsubscribePayload {
    pub instance_id: String,
}

/// Most ids an `instances.reorder` may carry (schema `maxItems`). That many UUIDs stay well below
/// [`MAX_CLIENT_JSON_BYTES`].
pub const MAX_REORDER_IDS: usize = 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstancesReorderPayload {
    pub instance_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceSnapshotPayload {
    pub instance_id: String,
    pub instance_short_id: u32,
    pub schema_hash: String,
    pub compact: bool,
    pub meter_layout: MeterLayout,
    pub params: Vec<SnapshotParam>,
    pub state: Value,
}

// ---------------------------------------------------------------------------------------------
// Commands (whitelist)
// ---------------------------------------------------------------------------------------------

/// `command.invoke` payload. `args` is kept as JSON so the hub can forward it unchanged; it is
/// checked against the per-command shape in [`CommandInvokePayload::validate`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandInvokePayload {
    pub instance_id: String,
    pub command: String,
    #[serde(default = "empty_object")]
    pub args: Value,
}

/// Commands the hub forwards. Must equal the `command` consts in the schema's
/// `CommandInvokePayload.oneOf` (checked by `tests/protocol_fixtures.rs`).
pub const ALLOWED_COMMANDS: &[&str] = &[
    "ui.identify",
    "param.parseText",
    "mixcompare.selectTrack",
    "mixcompare.meteringReset",
    "mixcompare.seek",
    "zeroeq.resetAll",
    "synth80.loadPatch",
    "synth80.loadTone",
    "synth80.setFavorite",
    "synth80.addRecent",
    "synth80.captureRestore",
    "synth80.restore",
    "synth80.discardRestore",
    "synth80.setNavScope",
    "synth80.setTags",
    "synth81z.selectMode",
    "synth81z.loadPreset",
    "synth81z.setFavorite",
    "synth81z.addRecent",
    "synth81z.captureRestore",
    "synth81z.restore",
    "synth81z.discardRestore",
    "synth81z.setNavScope",
    "synth81z.setTags",
    "synth81z.editPart",
    "synth81z.editCommon",
    "synth81z.setSolo",
    "synth81z.stepPartVoice",
    "synth81z.loadPartVoice",
    "synth81z.capturePartVoice",
    "synth81z.editPartVoiceInSingle",
    "zerostrip.insertEffect",
    "zerostrip.moveSlot",
    "zerostrip.resetEq",
];

pub fn is_allowed_command(cmd: &str) -> bool {
    ALLOWED_COMMANDS.contains(&cmd)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SelectTrackArgs {
    track_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SeekArgs {
    position_sec: f64,
}

/// Synth-80 preset paths (schema `Synth80PatchPath`): 1..=1024 characters. The plugin resolves
/// them inside its preset folder and rejects anything outside it.
const MAX_SYNTH80_PATH_CHARS: usize = 1024;
const MAX_SYNTH80_NAV_PATHS: usize = 4096;
const MAX_SYNTH80_TAGS: usize = 16;
const MAX_SYNTH80_TAG_CHARS: usize = 64;

fn valid_synth80_path(path: &str) -> bool {
    let n = path.chars().count();
    (1..=MAX_SYNTH80_PATH_CHARS).contains(&n)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth80PathArgs {
    path: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth80LoadToneArgs {
    path: String,
    source: String,
    slot: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth80SetFavoriteArgs {
    path: String,
    /// Must be a boolean (serde rejects anything else); its value is the plugin's business.
    #[allow(dead_code)]
    favorite: bool,
}

/// `paths` / `tags` are required keys whose value may be null (Option alone would also accept a
/// missing key).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth80NavScopeArgs {
    paths: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth80SetTagsArgs {
    path: String,
    tags: Value,
}

/// Synth81Z commands name the preset kind (schema `Synth81zPresetKind`) next to the path (schema
/// `Synth81zPresetPath`, the same limits as Synth-80's).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zSelectModeArgs {
    mode: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zPathArgs {
    kind: String,
    path: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zSetFavoriteArgs {
    kind: String,
    path: String,
    #[allow(dead_code)]
    favorite: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zNavScopeArgs {
    kind: String,
    paths: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zSetTagsArgs {
    kind: String,
    path: String,
    tags: Value,
}

/// The mixer commands' `generation` (`Synth81zEditPartArgs` and the others): 1..32 chars.
fn valid_generation(s: &str) -> bool {
    (1..=32).contains(&s.chars().count())
}

/// The mixer's parts are numbered 0..7.
const SYNTH81Z_PARTS: i64 = 8;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zEditPartArgs {
    generation: String,
    part: i64,
    field: String,
    value: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zEditCommonArgs {
    generation: String,
    field: String,
    #[serde(default)]
    index: Option<i64>,
    value: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zSetSoloArgs {
    part: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zStepPartVoiceArgs {
    generation: String,
    part: i64,
    direction: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zLoadPartVoiceArgs {
    generation: String,
    part: i64,
    path: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zCapturePartVoiceArgs {
    generation: String,
    part: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Synth81zPartArgs {
    part: i64,
}

/// `param.parseText`'s text (the schema's 1..64 characters).
const MAX_PARAM_TEXT_CHARS: usize = 64;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ParamParseTextArgs {
    #[serde(rename = "paramId")]
    param_id: String,
    text: String,
}

fn is_synth81z_kind(s: &str) -> bool {
    matches!(s, "voice" | "performance")
}

fn is_tone_slot(s: &str) -> bool {
    matches!(s, "upper" | "lower")
}

/// A JSON array of at most `max` strings each passing `ok`.
fn string_array(v: &Value, max: usize, ok: impl Fn(&str) -> bool) -> bool {
    v.as_array()
        .is_some_and(|a| a.len() <= max && a.iter().all(|x| x.as_str().is_some_and(&ok)))
}

fn args_of<T: serde::de::DeserializeOwned>(args: &Value) -> Result<T, DecodeError> {
    serde_json::from_value(args.clone()).map_err(|_| DecodeError::Invalid)
}

const ZERO_STRIP_SLOTS: i64 = 5;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ZeroStripInsertEffectArgs {
    slot: i64,
    effect: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ZeroStripMoveSlotArgs {
    from: i64,
    to: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ZeroStripResetEqArgs {
    slot: i64,
}

/// Longest `positionSec` the schema allows (a day).
const MAX_SEEK_SEC: f64 = 86_400.0;

#[derive(Deserialize)]
struct MeteringResetArgs {
    #[serde(default, rename = "type")]
    reset_type: Option<String>,
}

impl CommandInvokePayload {
    pub fn validate(&self) -> Result<(), DecodeError> {
        if !is_allowed_command(&self.command) {
            return Err(DecodeError::CommandForbidden);
        }
        require(valid_id(&self.instance_id))?;
        require(self.args.is_object())?;
        match self.command.as_str() {
            // No arguments (the schema's EmptyObject).
            "ui.identify"
            | "zeroeq.resetAll"
            | "synth80.captureRestore"
            | "synth80.restore"
            | "synth80.discardRestore"
            | "synth81z.captureRestore"
            | "synth81z.restore"
            | "synth81z.discardRestore" => {
                require(self.args.as_object().is_some_and(serde_json::Map::is_empty))
            }
            "param.parseText" => {
                let a: ParamParseTextArgs = args_of(&self.args)?;
                require(
                    valid_id(&a.param_id)
                        && (1..=MAX_PARAM_TEXT_CHARS).contains(&a.text.chars().count()),
                )
            }
            "mixcompare.selectTrack" => {
                let a: SelectTrackArgs =
                    serde_json::from_value(self.args.clone()).map_err(|_| DecodeError::Invalid)?;
                require(valid_id(&a.track_id))
            }
            "mixcompare.meteringReset" => {
                let a: MeteringResetArgs =
                    serde_json::from_value(self.args.clone()).map_err(|_| DecodeError::Invalid)?;
                require(matches!(
                    a.reset_type.as_deref(),
                    None | Some("momentary") | Some("peak")
                ))
            }
            "mixcompare.seek" => {
                let a: SeekArgs =
                    serde_json::from_value(self.args.clone()).map_err(|_| DecodeError::Invalid)?;
                require(
                    a.position_sec.is_finite() && (0.0..=MAX_SEEK_SEC).contains(&a.position_sec),
                )
            }
            "zerostrip.insertEffect" => {
                let a: ZeroStripInsertEffectArgs = args_of(&self.args)?;
                require(
                    (0..ZERO_STRIP_SLOTS).contains(&a.slot)
                        && matches!(
                            a.effect.as_str(),
                            "empty" | "gate" | "comp" | "eq" | "limit"
                        ),
                )
            }
            "zerostrip.moveSlot" => {
                let a: ZeroStripMoveSlotArgs = args_of(&self.args)?;
                require(
                    (0..ZERO_STRIP_SLOTS).contains(&a.from)
                        && (0..ZERO_STRIP_SLOTS).contains(&a.to),
                )
            }
            "zerostrip.resetEq" => {
                let a: ZeroStripResetEqArgs = args_of(&self.args)?;
                require((0..ZERO_STRIP_SLOTS).contains(&a.slot))
            }
            "synth80.loadPatch" | "synth80.addRecent" => {
                let a: Synth80PathArgs = args_of(&self.args)?;
                require(valid_synth80_path(&a.path))
            }
            "synth80.loadTone" => {
                let a: Synth80LoadToneArgs = args_of(&self.args)?;
                require(
                    valid_synth80_path(&a.path) && is_tone_slot(&a.source) && is_tone_slot(&a.slot),
                )
            }
            "synth80.setFavorite" => {
                let a: Synth80SetFavoriteArgs = args_of(&self.args)?;
                require(valid_synth80_path(&a.path))
            }
            "synth80.setNavScope" => {
                let a: Synth80NavScopeArgs = args_of(&self.args)?;
                require(
                    a.paths.is_null()
                        || string_array(&a.paths, MAX_SYNTH80_NAV_PATHS, valid_synth80_path),
                )
            }
            "synth80.setTags" => {
                let a: Synth80SetTagsArgs = args_of(&self.args)?;
                require(
                    valid_synth80_path(&a.path)
                        && (a.tags.is_null()
                            || string_array(&a.tags, MAX_SYNTH80_TAGS, |t| {
                                (1..=MAX_SYNTH80_TAG_CHARS).contains(&t.chars().count())
                            })),
                )
            }
            "synth81z.selectMode" => {
                let a: Synth81zSelectModeArgs = args_of(&self.args)?;
                require(matches!(a.mode.as_str(), "single" | "performance"))
            }
            "synth81z.loadPreset" | "synth81z.addRecent" => {
                let a: Synth81zPathArgs = args_of(&self.args)?;
                require(is_synth81z_kind(&a.kind) && valid_synth80_path(&a.path))
            }
            "synth81z.setFavorite" => {
                let a: Synth81zSetFavoriteArgs = args_of(&self.args)?;
                require(is_synth81z_kind(&a.kind) && valid_synth80_path(&a.path))
            }
            "synth81z.setNavScope" => {
                let a: Synth81zNavScopeArgs = args_of(&self.args)?;
                require(
                    is_synth81z_kind(&a.kind)
                        && (a.paths.is_null()
                            || string_array(&a.paths, MAX_SYNTH80_NAV_PATHS, valid_synth80_path)),
                )
            }
            "synth81z.setTags" => {
                let a: Synth81zSetTagsArgs = args_of(&self.args)?;
                require(
                    is_synth81z_kind(&a.kind)
                        && valid_synth80_path(&a.path)
                        && (a.tags.is_null()
                            || string_array(&a.tags, MAX_SYNTH80_TAGS, |t| {
                                (1..=MAX_SYNTH80_TAG_CHARS).contains(&t.chars().count())
                            })),
                )
            }
            "synth81z.editPart" => {
                let a: Synth81zEditPartArgs = args_of(&self.args)?;
                require(
                    valid_generation(&a.generation)
                        && (0..SYNTH81Z_PARTS).contains(&a.part)
                        && matches!(
                            a.field.as_str(),
                            "maxNotes"
                                | "receiveChannel"
                                | "lowNote"
                                | "highNote"
                                | "detune"
                                | "noteShift"
                                | "volume"
                                | "pan"
                                | "mute"
                                | "lfoSelect"
                                | "lfoOwn"
                                | "microTune"
                        )
                        && (0..=200).contains(&a.value),
                )
            }
            "synth81z.editCommon" => {
                let a: Synth81zEditCommonArgs = args_of(&self.args)?;
                let field_ok = matches!(
                    a.field.as_str(),
                    "microTuneTable"
                        | "microTuneKey"
                        | "assignMode"
                        | "effectSelect"
                        | "multiTimbral"
                        | "effectData"
                );
                let index_ok = match a.index {
                    Some(i) => (0..=54).contains(&i),
                    None => true,
                };
                require(
                    valid_generation(&a.generation)
                        && field_ok
                        && index_ok
                        && (0..=127).contains(&a.value),
                )
            }
            "synth81z.setSolo" => {
                let a: Synth81zSetSoloArgs = args_of(&self.args)?;
                require((-1..SYNTH81Z_PARTS).contains(&a.part))
            }
            "synth81z.stepPartVoice" => {
                let a: Synth81zStepPartVoiceArgs = args_of(&self.args)?;
                require(
                    valid_generation(&a.generation)
                        && (0..SYNTH81Z_PARTS).contains(&a.part)
                        && matches!(a.direction, -1 | 1),
                )
            }
            "synth81z.loadPartVoice" => {
                let a: Synth81zLoadPartVoiceArgs = args_of(&self.args)?;
                require(
                    valid_generation(&a.generation)
                        && (0..SYNTH81Z_PARTS).contains(&a.part)
                        && valid_synth80_path(&a.path),
                )
            }
            "synth81z.capturePartVoice" => {
                let a: Synth81zCapturePartVoiceArgs = args_of(&self.args)?;
                require(valid_generation(&a.generation) && (0..SYNTH81Z_PARTS).contains(&a.part))
            }
            "synth81z.editPartVoiceInSingle" => {
                let a: Synth81zPartArgs = args_of(&self.args)?;
                require((0..SYNTH81Z_PARTS).contains(&a.part))
            }
            _ => Err(DecodeError::CommandForbidden),
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Binary meter frames
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BinaryHeader {
    pub version: u8,
    pub frame_type: u8,
    pub instance_short_id: u32,
    pub seq: u32,
    pub payload_bytes: u32,
}

impl BinaryHeader {
    pub fn parse(frame: &[u8]) -> Result<Self, ErrorCode> {
        if frame.len() < BINARY_HEADER_BYTES {
            return Err(ErrorCode::InvalidPayload);
        }
        if frame[0] != BINARY_MAGIC[0] || frame[1] != BINARY_MAGIC[1] {
            return Err(ErrorCode::InvalidPayload);
        }
        let version = frame[2];
        if version != PROTOCOL_VERSION {
            return Err(ErrorCode::InvalidPayload);
        }
        let frame_type = frame[3];
        if !(1..=3).contains(&frame_type) {
            return Err(ErrorCode::InvalidPayload);
        }
        let instance_short_id = u32::from_le_bytes([frame[4], frame[5], frame[6], frame[7]]);
        let seq = u32::from_le_bytes([frame[8], frame[9], frame[10], frame[11]]);
        let payload_bytes = u32::from_le_bytes([frame[12], frame[13], frame[14], frame[15]]);
        if (payload_bytes as usize) > MAX_BINARY_PAYLOAD_BYTES {
            return Err(ErrorCode::InvalidPayload);
        }
        if frame.len() != BINARY_HEADER_BYTES + (payload_bytes as usize) {
            return Err(ErrorCode::InvalidPayload);
        }
        Ok(Self {
            version,
            frame_type,
            instance_short_id,
            seq,
            payload_bytes,
        })
    }
}
