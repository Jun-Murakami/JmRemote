//! Development and debugging launcher for the hub. **Not distributed**: end users run the Tauri
//! app (`apps/hub-tauri`). Both share the hub id and the per-user instance lock, so only one of
//! them runs at a time.
//!
//! Everything happens in this terminal: the QR code is drawn here and connection requests are
//! approved by typing `y`. The hub has no HTTP management interface, so no browser can reach
//! management functions.
//!
//! A connection request is answered with `y` (approve and remember the device, so it reconnects
//! without the QR code, replacing the older entries listed for the same phone), `o` (approve
//! once) or anything else (reject).
//!
//! Commands while running:
//!   r      renew the QR code (needed again after a phone has paired)
//!   s      show phones, remembered devices and plugins
//!   d <n>  disconnect phone number n (as listed by `s`)
//!   f <n>  forget remembered device number n (as listed by `s`)
//!   q      quit (Ctrl+C works too)

use jmremote_hub_core::admin::{admin_status, qr_terminal};
use jmremote_hub_core::devices::default_device_store_path;
use jmremote_hub_core::order::default_instance_order_path;
use jmremote_hub_core::security::{list_private_lan_interfaces, load_or_create_hub_id};
use jmremote_hub_core::state::{ApprovalDecision, HubState};
use jmremote_hub_core::{start_hub, HubConfig};
use std::collections::HashSet;
use std::io::Write;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};

const HELP: &str =
    "Commands: r = renew QR code, s = status, d <n> = disconnect device n, f <n> = forget remembered device n, q = quit";

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "warn".into()),
        )
        .init();

    println!(
        "=== JmRemote Hub CLI {} (development) ===",
        env!("CARGO_PKG_VERSION")
    );
    let ifaces = list_private_lan_interfaces();
    if ifaces.is_empty() {
        eprintln!("Warning: no private IPv4 LAN interface found; falling back to 127.0.0.1");
    } else {
        println!("Private LAN interfaces (the first one is used):");
        for (idx, iface) in ifaces.iter().enumerate() {
            println!("  [{idx}] {} ({})", iface.name, iface.ip);
        }
    }

    let hub_id = match load_or_create_hub_id() {
        Ok(id) => Some(id),
        Err(e) => {
            eprintln!("Warning: could not read or save the hub id ({e}); using a temporary one");
            None
        }
    };

    let hub = match start_hub(HubConfig {
        lan_interface: ifaces.into_iter().next(),
        hub_id,
        instance_order_path: Some(default_instance_order_path()),
        device_store_path: Some(default_device_store_path()),
        ..HubConfig::default()
    })
    .await
    {
        Ok(h) => h,
        Err(e) if e.kind() == std::io::ErrorKind::ResourceBusy => {
            eprintln!("{e}. Quit the other hub (JmRemote Hub app or another CLI) first.");
            std::process::exit(2);
        }
        Err(e) => {
            eprintln!("Failed to start JmRemote Hub: {e}");
            std::process::exit(1);
        }
    };

    println!(
        "\nPlugins connect to ws://127.0.0.1:{}/plugin",
        hub.loopback_port
    );
    print_qr(&hub.qr_url, &pair_code_of(&hub.state).await);
    println!("{HELP}\n");

    let state = hub.state.clone();
    run_console(&state).await;

    println!("\nShutting down JmRemote Hub...");
    hub.shutdown().await;
    // Reading stdin happens on a blocking thread that cannot be cancelled; exit explicitly so the
    // process does not wait for one more line.
    std::process::exit(0);
}

fn print_qr(url: &str, code: &str) {
    println!("\nScan with the camera of a phone or tablet (each QR code pairs one device):\n");
    println!("{}", qr_terminal(url));
    println!("  {url}");
    println!("  Or enter this code in the JmRemote page (e.g. a Home Screen app): {code}\n");
}

async fn pair_code_of(state: &HubState) -> String {
    jmremote_hub_core::security::format_pair_code(&state.inner.read().await.pair_token.code)
}

/// Resolves when the console window is closed (Windows gives the process a few seconds, enough
/// for the ordered shutdown that deletes `hub.json`). Never resolves elsewhere.
async fn console_closed() {
    #[cfg(windows)]
    {
        if let Ok(mut close) = tokio::signal::windows::ctrl_close() {
            close.recv().await;
            return;
        }
    }
    std::future::pending::<()>().await
}

fn prompt() {
    print!("> ");
    let _ = std::io::stdout().flush();
}

/// The interactive loop: announces connection requests one at a time and reads answers and
/// commands from stdin. Returns on `q`, Ctrl+C, or when stdin closes and Ctrl+C follows.
async fn run_console(state: &HubState) {
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    let mut stdin_open = true;
    // The request currently waiting for y/n, and every request already announced.
    let mut asking: Option<String> = None;
    let mut announced: HashSet<String> = HashSet::new();
    let mut tick = tokio::time::interval(Duration::from_millis(250));
    prompt();

    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => return,
            _ = console_closed() => return,
            _ = tick.tick() => {
                let pending = state.list_pending_approvals().await;
                if let Some(id) = &asking {
                    if !pending.iter().any(|p| &p.request_id == id) {
                        println!("\nThe request expired before it was answered.");
                        asking = None;
                        prompt();
                    }
                }
                if asking.is_none() {
                    if let Some(p) = pending.iter().find(|p| !announced.contains(&p.request_id)) {
                        announced.insert(p.request_id.clone());
                        asking = Some(p.request_id.clone());
                        println!("\n*** Connection request from {} ({})", p.device_name, p.peer_ip);
                        println!("    Code shown on the device: {}", p.approval_code);
                        for old in &p.replaces {
                            println!("    Replaces the older entry of this device: {}", old.name);
                        }
                        if p.can_remember {
                            print!("    Approve only if the codes match. Approve and remember (y), approve once (o), reject (N)? ");
                        } else {
                            print!("    Approve only if the codes match. Approve? [y/N] ");
                        }
                        let _ = std::io::stdout().flush();
                    }
                }
            }
            line = lines.next_line(), if stdin_open => {
                let text = match line {
                    Ok(Some(text)) => text,
                    _ => {
                        // stdin closed (e.g. run in the background): keep serving until Ctrl+C.
                        stdin_open = false;
                        continue;
                    }
                };
                let text = text.trim();
                if let Some(request_id) = asking.take() {
                    let decision = match text {
                        "y" | "Y" | "yes" | "Yes" => ApprovalDecision::Approve {
                            remember: true,
                            replace: true,
                        },
                        "o" | "O" | "once" => ApprovalDecision::Approve {
                            remember: false,
                            replace: false,
                        },
                        _ => ApprovalDecision::Reject,
                    };
                    let approve = decision != ApprovalDecision::Reject;
                    if state.decide_pairing(&request_id, decision).await {
                        println!("{}", if approve { "Approved." } else { "Rejected." });
                        if approve {
                            println!("Type r to renew the QR code before pairing another device.");
                        }
                    } else {
                        println!("The request expired before it was answered.");
                    }
                    prompt();
                    continue;
                }
                match text.split_whitespace().collect::<Vec<_>>().as_slice() {
                    [] => {}
                    ["q"] | ["quit"] => return,
                    ["r"] => {
                        let url = state.rotate_pair_token().await;
                        print_qr(&url, &pair_code_of(state).await);
                    }
                    ["s"] => print_status(state).await,
                    ["d", n] => disconnect(state, n).await,
                    ["f", n] => forget(state, n).await,
                    _ => println!("{HELP}"),
                }
                prompt();
            }
        }
    }
}

async fn print_status(state: &HubState) {
    let status = admin_status(state).await;
    println!(
        "Listening on {} ({})",
        status.lan_url, status.lan_interface.name
    );
    println!(
        "QR code: {}",
        if status.pair_token_used {
            "used (type r to renew)"
        } else {
            "ready"
        }
    );
    if status.connected_clients.is_empty() {
        println!("Devices: none");
    } else {
        println!("Devices:");
        for (i, c) in status.connected_clients.iter().enumerate() {
            let online = if c.connected { "online" } else { "offline" };
            println!("  {}. {} ({}) {online}", i + 1, c.device_name, c.peer_ip);
        }
    }
    if status.remembered_devices.is_empty() {
        println!("Remembered devices: none");
    } else {
        println!("Remembered devices (reconnect without the QR code):");
        let now = jmremote_hub_core::devices::now_unix();
        for (i, d) in status.remembered_devices.iter().enumerate() {
            let seen = if d.connected {
                "online".to_string()
            } else {
                let days = now.saturating_sub(d.last_seen_at) / 86_400;
                match days {
                    0 => "seen today".to_string(),
                    1 => "seen 1 day ago".to_string(),
                    n => format!("seen {n} days ago"),
                }
            };
            println!("  {}. {} {seen}", i + 1, d.name);
        }
    }
    if status.instances.is_empty() {
        println!("Plugins: none");
    } else {
        println!("Plugins:");
        for i in &status.instances {
            let name = if !i.nickname.is_empty() {
                i.nickname.as_str()
            } else if !i.track_name.is_empty() {
                i.track_name.as_str()
            } else {
                "(No Track Name)"
            };
            let color = if i.track_color.is_empty() {
                String::new()
            } else {
                format!(" {}", i.track_color)
            };
            println!(
                "  #{} {} {}{color} [{}]",
                i.instance_short_id, i.plugin_name, name, i.format
            );
        }
    }
}

async fn disconnect(state: &HubState, n: &str) {
    let status = admin_status(state).await;
    let target = n
        .parse::<usize>()
        .ok()
        .and_then(|n| n.checked_sub(1))
        .and_then(|i| status.connected_clients.get(i));
    match target {
        Some(c) if state.revoke_client(&c.client_id).await => {
            println!("Disconnected {}.", c.device_name)
        }
        _ => println!("No device number {n}; type s to list them."),
    }
}

async fn forget(state: &HubState, n: &str) {
    let status = admin_status(state).await;
    let target = n
        .parse::<usize>()
        .ok()
        .and_then(|n| n.checked_sub(1))
        .and_then(|i| status.remembered_devices.get(i));
    match target {
        Some(d) if state.forget_device(&d.device_id).await => {
            println!("Forgot {}. It needs the QR code to connect again.", d.name)
        }
        _ => println!("No remembered device number {n}; type s to list them."),
    }
}
