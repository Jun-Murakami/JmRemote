//! Remembered devices (docs/02 §4.1, docs/03): the pairing code binds the phone's public key to
//! the hub's committed nonce, a remembered device reconnects with a signature over a fresh
//! challenge (nothing reusable on the wire), and the PC can forget it.

mod common;

use common::*;
use ed25519_dalek::{Signer, SigningKey};
use jmremote_hub_core::devices::{auth_message, decode_hex_exact, pair_commitment, pairing_code};
use jmremote_hub_core::state::ApprovalDecision;
use jmremote_hub_core::{HubConfig, HubHandle};
use serde_json::{json, Value};
use std::time::Duration;

fn key(seed: u8) -> SigningKey {
    SigningKey::from_bytes(&[seed; 32])
}

fn public_hex(k: &SigningKey) -> String {
    hex::encode(k.verifying_key().to_bytes())
}

fn hello_pair_with_key(token: &str, k: &SigningKey) -> Value {
    json!({"v": 1, "type": "auth.hello", "payload": {
        "minV": 1, "maxV": 1, "pairToken": token, "deviceName": "iPhone",
        "devicePublicKey": public_hex(k)}})
}

fn hello_device(device_id: &str, signature: &str) -> Value {
    json!({"v": 1, "type": "auth.hello", "payload": {
        "minV": 1, "maxV": 1, "deviceName": "iPhone",
        "deviceId": device_id, "deviceSignature": signature}})
}

fn sign(k: &SigningKey, hub_id: &str, device_id: &str, challenge: &Value) -> String {
    let c = decode_hex_exact::<32>(challenge["challenge"].as_str().unwrap()).unwrap();
    hex::encode(k.sign(&auth_message(hub_id, device_id, &c)).to_bytes())
}

async fn hub_id(hub: &HubHandle) -> String {
    hub.state.inner.read().await.hub_id.clone()
}

/// Pairs with `k` on an auto-approving hub (remembered); returns the socket and the device id.
async fn pair_remembered(hub: &HubHandle, k: &SigningKey) -> (Ws, String) {
    let token = pair_token(hub).await;
    let mut ws = open_phone_socket(hub).await;
    send(&mut ws, hello_pair_with_key(&token, k)).await;
    let ok = expect_type(&mut ws, "auth.ok").await;
    expect_type(&mut ws, "instances.list").await;
    hub.state.rotate_pair_token().await;
    let device_id = ok["payload"]["deviceId"]
        .as_str()
        .expect("remembered device id")
        .to_string();
    (ws, device_id)
}

async fn reconnect_device(hub: &HubHandle, k: &SigningKey, device_id: &str) -> (Ws, Value) {
    let (mut ws, challenge) = open_phone_socket_with_challenge(hub).await;
    let sig = sign(k, &hub_id(hub).await, device_id, &challenge);
    send(&mut ws, hello_device(device_id, &sig)).await;
    let reply = next_json(&mut ws).await;
    (ws, reply)
}

#[tokio::test]
async fn the_pairing_code_binds_the_device_key() {
    let hub = start(timings(), false).await;
    let k = key(1);
    let token = pair_token(&hub).await;
    let (mut ws, challenge) = open_phone_socket_with_challenge(&hub).await;
    send(&mut ws, hello_pair_with_key(&token, &k)).await;

    let pending = expect_type(&mut ws, "auth.pending").await;
    let nonce = decode_hex_exact::<32>(pending["payload"]["hubNonce"].as_str().unwrap()).unwrap();
    // The nonce is the one the hub committed to before it saw the key.
    assert_eq!(
        hex::encode(pair_commitment(&nonce)),
        challenge["pairCommitment"]
    );
    let expected = pairing_code(&nonce, &k.verifying_key().to_bytes());
    assert_eq!(pending["payload"]["approvalCode"], expected.as_str());
    // A different key gives a different code (what a swapped key would show).
    assert_ne!(
        pairing_code(&nonce, &key(2).verifying_key().to_bytes()),
        expected
    );

    let requests = hub.state.list_pending_approvals().await;
    assert_eq!(requests.len(), 1);
    assert_eq!(requests[0].approval_code, expected);
    assert!(requests[0].can_remember);
    assert!(
        hub.state
            .decide_approval(&requests[0].request_id, true)
            .await
    );

    let ok = expect_type(&mut ws, "auth.ok").await;
    let device_id = ok["payload"]["deviceId"].as_str().unwrap();
    assert!(device_id.starts_with("dev-"));
    let remembered = hub.state.list_remembered_devices().await;
    assert_eq!(remembered.len(), 1);
    assert_eq!(remembered[0].device_id, device_id);
    assert!(remembered[0].connected);
    hub.shutdown().await;
}

#[tokio::test]
async fn approving_without_remember_gives_no_device_id() {
    let hub = start(timings(), false).await;
    let token = pair_token(&hub).await;
    let mut ws = open_phone_socket(&hub).await;
    send(&mut ws, hello_pair_with_key(&token, &key(1))).await;
    expect_type(&mut ws, "auth.pending").await;
    let request = hub.state.list_pending_approvals().await.remove(0);
    hub.state
        .decide_pairing(
            &request.request_id,
            ApprovalDecision::Approve {
                remember: false,
                replace: false,
            },
        )
        .await;
    let ok = expect_type(&mut ws, "auth.ok").await;
    assert!(ok["payload"].get("deviceId").is_none(), "{ok}");
    assert!(hub.state.list_remembered_devices().await.is_empty());
    hub.shutdown().await;
}

#[tokio::test]
async fn a_remembered_device_reconnects_with_a_signature() {
    let hub = start(timings(), true).await;
    let k = key(3);
    let (ws, device_id) = pair_remembered(&hub, &k).await;
    drop(ws);

    let (mut ws, reply) = reconnect_device(&hub, &k, &device_id).await;
    assert_eq!(reply["type"], "auth.ok", "{reply}");
    assert_eq!(reply["payload"]["deviceId"], device_id.as_str());
    expect_type(&mut ws, "instances.list").await;
    hub.shutdown().await;
}

#[tokio::test]
async fn a_wrong_replayed_or_unknown_signature_is_rejected() {
    let hub = start(timings(), true).await;
    let k = key(4);
    let (_paired, device_id) = pair_remembered(&hub, &k).await;
    let hub_id = hub_id(&hub).await;

    // Replay: a signature made for one connection's challenge, sent on another.
    let (_first, first_challenge) = open_phone_socket_with_challenge(&hub).await;
    let old_sig = sign(&k, &hub_id, &device_id, &first_challenge);
    let mut replay = open_phone_socket(&hub).await;
    send(&mut replay, hello_device(&device_id, &old_sig)).await;
    let seen = expect_closed(&mut replay, Duration::from_secs(2)).await;
    assert!(
        seen.iter().any(|m| error_code(m) == "AUTH_INVALID"),
        "{seen:?}"
    );

    // Another key.
    let (mut thief, challenge) = open_phone_socket_with_challenge(&hub).await;
    let sig = sign(&key(5), &hub_id, &device_id, &challenge);
    send(&mut thief, hello_device(&device_id, &sig)).await;
    let seen = expect_closed(&mut thief, Duration::from_secs(2)).await;
    assert!(
        seen.iter().any(|m| error_code(m) == "AUTH_INVALID"),
        "{seen:?}"
    );

    // A device id the hub does not know.
    let unknown = "dev-00000000000000000000000000000000";
    let (mut stranger, challenge) = open_phone_socket_with_challenge(&hub).await;
    let sig = sign(&k, &hub_id, unknown, &challenge);
    send(&mut stranger, hello_device(unknown, &sig)).await;
    let seen = expect_closed(&mut stranger, Duration::from_secs(2)).await;
    assert!(
        seen.iter().any(|m| error_code(m) == "AUTH_INVALID"),
        "{seen:?}"
    );
    hub.shutdown().await;
}

#[tokio::test]
async fn reconnecting_replaces_the_older_connection() {
    let hub = start(timings(), true).await;
    let k = key(6);
    let (mut old, device_id) = pair_remembered(&hub, &k).await;

    let (mut new, reply) = reconnect_device(&hub, &k, &device_id).await;
    assert_eq!(reply["type"], "auth.ok", "{reply}");
    let seen = expect_closed(&mut old, Duration::from_secs(2)).await;
    assert!(
        seen.iter().any(|m| error_code(m) == "SESSION_CONFLICT"),
        "{seen:?}"
    );
    expect_type(&mut new, "instances.list").await;
    let sessions = hub.state.list_connected_clients().await;
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0].device_id.as_deref(), Some(device_id.as_str()));
    hub.shutdown().await;
}

#[tokio::test]
async fn forgetting_a_device_ends_its_session_and_blocks_reconnecting() {
    let hub = start(timings(), true).await;
    let k = key(7);
    let (mut ws, device_id) = pair_remembered(&hub, &k).await;

    assert!(hub.state.forget_device(&device_id).await);
    let seen = expect_closed(&mut ws, Duration::from_secs(2)).await;
    assert!(
        seen.iter().any(|m| error_code(m) == "AUTH_INVALID"),
        "{seen:?}"
    );
    assert!(hub.state.list_remembered_devices().await.is_empty());

    let (mut again, reply) = reconnect_device(&hub, &k, &device_id).await;
    assert_eq!(error_code(&reply), "AUTH_INVALID", "{reply}");
    expect_closed(&mut again, Duration::from_secs(2)).await;
    hub.shutdown().await;
}

#[tokio::test]
async fn remembered_devices_survive_a_restart() {
    let dir = std::env::temp_dir().join(format!("jmremote-devices-it-{}", std::process::id()));
    let path = dir.join("devices.json");
    let _ = std::fs::remove_file(&path);
    let fixed_hub_id = "7c9e6679-7425-40de-944b-e07fc1f90ae7".to_string();
    let config = || HubConfig {
        lan_interface: Some(localhost_iface([255, 0, 0, 0])),
        loopback_port_range: (31000, 31999),
        lan_port_range: (32000, 32999),
        write_lock_file: false,
        auto_approve_for_tests: true,
        hub_id: Some(fixed_hub_id.clone()),
        timings: timings(),
        instance_order_path: None,
        device_store_path: Some(path.clone()),
    };
    let k = key(8);

    let hub = start_with(config()).await;
    let (ws, device_id) = pair_remembered(&hub, &k).await;
    drop(ws);
    hub.shutdown().await;
    let saved = std::fs::read_to_string(&path).expect("devices saved");
    assert!(saved.contains(&device_id));
    // Only the public key is stored.
    assert!(saved.contains(&public_hex(&k)));
    assert!(!saved.contains(&hex::encode(k.to_bytes())));

    let hub = start_with(config()).await;
    let (_ws, reply) = reconnect_device(&hub, &k, &device_id).await;
    assert_eq!(reply["type"], "auth.ok", "{reply}");
    hub.shutdown().await;
    let _ = std::fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------------------------
// Typed pairing code (Home Screen apps cannot scan the QR code over http)
// ---------------------------------------------------------------------------------------------

async fn pair_code(hub: &HubHandle) -> String {
    hub.state.inner.read().await.pair_token.code.clone()
}

fn hello_pair_code(code: &str, k: &SigningKey) -> Value {
    json!({"v": 1, "type": "auth.hello", "payload": {
        "minV": 1, "maxV": 1, "pairCode": code, "deviceName": "iPhone",
        "devicePublicKey": public_hex(k)}})
}

#[tokio::test]
async fn the_typed_code_pairs_like_the_qr_and_uses_it_up() {
    let hub = start(timings(), true).await;
    let code = pair_code(&hub).await;
    let token = pair_token(&hub).await;
    let status = jmremote_hub_core::admin::admin_status(&hub.state).await;
    assert_eq!(status.pair_code, format!("{}-{}", &code[..4], &code[4..]));

    let mut ws = open_phone_socket(&hub).await;
    send(&mut ws, hello_pair_code(&code, &key(9))).await;
    let ok = expect_type(&mut ws, "auth.ok").await;
    assert!(ok["payload"]["deviceId"]
        .as_str()
        .unwrap()
        .starts_with("dev-"));

    // One pairing per QR: the QR's token is used up by the code, and the code by itself.
    let mut qr = open_phone_socket(&hub).await;
    send(&mut qr, hello_pair_with_key(&token, &key(10))).await;
    let seen = expect_closed(&mut qr, Duration::from_secs(2)).await;
    assert!(
        seen.iter().any(|m| error_code(m) == "AUTH_INVALID"),
        "{seen:?}"
    );
    let mut again = open_phone_socket(&hub).await;
    send(&mut again, hello_pair_code(&code, &key(11))).await;
    let seen = expect_closed(&mut again, Duration::from_secs(2)).await;
    assert!(
        seen.iter().any(|m| error_code(m) == "AUTH_INVALID"),
        "{seen:?}"
    );

    // Renewing the QR code gives a new code.
    hub.state.rotate_pair_token().await;
    assert_ne!(pair_code(&hub).await, code);
    hub.shutdown().await;
}

#[tokio::test]
async fn a_wrong_code_is_rejected_and_counts_as_a_failure() {
    let hub = start(timings(), true).await;
    let right = pair_code(&hub).await;
    let wrong = if right == "00000000" {
        "11111111"
    } else {
        "00000000"
    };
    let mut ws = open_phone_socket(&hub).await;
    send(&mut ws, hello_pair_code(wrong, &key(12))).await;
    let seen = expect_closed(&mut ws, Duration::from_secs(2)).await;
    assert!(
        seen.iter().any(|m| error_code(m) == "AUTH_INVALID"),
        "{seen:?}"
    );
    // The right code still works afterwards (a wrong guess does not use it up).
    let mut ok = open_phone_socket(&hub).await;
    send(&mut ok, hello_pair_code(&right, &key(12))).await;
    expect_type(&mut ok, "auth.ok").await;
    hub.shutdown().await;
}

// ---------------------------------------------------------------------------------------------
// Re-pairing the same phone (a new key after its storage was cleared) can replace its old entry
// ---------------------------------------------------------------------------------------------

/// Pairs `k` on a hub that waits for the PC, answering with `decision`; returns the socket and
/// the replace candidates the request listed.
async fn pair_with_decision(
    hub: &HubHandle,
    k: &SigningKey,
    decision: ApprovalDecision,
) -> (Ws, Vec<String>) {
    hub.state.rotate_pair_token().await;
    let token = pair_token(hub).await;
    let mut ws = open_phone_socket(hub).await;
    send(&mut ws, hello_pair_with_key(&token, k)).await;
    expect_type(&mut ws, "auth.pending").await;
    let request = hub.state.list_pending_approvals().await.remove(0);
    let offered = request
        .replaces
        .iter()
        .map(|r| r.device_id.clone())
        .collect();
    assert!(
        hub.state
            .decide_pairing(&request.request_id, decision)
            .await
    );
    expect_type(&mut ws, "auth.ok").await;
    (ws, offered)
}

const REMEMBER_AND_REPLACE: ApprovalDecision = ApprovalDecision::Approve {
    remember: true,
    replace: true,
};

async fn wait_offline(hub: &HubHandle) {
    for _ in 0..100 {
        if hub
            .state
            .list_remembered_devices()
            .await
            .iter()
            .all(|d| !d.connected)
        {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("devices still online");
}

#[tokio::test]
async fn re_pairing_offers_and_replaces_the_old_entry() {
    let hub = start(timings(), false).await;
    let (ws, offered) = pair_with_decision(&hub, &key(20), REMEMBER_AND_REPLACE).await;
    assert!(offered.is_empty(), "nothing to replace the first time");
    let old = hub.state.list_remembered_devices().await[0]
        .device_id
        .clone();
    drop(ws);
    wait_offline(&hub).await;

    // The same phone with cleared storage: same name, same address, a new key.
    let (_ws, offered) = pair_with_decision(&hub, &key(21), REMEMBER_AND_REPLACE).await;
    assert_eq!(offered, std::slice::from_ref(&old));
    let left = hub.state.list_remembered_devices().await;
    assert_eq!(left.len(), 1, "{left:?}");
    assert_ne!(left[0].device_id, old);
    hub.shutdown().await;
}

#[tokio::test]
async fn keeping_the_old_entry_leaves_both() {
    let hub = start(timings(), false).await;
    let (ws, _) = pair_with_decision(&hub, &key(22), REMEMBER_AND_REPLACE).await;
    drop(ws);
    wait_offline(&hub).await;
    let keep = ApprovalDecision::Approve {
        remember: true,
        replace: false,
    };
    let (_ws, offered) = pair_with_decision(&hub, &key(23), keep).await;
    assert_eq!(offered.len(), 1);
    assert_eq!(hub.state.list_remembered_devices().await.len(), 2);
    hub.shutdown().await;
}

#[tokio::test]
async fn an_online_device_is_not_offered_for_replacing() {
    let hub = start(timings(), false).await;
    let (_online, _) = pair_with_decision(&hub, &key(24), REMEMBER_AND_REPLACE).await;
    let (_ws, offered) = pair_with_decision(&hub, &key(25), REMEMBER_AND_REPLACE).await;
    assert!(offered.is_empty(), "an entry in use is never replaced");
    assert_eq!(hub.state.list_remembered_devices().await.len(), 2);
    hub.shutdown().await;
}
