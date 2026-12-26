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

/// Characters of a pairing code: Crockford base32 (no I, L, O or U, so it reads back unambiguously).
pub const PAIR_CODE_ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/// Length of a pairing code (8 characters = 40 bits).
pub const PAIR_CODE_LEN: usize = 8;

/// A pairing code to type in instead of scanning the QR code (e.g. in an iPhone Home Screen app,
/// which cannot use the camera over http). Same lifetime and single use as the pair token.
pub fn generate_pair_code() -> String {
    let mut bytes = [0u8; PAIR_CODE_LEN];
    rand::rng().fill_bytes(&mut bytes);
    bytes
        .iter()
        .map(|b| PAIR_CODE_ALPHABET[(b & 31) as usize] as char)
        .collect()
}

pub fn valid_pair_code(code: &str) -> bool {
    code.len() == PAIR_CODE_LEN && code.bytes().all(|c| PAIR_CODE_ALPHABET.contains(&c))
}

/// `4F7K9QX2` → `4F7K-9QX2` (how the hub window shows it).
pub fn format_pair_code(code: &str) -> String {
    if code.len() == PAIR_CODE_LEN {
        format!("{}-{}", &code[..4], &code[4..])
    } else {
        code.to_string()
    }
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
    let label = sanitize_label(raw, 64);
    if label.is_empty() {
        "Unknown Device".to_string()
    } else {
        label
    }
}

/// Sanitizes a DAW track name before phones see it: strips control & BiDi characters (a name
/// cannot reorder the text around it), caps at `max_chars`, trims. Empty means "unknown".
pub fn sanitize_track_name(raw: &str, max_chars: usize) -> String {
    sanitize_label(raw, max_chars)
}

/// As [`sanitize_track_name`], for the preset name in the instance list.
pub fn sanitize_preset_name(raw: &str, max_chars: usize) -> String {
    sanitize_label(raw, max_chars)
}

fn sanitize_label(raw: &str, max_chars: usize) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|&c| !c.is_control() && !is_bidi_control(c))
        .take(max_chars)
        .collect();
    cleaned.trim().to_string()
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
    /// Whether `peer` is on this interface's IPv4 subnet (by netmask only; no special cases).
    pub fn same_subnet(&self, peer: IpAddr) -> bool {
        match peer {
            IpAddr::V4(v4) => {
                let mask = u32::from(self.netmask);
                (u32::from(self.ip) & mask) == (u32::from(v4) & mask)
            }
            IpAddr::V6(_) => false,
        }
    }
}

/// Returns RFC 1918 private IPv4 interfaces, excluding VPN / virtual adapters where possible.
/// Private IPv4 interfaces phones can reach, best first: the one carrying the default route,
/// then other physical-looking adapters, then virtual machine adapters (VMware, VirtualBox).
/// VPN tunnels and container/WSL switches are left out entirely. The first entry is what the
/// hub uses when the user has not chosen one (docs/01-architecture.md §5).
pub fn list_private_lan_interfaces() -> Vec<LanInterface> {
    let Ok(ifaces) = if_addrs::get_if_addrs() else {
        return Vec::new();
    };
    let candidates = ifaces
        .into_iter()
        .filter(|iface| !iface.is_loopback() && !is_excluded_interface(&iface.name))
        .filter_map(|iface| match iface.addr {
            if_addrs::IfAddr::V4(v4) if is_rfc1918(v4.ip) => Some(LanInterface {
                name: iface.name,
                ip: v4.ip,
                netmask: v4.netmask,
            }),
            _ => None,
        })
        .collect();
    rank_lan_interfaces(candidates, default_route_ipv4())
}

/// VPN tunnels and container / WSL virtual switches: never offered.
fn is_excluded_interface(name: &str) -> bool {
    let lower = name.to_lowercase();
    // Linux names: WireGuard (wg0), Docker networks (br-<id>; a plain br0 can be the real LAN),
    // containers (veth…, podman0, lxcbr0, lxdbr0) and Waydroid.
    if ["wg", "br-", "veth", "podman", "lxc", "lxd", "waydroid"]
        .iter()
        .any(|p| lower.starts_with(p))
    {
        return true;
    }
    [
        "tailscale",
        "wireguard",
        "docker",
        "vethernet",
        "wsl",
        "zerotier",
        "utun",
        "tun",
    ]
    .iter()
    .any(|k| lower.contains(k))
}

/// Virtual machine host adapters: offered for manual choice, but never picked automatically
/// ahead of a real network.
fn is_virtual_machine_interface(name: &str) -> bool {
    let lower = name.to_lowercase();
    [
        "vmware",
        "vmnet",
        "virtualbox",
        "vbox",
        "host-only",
        "hyper-v",
        "parallels",
        "virbr", // libvirt (GNOME Boxes, virt-manager)
    ]
    .iter()
    .any(|k| lower.contains(k))
}

/// Orders candidates: default-route interface first, VM adapters last, otherwise OS order.
fn rank_lan_interfaces(
    mut candidates: Vec<LanInterface>,
    default_route: Option<Ipv4Addr>,
) -> Vec<LanInterface> {
    // Stable sort keeps the OS order within each group.
    candidates.sort_by_key(|i| {
        if Some(i.ip) == default_route {
            0
        } else if is_virtual_machine_interface(&i.name) {
            2
        } else {
            1
        }
    });
    candidates
}

/// The local IPv4 address the OS would use to reach the outside world, i.e. the interface with
/// the default route. Connecting a UDP socket only consults the routing table: no packet is
/// sent (the target is the TEST-NET-3 documentation address).
fn default_route_ipv4() -> Option<Ipv4Addr> {
    let socket = std::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(203, 0, 113, 1), 9)).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if !ip.is_unspecified() => Some(ip),
        _ => None,
    }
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
        // The spec: an empty value counts as unset. The plugins look in the same place
        // (discoverLocalHub in cpp/jmremote-client).
        if let Ok(xdg) = std::env::var("XDG_RUNTIME_DIR") {
            if !xdg.is_empty() {
                return PathBuf::from(xdg).join("jmremote");
            }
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
    create_private_dir(&dir)?;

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

/// Returns the user-private directory for persistent hub settings (`hub-id`).
///
/// Same place as [`user_state_dir`] on Windows and macOS. On Linux the state dir is
/// `$XDG_RUNTIME_DIR` (cleared at logout), so persistent settings go to `$XDG_CONFIG_HOME`.
pub fn user_config_dir() -> PathBuf {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(cfg) = std::env::var("XDG_CONFIG_HOME") {
            if !cfg.is_empty() {
                return PathBuf::from(cfg).join("jmremote");
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join(".config").join("jmremote");
        }
    }
    user_state_dir()
}

pub(crate) fn create_private_dir(dir: &std::path::Path) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

/// Writes a file only this user can read: a temporary file in the same folder, then renamed
/// over `path` (the folder is created private when missing).
pub(crate) fn write_private_file_atomic(
    path: &std::path::Path,
    bytes: &[u8],
) -> std::io::Result<()> {
    let dir = path.parent().unwrap_or_else(|| std::path::Path::new("."));
    create_private_dir(dir)?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".into());
    let tmp = dir.join(format!("{name}.{}.tmp", &generate_token_256()[..16]));
    {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts.open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    #[cfg(target_os = "windows")]
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path)
}

/// Loads the persistent hub id (`hub-id` in [`user_config_dir`]), creating it on first use.
///
/// The id identifies "this PC's hub" to phones across restarts, whichever launcher (Tauri app or
/// CLI) started it. A missing or corrupt file is replaced by a new UUID v4.
pub fn load_or_create_hub_id() -> std::io::Result<String> {
    load_or_create_hub_id_in(&user_config_dir())
}

/// [`load_or_create_hub_id`] in an explicit directory (used by tests).
pub fn load_or_create_hub_id_in(dir: &std::path::Path) -> std::io::Result<String> {
    let path = dir.join("hub-id");
    if let Ok(text) = fs::read_to_string(&path) {
        if let Ok(id) = uuid::Uuid::parse_str(text.trim()) {
            return Ok(id.hyphenated().to_string());
        }
    }
    create_private_dir(dir)?;
    let id = uuid::Uuid::new_v4().hyphenated().to_string();
    let tmp_path = dir.join(format!("hub-id.{}.tmp", &generate_token_256()[..16]));
    {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts.open(&tmp_path)?;
        f.write_all(id.as_bytes())?;
        f.sync_all()?;
    }
    #[cfg(target_os = "windows")]
    if path.exists() {
        let _ = fs::remove_file(&path);
    }
    fs::rename(&tmp_path, &path)?;
    Ok(id)
}

/// An exclusive, per-user lock that a hub holds while it publishes `hub.json`
/// (docs/01-architecture.md §4). Held by an OS file lock on `hub.lock` (LockFileEx on Windows,
/// flock on Unix), so it is released automatically if the process dies.
#[derive(Debug)]
pub struct HubInstanceLock {
    _file: fs::File,
}

/// Takes the per-user hub lock in [`user_state_dir`].
///
/// Fails with [`std::io::ErrorKind::ResourceBusy`] when another hub (Tauri app or CLI) of the
/// same user is running.
pub fn acquire_hub_instance_lock() -> std::io::Result<HubInstanceLock> {
    acquire_hub_instance_lock_in(&user_state_dir())
}

/// [`acquire_hub_instance_lock`] in an explicit directory (used by tests).
pub fn acquire_hub_instance_lock_in(dir: &std::path::Path) -> std::io::Result<HubInstanceLock> {
    create_private_dir(dir)?;
    let mut opts = fs::OpenOptions::new();
    opts.read(true).write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let file = opts.open(dir.join("hub.lock"))?;
    match file.try_lock() {
        Ok(()) => Ok(HubInstanceLock { _file: file }),
        Err(fs::TryLockError::WouldBlock) => Err(std::io::Error::new(
            std::io::ErrorKind::ResourceBusy,
            ALREADY_RUNNING_MESSAGE,
        )),
        Err(fs::TryLockError::Error(e)) => Err(e),
    }
}

/// Error text for a second hub of the same user.
pub const ALREADY_RUNNING_MESSAGE: &str =
    "Another JmRemote Hub (app or CLI) is already running for this user";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pair_codes_are_eight_unambiguous_characters() {
        for _ in 0..200 {
            let code = generate_pair_code();
            assert!(valid_pair_code(&code), "{code}");
            assert!(!code.contains(['I', 'L', 'O', 'U']));
        }
        assert_eq!(format_pair_code("4F7K9QX2"), "4F7K-9QX2");
        assert!(
            !valid_pair_code("4f7k9qx2"),
            "lower case is normalised by the phone"
        );
        assert!(!valid_pair_code("4F7K-9QX2"));
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "jmremote-test-{tag}-{}",
            &generate_token_256()[..8]
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_hub_id_is_created_once_and_reused() {
        let dir = temp_dir("hubid");
        let first = load_or_create_hub_id_in(&dir).unwrap();
        assert!(uuid::Uuid::parse_str(&first).is_ok());
        assert_eq!(load_or_create_hub_id_in(&dir).unwrap(), first);
        // A corrupt file is replaced by a fresh id.
        fs::write(dir.join("hub-id"), "not-a-uuid").unwrap();
        let replaced = load_or_create_hub_id_in(&dir).unwrap();
        assert_ne!(replaced, first);
        assert!(uuid::Uuid::parse_str(&replaced).is_ok());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_instance_lock_is_exclusive_and_released_on_drop() {
        let dir = temp_dir("lock");
        let lock = acquire_hub_instance_lock_in(&dir).unwrap();
        let second = acquire_hub_instance_lock_in(&dir).unwrap_err();
        assert_eq!(second.kind(), std::io::ErrorKind::ResourceBusy);
        drop(lock);
        let again = acquire_hub_instance_lock_in(&dir);
        assert!(again.is_ok());
        drop(again);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_sanitize_device_name_strips_bidi_and_controls() {
        let dirty = "iPhone\u{202E}evil\n\t Safari";
        let clean = sanitize_device_name(dirty);
        assert_eq!(clean, "iPhoneevil Safari");
    }

    #[test]
    fn test_interface_ranking_prefers_default_route_and_demotes_vm_adapters() {
        let iface = |name: &str, ip: [u8; 4]| LanInterface {
            name: name.into(),
            ip: Ipv4Addr::from(ip),
            netmask: Ipv4Addr::new(255, 255, 255, 0),
        };
        let os_order = vec![
            iface("VMware Network Adapter VMnet1", [192, 168, 59, 1]),
            iface("Ethernet 3", [192, 168, 56, 1]),
            iface("Wi-Fi", [192, 168, 11, 3]),
            iface("VirtualBox Host-Only Network", [192, 168, 99, 1]),
        ];
        let ranked = rank_lan_interfaces(os_order.clone(), Some(Ipv4Addr::new(192, 168, 11, 3)));
        let names: Vec<&str> = ranked.iter().map(|i| i.name.as_str()).collect();
        assert_eq!(
            names,
            [
                "Wi-Fi",
                "Ethernet 3",
                "VMware Network Adapter VMnet1",
                "VirtualBox Host-Only Network"
            ]
        );
        // Without a default route: physical-looking first, VM adapters last.
        let ranked = rank_lan_interfaces(os_order, None);
        assert_eq!(ranked[0].name, "Ethernet 3");
        assert!(is_excluded_interface("Tailscale"));
        assert!(!is_excluded_interface("Wi-Fi"));
        for name in ["wg0", "br-1f2e3d4c5b6a", "vethab12", "docker0", "podman0"] {
            assert!(is_excluded_interface(name), "{name}");
        }
        for name in ["eth0", "enp3s0", "wlan0", "wlp2s0", "br0"] {
            assert!(!is_excluded_interface(name), "{name}");
            assert!(!is_virtual_machine_interface(name), "{name}");
        }
        assert!(is_virtual_machine_interface("virbr0"));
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
