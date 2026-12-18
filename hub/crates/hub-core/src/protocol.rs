use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PROTOCOL_VERSION: u8 = 1;
pub const MAX_CLIENT_JSON_BYTES: usize = 64 * 1024;
pub const MAX_PLUGIN_JSON_BYTES: usize = 512 * 1024;
pub const MAX_JSON_DEPTH: usize = 16;
pub const BINARY_MAGIC: [u8; 2] = [0x4A, 0x4D]; // "JM"
pub const BINARY_HEADER_BYTES: usize = 16;
pub const MAX_BINARY_PAYLOAD_BYTES: usize = 4096;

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

    pub fn error(code: &str, message: &str, id: Option<String>) -> Self {
        Self::new(
            "sys.error",
            serde_json::json!({
                "code": code,
                "message": message
            }),
        )
        .with_id(id)
    }
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Validates that a JSON string does not exceed max bytes or max nesting depth.
pub fn parse_bounded_json(text: &str, max_bytes: usize) -> Result<Envelope, &'static str> {
    if text.len() > max_bytes {
        return Err("INVALID_PAYLOAD");
    }
    let val: Value = serde_json::from_str(text).map_err(|_| "INVALID_PAYLOAD")?;
    if !check_depth(&val, 0, MAX_JSON_DEPTH) {
        return Err("INVALID_PAYLOAD");
    }
    let env: Envelope = serde_json::from_value(val).map_err(|_| "INVALID_PAYLOAD")?;
    if env.v != PROTOCOL_VERSION {
        return Err("INVALID_PAYLOAD");
    }
    Ok(env)
}

fn check_depth(v: &Value, depth: usize, max_depth: usize) -> bool {
    if depth > max_depth {
        return false;
    }
    match v {
        Value::Array(arr) => arr.iter().all(|item| check_depth(item, depth + 1, max_depth)),
        Value::Object(map) => map.values().all(|val| check_depth(val, depth + 1, max_depth)),
        _ => true,
    }
}

/// Validates normalized parameter value (must be finite and within [0.0, 1.0]).
pub fn validate_normalized(v: f64) -> Option<f64> {
    if v.is_finite() && (0.0..=1.0).contains(&v) {
        Some(v)
    } else {
        None
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BinaryHeader {
    pub version: u8,
    pub frame_type: u8,
    pub instance_short_id: u32,
    pub seq: u32,
    pub payload_bytes: u32,
}

impl BinaryHeader {
    pub fn parse(frame: &[u8]) -> Result<Self, &'static str> {
        if frame.len() < BINARY_HEADER_BYTES {
            return Err("INVALID_PAYLOAD");
        }
        if frame[0] != BINARY_MAGIC[0] || frame[1] != BINARY_MAGIC[1] {
            return Err("INVALID_PAYLOAD");
        }
        let version = frame[2];
        if version != PROTOCOL_VERSION {
            return Err("INVALID_PAYLOAD");
        }
        let frame_type = frame[3];
        if !(1..=3).contains(&frame_type) {
            return Err("INVALID_PAYLOAD");
        }
        let instance_short_id = u32::from_le_bytes([frame[4], frame[5], frame[6], frame[7]]);
        let seq = u32::from_le_bytes([frame[8], frame[9], frame[10], frame[11]]);
        let payload_bytes = u32::from_le_bytes([frame[12], frame[13], frame[14], frame[15]]);
        if (payload_bytes as usize) > MAX_BINARY_PAYLOAD_BYTES {
            return Err("INVALID_PAYLOAD");
        }
        if frame.len() != BINARY_HEADER_BYTES + (payload_bytes as usize) {
            return Err("INVALID_PAYLOAD");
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamDescriptor {
    pub id: String,
    pub name: String,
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

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MeterLayout {
    #[serde(default)]
    pub level_fields: Vec<String>,
    #[serde(default)]
    pub spectrum_bins: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginRegisterPayload {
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
    pub nickname: String,
    #[serde(default)]
    pub capabilities: Vec<String>,
    #[serde(default)]
    pub meter_layout: MeterLayout,
    #[serde(default)]
    pub params: Vec<ParamDescriptor>,
    #[serde(default)]
    pub initial_state: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthHelloPayload {
    #[serde(default)]
    pub pair_token: Option<String>,
    #[serde(default)]
    pub session_token: Option<String>,
    #[serde(default)]
    pub device_name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamChangeItem {
    pub id: String,
    pub value: f64,
    #[serde(default)]
    pub display_text: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamUpdatePayload {
    pub instance_id: String,
    #[serde(default)]
    pub origin_client_id: Option<String>,
    pub changes: Vec<ParamChangeItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateUpdatePayload {
    pub instance_id: String,
    pub patch: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscribePayload {
    pub instance_id: String,
    #[serde(default)]
    pub meters: bool,
    #[serde(default = "default_meter_hz")]
    pub meter_hz: u32,
    #[serde(default)]
    pub known_schema_hash: Option<String>,
}

fn default_meter_hz() -> u32 {
    30
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnsubscribePayload {
    pub instance_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamGesturePayload {
    pub instance_id: String,
    pub param_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamSetPayload {
    pub instance_id: String,
    pub param_id: String,
    pub value: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandInvokePayload {
    pub instance_id: String,
    pub command: String,
    #[serde(default)]
    pub args: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandResultPayload {
    pub ok: bool,
    #[serde(default)]
    pub data: Value,
    #[serde(default)]
    pub error: Option<String>,
}

/// Validates allowed command names (strict whitelist).
pub fn is_allowed_command(cmd: &str) -> bool {
    matches!(
        cmd,
        "ui.identify"
            | "mixcompare.selectTrack"
            | "mixcompare.meteringReset"
            | "mixcompare.transport"
            | "synth.noteOn"
            | "synth.noteOff"
            | "synth.selectPreset"
    )
}
