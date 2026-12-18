use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::net::{IpAddr, Ipv4Addr};
use std::path::PathBuf;
use subtle::ConstantTimeEq;

/// Generates a 256-bit cryptographically random hex token.
pub fn generate_token_256() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

/// Generates a 6-digit approval code like "482-915".
pub fn generate_approval_code() -> String {
    let mut bytes = [0u8; 4];
    rand::rng().fill_bytes(&mut bytes);
    let n = u32::from_le_bytes(bytes) % 1_000_000;
    format!("{:03}-{:03}", n / 1000, n % 1000)
}

/// Constant-time string comparison.
pub fn ct_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.as_bytes().ct_eq(b.as_bytes()).into()
}

/// Sanitizes untrusted deviceName: strips control & BiDi characters, caps at 64 chars.
pub fn sanitize_device_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|&c| !c.is_control() && !is_bidi_control(c))
        .take(64)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "Unknown Device".to_string()
    } else {
        trimmed.to_string()
    }
}

fn is_bidi_control(c: char) -> bool {
    matches!(
        c as u32,
        0x200E | 0x200F | 0x202A..=0x202E | 0x2066..=0x2069 | 0x061C
    )
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanInterface {
    pub name: String,
    pub ip: Ipv4Addr,
    pub netmask: Ipv4Addr,
}

impl LanInterface {
    pub fn same_subnet(&self, peer: IpAddr) -> bool {
        match peer {
            IpAddr::V4(v4) => {
                if v4.is_loopback() && self.ip.is_loopback() {
                    return true;
                }
                let mask = u32::from(self.netmask);
                (u32::from(self.ip) & mask) == (u32::from(v4) & mask)
            }
            IpAddr::V6(_) => false,
        }
    }
}

/// Returns RFC 1918 private IPv4 interfaces, excluding VPN / virtual adapters where possible.
pub fn list_private_lan_interfaces() -> Vec<LanInterface> {
    let mut results = Vec::new();
    let Ok(ifaces) = if_addrs::get_if_addrs() else {
        return results;
    };
    for iface in ifaces {
        if iface.is_loopback() {
            continue;
        }
        let lower = iface.name.to_lowercase();
        if lower.contains("tailscale")
            || lower.contains("wireguard")
            || lower.contains("docker")
            || lower.contains("vethernet")
            || lower.contains("wsl")
            || lower.contains("zerotier")
            || lower.contains("utun")
            || lower.contains("tun")
        {
            continue;
        }
        if let if_addrs::IfAddr::V4(v4) = iface.addr {
            if is_rfc1918(v4.ip) {
                results.push(LanInterface {
                    name: iface.name,
                    ip: v4.ip,
                    netmask: v4.netmask,
                });
            }
        }
    }
    results
}

pub fn is_rfc1918(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168)
}

/// Strict Host header check (exact match, ignores X-Forwarded-Host).
pub fn verify_exact_host(host_header: Option<&str>, expected_host: &str) -> bool {
    match host_header {
        Some(h) => h.eq_ignore_ascii_case(expected_host),
        None => false,
    }
}

/// Strict Origin check for /client WS: must be present and exact match.
pub fn verify_client_origin(origin_header: Option<&str>, expected_origin: &str) -> bool {
    match origin_header {
        Some(o) if !o.eq_ignore_ascii_case("null") => o.eq_ignore_ascii_case(expected_origin),
        _ => false,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubLockInfo {
    pub pid: u32,
    pub loopback_port: u16,
    pub local_secret: String,
    pub lan_url: String,
    pub hub_id: String,
}

/// Returns user-private directory for hub.json (never shared /tmp).
pub fn user_state_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            return PathBuf::from(local).join("JmRemote");
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("JmRemote");
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(xdg) = std::env::var("XDG_RUNTIME_DIR") {
            return PathBuf::from(xdg).join("jmremote");
        }
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home)
                .join(".local")
                .join("state")
                .join("jmremote");
        }
    }
    std::env::temp_dir().join("jmremote-fallback")
}

/// Atomically writes hub.json into user-private directory.
pub fn write_hub_lock_file(info: &HubLockInfo) -> std::io::Result<PathBuf> {
    let dir = user_state_dir();
    fs::create_dir_all(&dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
    }

    let tmp_name = format!("hub.{}.tmp", &generate_token_256()[..16]);
    let tmp_path = dir.join(tmp_name);
    let final_path = dir.join("hub.json");

    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }

    let json = serde_json::to_vec_pretty(info).map_err(std::io::Error::other)?;
    {
        let mut f = opts.open(&tmp_path)?;
        f.write_all(&json)?;
        f.sync_all()?;
    }

    // On Windows, rename fails if target exists; remove stale target before rename.
    #[cfg(target_os = "windows")]
    if final_path.exists() {
        let _ = fs::remove_file(&final_path);
    }
    fs::rename(&tmp_path, &final_path)?;
    Ok(final_path)
}

pub fn remove_hub_lock_file() {
    let path = user_state_dir().join("hub.json");
    let _ = fs::remove_file(path);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_device_name_strips_bidi_and_controls() {
        let dirty = "iPhone\u{202E}evil\n\t Safari";
        let clean = sanitize_device_name(dirty);
        assert_eq!(clean, "iPhoneevil Safari");
    }

    #[test]
    fn test_rfc1918_and_subnet() {
        assert!(is_rfc1918(Ipv4Addr::new(192, 168, 1, 10)));
        assert!(is_rfc1918(Ipv4Addr::new(10, 0, 0, 5)));
        assert!(is_rfc1918(Ipv4Addr::new(172, 16, 0, 1)));
        assert!(!is_rfc1918(Ipv4Addr::new(100, 64, 0, 1))); // Tailscale CGNAT
        assert!(!is_rfc1918(Ipv4Addr::new(8, 8, 8, 8)));

        let iface = LanInterface {
            name: "Wi-Fi".into(),
            ip: Ipv4Addr::new(192, 168, 1, 10),
            netmask: Ipv4Addr::new(255, 255, 255, 0),
        };
        assert!(iface.same_subnet(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 42))));
        assert!(!iface.same_subnet(IpAddr::V4(Ipv4Addr::new(192, 168, 2, 42))));
    }

    #[test]
    fn test_host_and_origin_checks() {
        assert!(verify_exact_host(
            Some("192.168.1.10:8765"),
            "192.168.1.10:8765"
        ));
        assert!(!verify_exact_host(
            Some("192.168.1.10.evil.com"),
            "192.168.1.10:8765"
        ));
        assert!(verify_client_origin(
            Some("http://192.168.1.10:8765"),
            "http://192.168.1.10:8765"
        ));
        assert!(!verify_client_origin(
            Some("null"),
            "http://192.168.1.10:8765"
        ));
        assert!(!verify_client_origin(None, "http://192.168.1.10:8765"));
    }
}
