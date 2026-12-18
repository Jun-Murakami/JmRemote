//! Conformance of the hub to `protocol/` (ADR-06).
//!
//! - Inbound: every `client-to-hub` / `plugin-to-hub` fixture under `valid/` is accepted and every
//!   one under `invalid/` is rejected.
//! - Outbound: the typed hub→client / hub→plugin messages reproduce the fixtures exactly, and an
//!   end-to-end run of the real hub only ever sends schema-valid messages.
//! - The hub's type lists, command whitelist and error codes equal the schema's.

use futures_util::{SinkExt, StreamExt};
use jmremote_hub_core::protocol::{
    body_from_envelope, decode_client_text, decode_plugin_text, encode, parse_bounded_json,
    BinaryHeader, ClientToHub, Envelope, ErrorCode, HubToClient, HubToPlugin, PluginToHub,
    ALLOWED_COMMANDS, MAX_CLIENT_JSON_DEPTH, MAX_PLUGIN_JSON_DEPTH,
};
use jmremote_hub_core::security::LanInterface;
use jmremote_hub_core::{start_hub, HubConfig};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::net::Ipv4Addr;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

// ---------------------------------------------------------------------------------------------
// Fixture & schema helpers
// ---------------------------------------------------------------------------------------------

fn protocol_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../protocol")
}

fn read(path: &Path) -> String {
    std::fs::read_to_string(path).unwrap_or_else(|e| panic!("read {}: {e}", path.display()))
}

fn fixture(rel: &str) -> String {
    read(&protocol_dir().join("fixtures").join(rel))
}

fn fixture_json(rel: &str) -> Value {
    serde_json::from_str(&fixture(rel)).unwrap_or_else(|e| panic!("{rel}: {e}"))
}

/// (file name, contents) of every `*.json` in `fixtures/<kind>/<channel>/`, sorted.
fn fixtures(kind: &str, channel: &str) -> Vec<(String, String)> {
    let dir = protocol_dir().join("fixtures").join(kind).join(channel);
    let mut out: Vec<(String, String)> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("read_dir {}: {e}", dir.display()))
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .map(|p| {
            (
                p.file_name().unwrap().to_string_lossy().into_owned(),
                read(&p),
            )
        })
        .collect();
    out.sort();
    assert!(!out.is_empty(), "no fixtures in {}", dir.display());
    out
}

fn schema() -> Value {
    serde_json::from_str(&read(&protocol_dir().join("schema/messages.schema.json"))).unwrap()
}

/// A validator for one definition of the schema (e.g. `HubToClientMessage`).
fn validator(definition: &str) -> jsonschema::Validator {
    let mut root = schema();
    let obj = root.as_object_mut().unwrap();
    obj.remove("anyOf");
    obj.insert(
        "allOf".into(),
        json!([{ "$ref": format!("#/definitions/{definition}") }]),
    );
    jsonschema::draft7::new(&root).unwrap_or_else(|e| panic!("compile {definition}: {e}"))
}

fn assert_valid(v: &jsonschema::Validator, what: &str, instance: &Value) {
    let errors: Vec<String> = v
        .iter_errors(instance)
        .map(|e| format!("{e} at {}", e.instance_path()))
        .collect();
    assert!(
        errors.is_empty(),
        "{what} violates the schema: {errors:#?}\n{instance:#}"
    );
}

/// The `type` consts of the members of a channel union.
fn union_types(schema: &Value, union: &str) -> BTreeSet<String> {
    let defs = &schema["definitions"];
    defs[union]["oneOf"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            let name = r["$ref"].as_str().unwrap().rsplit('/').next().unwrap();
            defs[name]["properties"]["type"]["const"]
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect()
}

fn set(items: &[&str]) -> BTreeSet<String> {
    items.iter().map(|s| s.to_string()).collect()
}

fn decode_hex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Inbound
// ---------------------------------------------------------------------------------------------

#[test]
fn client_to_hub_valid_fixtures_are_accepted() {
    let v = validator("ClientToHubMessage");
    for (name, text) in fixtures("valid", "client-to-hub") {
        let msg = decode_client_text(&text)
            .unwrap_or_else(|e| panic!("client-to-hub/{name} rejected: {e:?}"));
        // Re-encoding what the hub understood must still be a valid client message
        // (defaults filled in by the tolerant decoder must be schema-valid too).
        let reencoded: Value = serde_json::from_str(&encode(&msg.body, msg.id.as_deref())).unwrap();
        assert_valid(&v, &format!("re-encoded client-to-hub/{name}"), &reencoded);
    }
}

#[test]
fn client_to_hub_invalid_fixtures_are_rejected() {
    for (name, text) in fixtures("invalid", "client-to-hub") {
        assert!(
            decode_client_text(&text).is_err(),
            "client-to-hub/{name} must be rejected"
        );
    }
}

#[test]
fn plugin_to_hub_valid_fixtures_are_accepted() {
    for (name, text) in fixtures("valid", "plugin-to-hub") {
        decode_plugin_text(&text)
            .unwrap_or_else(|e| panic!("plugin-to-hub/{name} rejected: {e:?}"));
    }
}

#[test]
fn plugin_to_hub_invalid_fixtures_are_rejected() {
    for (name, text) in fixtures("invalid", "plugin-to-hub") {
        assert!(
            decode_plugin_text(&text).is_err(),
            "plugin-to-hub/{name} must be rejected"
        );
    }
}

#[test]
fn command_errors_are_distinguished() {
    let forbidden = fixture("invalid/client-to-hub/command.invoke.not-whitelisted.json");
    assert_eq!(
        decode_client_text(&forbidden).unwrap_err().code(),
        ErrorCode::CommandForbidden
    );
    let unknown = fixture("invalid/client-to-hub/unknown-type.json");
    assert_eq!(
        decode_client_text(&unknown).unwrap_err().code(),
        ErrorCode::InvalidPayload
    );
}

// ---------------------------------------------------------------------------------------------
// Outbound types vs fixtures
// ---------------------------------------------------------------------------------------------

/// Deserializes each fixture into the hub's outbound type and serializes it back: the payload,
/// type and id must come out unchanged, and the result must be schema-valid. This pins the Rust
/// field names, optionality and `skip_serializing_if` rules to the fixtures.
fn check_outbound_round_trip<B>(channel: &str, union: &str, types: &[&str])
where
    B: serde::de::DeserializeOwned + serde::Serialize,
{
    let v = validator(union);
    for (name, text) in fixtures("valid", channel) {
        let env: Envelope = serde_json::from_str(&text).unwrap();
        let body: B = body_from_envelope(&env, types)
            .unwrap_or_else(|e| panic!("{channel}/{name} does not fit the hub type: {e:?}"));
        let out: Value = serde_json::from_str(&encode(&body, env.id.as_deref())).unwrap();
        let original: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(out["type"], original["type"], "{channel}/{name}: type");
        assert_eq!(out["id"], original["id"], "{channel}/{name}: id");
        assert_eq!(
            out["payload"], original["payload"],
            "{channel}/{name}: payload"
        );
        assert_valid(&v, &format!("encoded {channel}/{name}"), &out);
    }
}

#[test]
fn hub_to_client_types_round_trip_fixtures() {
    check_outbound_round_trip::<HubToClient>(
        "hub-to-client",
        "HubToClientMessage",
        HubToClient::TYPES,
    );
}

#[test]
fn hub_to_plugin_types_round_trip_fixtures() {
    check_outbound_round_trip::<HubToPlugin>(
        "hub-to-plugin",
        "HubToPluginMessage",
        HubToPlugin::TYPES,
    );
}

#[test]
fn every_error_code_makes_a_valid_sys_error() {
    let v = validator("HubToClientMessage");
    for code in ErrorCode::ALL {
        let out: Value =
            serde_json::from_str(&encode(&HubToClient::error(code, "x"), Some("cmd-1"))).unwrap();
        assert_valid(&v, &format!("sys.error {code}"), &out);
    }
}

// ---------------------------------------------------------------------------------------------
// Hub lists vs schema
// ---------------------------------------------------------------------------------------------

#[test]
fn channel_type_lists_match_schema() {
    let s = schema();
    assert_eq!(
        set(ClientToHub::TYPES),
        union_types(&s, "ClientToHubMessage")
    );
    assert_eq!(
        set(PluginToHub::TYPES),
        union_types(&s, "PluginToHubMessage")
    );
    assert_eq!(
        set(HubToClient::TYPES),
        union_types(&s, "HubToClientMessage")
    );
    assert_eq!(
        set(HubToPlugin::TYPES),
        union_types(&s, "HubToPluginMessage")
    );
}

#[test]
fn command_whitelist_matches_schema() {
    let s = schema();
    let defs = &s["definitions"];
    let from_schema: BTreeSet<String> = defs["CommandInvokePayload"]["oneOf"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            let name = r["$ref"].as_str().unwrap().rsplit('/').next().unwrap();
            defs[name]["properties"]["command"]["const"]
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect();
    assert_eq!(set(ALLOWED_COMMANDS), from_schema);
}

#[test]
fn error_codes_match_schema() {
    let s = schema();
    let from_schema: BTreeSet<String> = s["definitions"]["ErrorCode"]["enum"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c.as_str().unwrap().to_string())
        .collect();
    let ours: BTreeSet<String> = ErrorCode::ALL
        .iter()
        .map(|c| c.as_str().to_string())
        .collect();
    assert_eq!(ours, from_schema);
}

// ---------------------------------------------------------------------------------------------
// Binary frames
// ---------------------------------------------------------------------------------------------

#[test]
fn binary_fixtures() {
    for (name, text) in fixtures("binary", "valid") {
        let f: Value = serde_json::from_str(&text).unwrap();
        let bytes = decode_hex(f["hex"].as_str().unwrap());
        let h = BinaryHeader::parse(&bytes)
            .unwrap_or_else(|e| panic!("binary/valid/{name} rejected: {e}"));
        let e = &f["expect"];
        assert_eq!(
            u64::from(h.frame_type),
            e["frameType"].as_u64().unwrap(),
            "{name}"
        );
        assert_eq!(
            u64::from(h.instance_short_id),
            e["instanceShortId"].as_u64().unwrap(),
            "{name}"
        );
        assert_eq!(u64::from(h.seq), e["seq"].as_u64().unwrap(), "{name}");
        assert_eq!(
            u64::from(h.payload_bytes),
            e["payloadBytes"].as_u64().unwrap(),
            "{name}"
        );
    }
    for (name, text) in fixtures("binary", "invalid") {
        let f: Value = serde_json::from_str(&text).unwrap();
        let rejected_by_hub = f["rejectedBy"]
            .as_array()
            .unwrap()
            .iter()
            .any(|x| x == "hub");
        let bytes = decode_hex(f["hex"].as_str().unwrap());
        assert_eq!(
            BinaryHeader::parse(&bytes).is_err(),
            rejected_by_hub,
            "binary/invalid/{name}"
        );
    }
}

// ---------------------------------------------------------------------------------------------
// End to end: everything the running hub sends is schema-valid
// ---------------------------------------------------------------------------------------------

type Ws = WebSocketStream<MaybeTlsStream<TcpStream>>;

struct Checker {
    to_client: jsonschema::Validator,
    to_plugin: jsonschema::Validator,
}

impl Checker {
    /// Next text frame on a client socket, validated against `HubToClientMessage`.
    async fn client_msg(&self, ws: &mut Ws, expect_type: &str) -> Value {
        let msg = next_text(ws).await;
        assert_valid(&self.to_client, &format!("hub→client {expect_type}"), &msg);
        assert_eq!(msg["type"], expect_type, "unexpected message: {msg:#}");
        msg
    }

    /// Next text frame on a plugin socket, validated against `HubToPluginMessage`.
    async fn plugin_msg(&self, ws: &mut Ws, expect_type: &str) -> Value {
        let msg = next_text(ws).await;
        assert_valid(&self.to_plugin, &format!("hub→plugin {expect_type}"), &msg);
        assert_eq!(msg["type"], expect_type, "unexpected message: {msg:#}");
        msg
    }
}

async fn next_text(ws: &mut Ws) -> Value {
    loop {
        let frame = tokio::time::timeout(Duration::from_secs(3), ws.next())
            .await
            .expect("timed out waiting for a message")
            .expect("socket closed")
            .expect("socket error");
        match frame {
            Message::Text(t) => return serde_json::from_str(&t).unwrap(),
            Message::Binary(_) | Message::Ping(_) | Message::Pong(_) => continue,
            other => panic!("unexpected frame {other:?}"),
        }
    }
}

async fn next_binary(ws: &mut Ws) -> Vec<u8> {
    loop {
        let frame = tokio::time::timeout(Duration::from_secs(3), ws.next())
            .await
            .expect("timed out waiting for a binary frame")
            .expect("socket closed")
            .expect("socket error");
        if let Message::Binary(b) = frame {
            return b.to_vec();
        }
    }
}

async fn send(ws: &mut Ws, msg: &Value) {
    ws.send(Message::Text(msg.to_string().into()))
        .await
        .unwrap();
}

async fn connect_client(lan_port: u16) -> Ws {
    let mut req = format!("ws://127.0.0.1:{lan_port}/client")
        .into_client_request()
        .unwrap();
    req.headers_mut().insert(
        "Origin",
        format!("http://127.0.0.1:{lan_port}").parse().unwrap(),
    );
    tokio_tungstenite::connect_async(req).await.unwrap().0
}

/// Pairs a phone using the auth.hello fixture with the hub's current pair token.
async fn pair_client(c: &Checker, hub: &jmremote_hub_core::HubHandle) -> (Ws, String) {
    let token = hub.state.inner.read().await.pair_token.token.clone();
    let mut ws = connect_client(hub.lan_port).await;
    c.client_msg(&mut ws, "auth.challenge").await;
    let mut hello = fixture_json("valid/client-to-hub/auth.hello.pair.json");
    hello["payload"]["pairToken"] = json!(token);
    send(&mut ws, &hello).await;
    c.client_msg(&mut ws, "auth.pending").await;
    let ok = c.client_msg(&mut ws, "auth.ok").await;
    c.client_msg(&mut ws, "instances.list").await;
    let client_id = ok["payload"]["clientId"].as_str().unwrap().to_string();
    (ws, client_id)
}

#[tokio::test]
async fn running_hub_sends_only_schema_valid_messages() {
    let c = Checker {
        to_client: validator("HubToClientMessage"),
        to_plugin: validator("HubToPluginMessage"),
    };
    let hub = start_hub(HubConfig {
        lan_interface: Some(LanInterface {
            name: "lo".into(),
            ip: Ipv4Addr::LOCALHOST,
            netmask: Ipv4Addr::new(255, 0, 0, 0),
        }),
        loopback_port_range: (20765, 20785),
        lan_port_range: (20865, 20885),
        write_lock_file: false,
        auto_approve_for_tests: true,
        hub_id: None,
        timings: Default::default(),
        instance_order_path: None,
        device_store_path: None,
    })
    .await
    .expect("start hub");
    let local_secret = hub.state.inner.read().await.local_secret.clone();

    // --- plugin registers with the fixture (real secret substituted)
    let (mut plugin, _) =
        tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{}/plugin", hub.loopback_port))
            .await
            .unwrap();
    let mut register = fixture_json("valid/plugin-to-hub/plugin.register.mixcompare.json");
    register["payload"]["localSecret"] = json!(local_secret);
    let instance_id = register["payload"]["instanceId"]
        .as_str()
        .unwrap()
        .to_string();
    let schema_hash = register["payload"]["schemaHash"].clone();
    send(&mut plugin, &register).await;
    let ack = c.plugin_msg(&mut plugin, "plugin.register.ack").await;
    let short_id = ack["payload"]["instanceShortId"].as_u64().unwrap() as u32;

    // --- two phones pair
    let (mut phone1, client1) = pair_client(&c, &hub).await;
    hub.state.rotate_pair_token().await;
    let (mut phone2, _client2) = pair_client(&c, &hub).await;

    // --- full snapshot, then compact snapshot when the schema hash is already known
    send(
        &mut phone1,
        &fixture_json("valid/client-to-hub/instance.subscribe.minimal.json"),
    )
    .await;
    let full = c.client_msg(&mut phone1, "instance.snapshot").await;
    assert_eq!(full["payload"]["compact"], false);
    let mut sub = fixture_json("valid/client-to-hub/instance.subscribe.json");
    sub["payload"]["knownSchemaHash"] = schema_hash;
    send(&mut phone1, &sub).await;
    let compact = c.client_msg(&mut phone1, "instance.snapshot").await;
    assert_eq!(compact["payload"]["compact"], true);
    let meter_on = c.plugin_msg(&mut plugin, "meter.control").await;
    assert_eq!(meter_on["payload"]["enabled"], true);

    // --- gesture: begin / set / end are forwarded to the plugin
    send(
        &mut phone1,
        &fixture_json("valid/client-to-hub/param.begin.json"),
    )
    .await;
    c.plugin_msg(&mut plugin, "param.begin").await;
    send(
        &mut phone1,
        &fixture_json("valid/client-to-hub/param.set.json"),
    )
    .await;
    let set = c.plugin_msg(&mut plugin, "param.set").await;
    assert_eq!(set["payload"]["originClientId"], client1.as_str());
    send(
        &mut phone1,
        &fixture_json("valid/client-to-hub/param.end.json"),
    )
    .await;
    c.plugin_msg(&mut plugin, "param.end").await;

    // --- plugin updates reach the subscribed phone
    send(
        &mut plugin,
        &fixture_json("valid/plugin-to-hub/param.update.daw.json"),
    )
    .await;
    let upd = c.client_msg(&mut phone1, "param.update").await;
    assert!(
        upd["payload"].get("originClientId").is_none(),
        "no null originClientId"
    );
    send(
        &mut plugin,
        &fixture_json("valid/plugin-to-hub/state.update.mixcompare.json"),
    )
    .await;
    c.client_msg(&mut phone1, "state.update").await;

    // --- meters: the plugin's binary frame is forwarded byte for byte
    let mut frame = decode_hex(
        fixture_json("binary/valid/level-5ch.json")["hex"]
            .as_str()
            .unwrap(),
    );
    frame[4..8].copy_from_slice(&short_id.to_le_bytes());
    plugin
        .send(Message::Binary(frame.clone().into()))
        .await
        .unwrap();
    assert_eq!(next_binary(&mut phone1).await, frame);

    // --- commands: both phones use the same id "cmd-1"; each gets its own result back
    let mut identify = fixture_json("valid/client-to-hub/command.invoke.identify.json");
    identify["id"] = json!("cmd-1");
    send(&mut phone1, &identify).await;
    let fwd1 = c.plugin_msg(&mut plugin, "command.invoke").await;
    let mut select = fixture_json("valid/client-to-hub/command.invoke.select-track.json");
    select["id"] = json!("cmd-1");
    send(&mut phone2, &select).await;
    let fwd2 = c.plugin_msg(&mut plugin, "command.invoke").await;
    assert_ne!(
        fwd1["id"], fwd2["id"],
        "hub must not reuse client command ids"
    );
    // answer the second phone first
    send(
        &mut plugin,
        &json!({"v": 1, "type": "command.result", "id": fwd2["id"], "payload": {"ok": true, "data": {"selected": true}}}),
    )
    .await;
    send(
        &mut plugin,
        &json!({"v": 1, "type": "command.result", "id": fwd1["id"], "payload": {"ok": true, "data": {"identified": true}}}),
    )
    .await;
    let r2 = c.client_msg(&mut phone2, "command.result").await;
    assert_eq!(r2["id"], "cmd-1");
    assert_eq!(r2["payload"]["data"]["selected"], true);
    let r1 = c.client_msg(&mut phone1, "command.result").await;
    assert_eq!(r1["id"], "cmd-1");
    assert_eq!(r1["payload"]["data"]["identified"], true);

    // --- a command outside the whitelist is refused with the caller's id
    send(
        &mut phone1,
        &serde_json::from_str::<Value>(&fixture(
            "invalid/client-to-hub/command.invoke.not-whitelisted.json",
        ))
        .unwrap(),
    )
    .await;
    let forbidden = c.client_msg(&mut phone1, "sys.error").await;
    assert_eq!(forbidden["payload"]["code"], "COMMAND_FORBIDDEN");
    assert_eq!(forbidden["id"], "cmd-8");

    // --- heartbeats in both directions
    send(
        &mut phone1,
        &fixture_json("valid/client-to-hub/sys.ping.json"),
    )
    .await;
    let pong = c.client_msg(&mut phone1, "sys.pong").await;
    assert_eq!(pong["id"], "cmd-7");
    send(
        &mut plugin,
        &fixture_json("valid/plugin-to-hub/sys.ping.json"),
    )
    .await;
    c.plugin_msg(&mut plugin, "sys.pong").await;

    // --- last meter subscriber leaves: meter.control(false) with a valid hz
    send(
        &mut phone1,
        &fixture_json("valid/client-to-hub/instance.unsubscribe.json"),
    )
    .await;
    let meter_off = c.plugin_msg(&mut plugin, "meter.control").await;
    assert_eq!(meter_off["payload"]["enabled"], false);

    // --- the plugin leaves: phones get a new (empty) instance list
    drop(plugin);
    let list = c.client_msg(&mut phone1, "instances.list").await;
    assert_eq!(list["payload"]["instances"], json!([]));
    let _ = instance_id;

    hub.shutdown().await;
}

fn nested_state(levels: usize) -> String {
    format!("{}0{}", "{\"n\":".repeat(levels), "}".repeat(levels))
}

#[test]
fn parse_bounded_json_enforces_limits() {
    let deep = format!("{}{}", "[".repeat(40), "]".repeat(40));
    let msg = format!(r#"{{"v":1,"type":"sys.ping","payload":{{"x":{deep}}}}}"#);
    assert!(parse_bounded_json(&msg, 64 * 1024, MAX_CLIENT_JSON_DEPTH).is_err());
    assert!(parse_bounded_json(&msg, 64 * 1024, MAX_PLUGIN_JSON_DEPTH).is_err());
    let big = format!(
        r#"{{"v":1,"type":"sys.ping","payload":{{"x":"{}"}}}}"#,
        "a".repeat(70 * 1024)
    );
    assert!(parse_bounded_json(&big, 64 * 1024, MAX_CLIENT_JSON_DEPTH).is_err());
}

/// The C++ client accepts product state nested up to 30 levels and embeds it two levels down
/// (`payload.patch`), so the hub must accept that on /plugin while /client stays at 16.
#[test]
fn plugin_channel_accepts_state_nested_like_the_cpp_client() {
    let patch = nested_state(29); // 29 objects + the innermost value = what C++ allows
    let msg = format!(
        r#"{{"v":1,"type":"state.update","payload":{{"instanceId":"i","patch":{patch}}}}}"#
    );
    assert!(decode_plugin_text(&msg).is_ok());
    let too_deep = format!(
        r#"{{"v":1,"type":"state.update","payload":{{"instanceId":"i","patch":{}}}}}"#,
        nested_state(40)
    );
    assert!(decode_plugin_text(&too_deep).is_err());
}
