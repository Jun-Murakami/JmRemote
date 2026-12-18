//! Remembered devices (docs/02-protocol.md §4.1, docs/03-security.md).
//!
//! A phone that the user approved with "Remember this device" reconnects later without the QR
//! code. It holds an Ed25519 key; the hub keeps only the public key, so the hub's file holds no
//! secret and nothing secret crosses the network:
//!
//! - Pairing: the hub commits to a random `hubNonce` (`auth.challenge.pairCommitment`) before it
//!   sees the phone's public key, then reveals it (`auth.pending.hubNonce`). Both screens show a
//!   code derived from the nonce and the key ([`pairing_code`]), so a key swapped in on the way
//!   gives a different code and the user rejects it.
//! - Reconnecting: the phone signs a fresh `auth.challenge.challenge` ([`auth_message`]); the hub
//!   verifies it with the stored public key ([`verify_device_signature`]).

use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Domain of the pairing code hash.
pub const PAIR_CODE_DOMAIN: &[u8] = b"jmremote-pair-v1";
/// Domain of the signed reconnect message.
pub const AUTH_SIGNATURE_DOMAIN: &[u8] = b"jmremote-auth-v1";
/// File name of the remembered devices in [`crate::security::user_config_dir`].
pub const DEVICES_FILE_NAME: &str = "devices.json";
/// Most devices remembered; beyond it the one seen longest ago is forgotten.
pub const MAX_REMEMBERED_DEVICES: usize = 32;
/// A device not seen for this long is forgotten (30 days).
pub const FORGET_AFTER_SECS: u64 = 30 * 24 * 60 * 60;

/// Where the Tauri app and the CLI keep remembered devices.
pub fn default_device_store_path() -> PathBuf {
    crate::security::user_config_dir().join(DEVICES_FILE_NAME)
}

pub fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn random_32() -> [u8; 32] {
    let mut b = [0u8; 32];
    rand::rng().fill_bytes(&mut b);
    b
}

/// `"dev-"` + 16 random bytes in hex.
pub fn new_device_id() -> String {
    let mut b = [0u8; 16];
    rand::rng().fill_bytes(&mut b);
    format!("dev-{}", hex::encode(b))
}

pub fn valid_device_id(id: &str) -> bool {
    id.len() == 36
        && id.starts_with("dev-")
        && id[4..]
            .bytes()
            .all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'))
}

/// Lower-case hex of exactly `n` bytes.
pub fn decode_hex_exact<const N: usize>(s: &str) -> Option<[u8; N]> {
    if s.len() != N * 2 || !s.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f')) {
        return None;
    }
    let mut out = [0u8; N];
    hex::decode_to_slice(s, &mut out).ok()?;
    Some(out)
}

/// SHA-256 of the hub nonce (`auth.challenge.pairCommitment`).
pub fn pair_commitment(hub_nonce: &[u8; 32]) -> [u8; 32] {
    Sha256::digest(hub_nonce).into()
}

/// The 6-digit code both screens show while pairing: SHA-256(domain ‖ hubNonce ‖ publicKey),
/// first 4 bytes big-endian mod 1,000,000, as `ddd-ddd`.
pub fn pairing_code(hub_nonce: &[u8; 32], device_public_key: &[u8; 32]) -> String {
    let mut h = Sha256::new();
    h.update(PAIR_CODE_DOMAIN);
    h.update(hub_nonce);
    h.update(device_public_key);
    let d = h.finalize();
    let n = u32::from_be_bytes([d[0], d[1], d[2], d[3]]) % 1_000_000;
    format!("{:03}-{:03}", n / 1000, n % 1000)
}

/// `domain ‖ 0 ‖ hubId ‖ 0 ‖ deviceId ‖ 0 ‖ challenge`: what a reconnect signs.
pub fn auth_message(hub_id: &str, device_id: &str, challenge: &[u8; 32]) -> Vec<u8> {
    let mut m =
        Vec::with_capacity(AUTH_SIGNATURE_DOMAIN.len() + hub_id.len() + device_id.len() + 35);
    m.extend_from_slice(AUTH_SIGNATURE_DOMAIN);
    m.push(0);
    m.extend_from_slice(hub_id.as_bytes());
    m.push(0);
    m.extend_from_slice(device_id.as_bytes());
    m.push(0);
    m.extend_from_slice(challenge);
    m
}

/// Checks a reconnect signature (strict: no malleable signatures or weak keys).
pub fn verify_device_signature(
    public_key: &[u8; 32],
    hub_id: &str,
    device_id: &str,
    challenge: &[u8; 32],
    signature: &[u8; 64],
) -> bool {
    let Ok(key) = ed25519_dalek::VerifyingKey::from_bytes(public_key) else {
        return false;
    };
    if key.is_weak() {
        return false;
    }
    let sig = ed25519_dalek::Signature::from_bytes(signature);
    key.verify_strict(&auth_message(hub_id, device_id, challenge), &sig)
        .is_ok()
}

/// A device the user chose to remember. Holds no secret.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RememberedDevice {
    pub device_id: String,
    pub name: String,
    /// Ed25519 public key, hex.
    pub public_key: String,
    /// Unix seconds.
    pub created_at: u64,
    /// Unix seconds of the last pairing or reconnect.
    pub last_seen_at: u64,
    /// LAN address of the last pairing or reconnect: with the name, how a re-paired phone (a
    /// new key after its storage was cleared) is matched to its old entry, for the PC to replace.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_ip: Option<String>,
}

impl RememberedDevice {
    fn is_valid(&self) -> bool {
        valid_device_id(&self.device_id)
            && decode_hex_exact::<32>(&self.public_key).is_some()
            && self.name.chars().count() <= 64
    }

    pub fn public_key_bytes(&self) -> Option<[u8; 32]> {
        decode_hex_exact::<32>(&self.public_key)
    }
}

#[derive(Serialize, Deserialize)]
struct DevicesFile {
    devices: Vec<serde_json::Value>,
}

/// The remembered devices.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct DeviceStore {
    devices: Vec<RememberedDevice>,
}

impl DeviceStore {
    pub fn devices(&self) -> &[RememberedDevice] {
        &self.devices
    }

    pub fn get(&self, device_id: &str) -> Option<&RememberedDevice> {
        self.devices.iter().find(|d| d.device_id == device_id)
    }

    /// Remembers a device (the same public key again updates its name), forgetting the device
    /// seen longest ago when full. Returns its id.
    pub fn remember(&mut self, name: &str, public_key_hex: &str, now: u64, ip: &str) -> String {
        if let Some(d) = self
            .devices
            .iter_mut()
            .find(|d| d.public_key == public_key_hex)
        {
            d.name = name.to_string();
            d.last_seen_at = now;
            d.last_ip = Some(ip.to_string());
            return d.device_id.clone();
        }
        let device_id = new_device_id();
        self.devices.push(RememberedDevice {
            device_id: device_id.clone(),
            name: name.to_string(),
            public_key: public_key_hex.to_string(),
            created_at: now,
            last_seen_at: now,
            last_ip: Some(ip.to_string()),
        });
        while self.devices.len() > MAX_REMEMBERED_DEVICES {
            if let Some((i, _)) = self
                .devices
                .iter()
                .enumerate()
                .filter(|(_, d)| d.device_id != device_id)
                .min_by_key(|(_, d)| d.last_seen_at)
            {
                self.devices.remove(i);
            } else {
                break;
            }
        }
        device_id
    }

    pub fn touch(&mut self, device_id: &str, now: u64, ip: &str) {
        if let Some(d) = self.devices.iter_mut().find(|d| d.device_id == device_id) {
            d.last_seen_at = now;
            d.last_ip = Some(ip.to_string());
        }
    }

    /// Entries a phone pairing now probably replaces: the same name from the same address, with
    /// another key (its storage was cleared, e.g. the Home Screen icon was added again).
    pub fn replace_candidates(
        &self,
        name: &str,
        ip: &str,
        public_key_hex: &str,
    ) -> Vec<&RememberedDevice> {
        self.devices
            .iter()
            .filter(|d| {
                d.name == name && d.last_ip.as_deref() == Some(ip) && d.public_key != public_key_hex
            })
            .collect()
    }

    pub fn forget(&mut self, device_id: &str) -> bool {
        let before = self.devices.len();
        self.devices.retain(|d| d.device_id != device_id);
        self.devices.len() != before
    }

    /// Forgets devices not seen for [`FORGET_AFTER_SECS`]. Returns whether any went.
    pub fn expire(&mut self, now: u64) -> bool {
        let before = self.devices.len();
        self.devices
            .retain(|d| now.saturating_sub(d.last_seen_at) <= FORGET_AFTER_SECS);
        self.devices.len() != before
    }

    /// Reads the file; a missing or unreadable file is empty, invalid entries are dropped.
    pub fn load(path: &Path) -> Self {
        let Ok(text) = std::fs::read_to_string(path) else {
            return Self::default();
        };
        let Ok(file) = serde_json::from_str::<DevicesFile>(&text) else {
            return Self::default();
        };
        let mut devices: Vec<RememberedDevice> = Vec::new();
        for v in file.devices {
            if let Ok(d) = serde_json::from_value::<RememberedDevice>(v) {
                if d.is_valid()
                    && !devices
                        .iter()
                        .any(|e| e.device_id == d.device_id || e.public_key == d.public_key)
                {
                    devices.push(d);
                }
            }
        }
        devices.truncate(MAX_REMEMBERED_DEVICES);
        let mut store = Self { devices };
        store.expire(now_unix());
        store
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        let file = DevicesFile {
            devices: self
                .devices
                .iter()
                .filter_map(|d| serde_json::to_value(d).ok())
                .collect(),
        };
        let json = serde_json::to_string_pretty(&file).map_err(std::io::Error::other)?;
        crate::security::write_private_file_atomic(path, json.as_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn fixture(name: &str) -> Value {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../protocol/fixtures/crypto")
            .join(name);
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap()
    }

    fn h32(v: &Value) -> [u8; 32] {
        decode_hex_exact::<32>(v.as_str().unwrap()).unwrap()
    }

    #[test]
    fn pairing_code_matches_the_shared_vectors() {
        for c in fixture("pairing-code.json")["cases"].as_array().unwrap() {
            let nonce = h32(&c["hubNonce"]);
            let key = h32(&c["devicePublicKey"]);
            assert_eq!(hex::encode(pair_commitment(&nonce)), c["pairCommitment"]);
            assert_eq!(pairing_code(&nonce, &key), c["approvalCode"]);
        }
    }

    #[test]
    fn signature_matches_the_shared_vectors() {
        use ed25519_dalek::Signer;
        for c in fixture("device-auth.json")["cases"].as_array().unwrap() {
            let secret = h32(&c["secretKey"]);
            let public = h32(&c["publicKey"]);
            let challenge = h32(&c["challenge"]);
            let hub_id = c["hubId"].as_str().unwrap();
            let device_id = c["deviceId"].as_str().unwrap();
            let sig = decode_hex_exact::<64>(c["signature"].as_str().unwrap()).unwrap();

            let message = auth_message(hub_id, device_id, &challenge);
            assert_eq!(hex::encode(&message), c["message"]);
            let signing = ed25519_dalek::SigningKey::from_bytes(&secret);
            assert_eq!(signing.verifying_key().to_bytes(), public);
            assert_eq!(signing.sign(&message).to_bytes(), sig, "deterministic");
            assert!(verify_device_signature(
                &public, hub_id, device_id, &challenge, &sig
            ));

            // Another challenge, hub or device id fails.
            let mut other = challenge;
            other[0] ^= 1;
            assert!(!verify_device_signature(
                &public, hub_id, device_id, &other, &sig
            ));
            assert!(!verify_device_signature(
                &public,
                "other-hub",
                device_id,
                &challenge,
                &sig
            ));
            assert!(!verify_device_signature(
                &public,
                hub_id,
                "dev-00000000000000000000000000000000",
                &challenge,
                &sig
            ));
            let mut bad = sig;
            bad[10] ^= 1;
            assert!(!verify_device_signature(
                &public, hub_id, device_id, &challenge, &bad
            ));
        }
    }

    #[test]
    fn remember_reuses_a_known_key_and_caps_the_list() {
        let mut store = DeviceStore::default();
        let key = |i: usize| format!("{i:064x}");
        let a = store.remember("Phone", &key(1), 10, "10.0.0.2");
        assert!(valid_device_id(&a));
        assert_eq!(store.remember("Renamed", &key(1), 20, "10.0.0.2"), a);
        assert_eq!(store.get(&a).unwrap().name, "Renamed");
        assert_eq!(store.get(&a).unwrap().last_seen_at, 20);

        for i in 2..=MAX_REMEMBERED_DEVICES + 1 {
            store.remember("P", &key(i), 100 + i as u64, "10.0.0.2");
        }
        assert_eq!(store.devices().len(), MAX_REMEMBERED_DEVICES);
        // The one seen longest ago (a, at 20) went.
        assert!(store.get(&a).is_none());
    }

    #[test]
    fn replace_candidates_are_the_same_name_from_the_same_address_with_another_key() {
        let mut store = DeviceStore::default();
        let key = |i: usize| format!("{i:064x}");
        let old = store.remember("iPhone (Home Screen)", &key(1), 10, "10.0.0.2");
        store.remember("iPhone (Safari)", &key(2), 10, "10.0.0.2");
        store.remember("iPhone (Home Screen)", &key(3), 10, "10.0.0.9");
        let found: Vec<&str> = store
            .replace_candidates("iPhone (Home Screen)", "10.0.0.2", &key(4))
            .iter()
            .map(|d| d.device_id.as_str())
            .collect();
        assert_eq!(found, [old.as_str()]);
        // The same key is the same entry, not a replacement.
        assert!(store
            .replace_candidates("iPhone (Home Screen)", "10.0.0.2", &key(1))
            .is_empty());
    }

    #[test]
    fn devices_unseen_for_30_days_are_forgotten() {
        let mut store = DeviceStore::default();
        let id = store.remember("Phone", &format!("{:064x}", 7), 1_000, "10.0.0.2");
        assert!(!store.expire(1_000 + FORGET_AFTER_SECS));
        assert!(store.expire(1_001 + FORGET_AFTER_SECS));
        assert!(store.get(&id).is_none());
    }

    #[test]
    fn saves_and_loads_and_drops_bad_entries() {
        let dir = std::env::temp_dir().join(format!(
            "jmremote-devices-test-{}",
            &crate::security::generate_token_256()[..12]
        ));
        let path = dir.join(DEVICES_FILE_NAME);
        assert_eq!(DeviceStore::load(&path), DeviceStore::default());

        let mut store = DeviceStore::default();
        let id = store.remember("Phone", &format!("{:064x}", 9), now_unix(), "10.0.0.2");
        store.save(&path).expect("save");
        let loaded = DeviceStore::load(&path);
        assert_eq!(loaded, store);
        assert!(loaded.get(&id).is_some());

        std::fs::write(
            &path,
            r#"{"devices":[{"deviceId":"nope","name":"x","publicKey":"00","createdAt":0,"lastSeenAt":0}]}"#,
        )
        .unwrap();
        assert!(DeviceStore::load(&path).devices().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
