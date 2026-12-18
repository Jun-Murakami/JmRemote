//! Development / CI launcher for the hub. End users run the Tauri app (`apps/hub-tauri`); both
//! share the same hub id and the same per-user instance lock, so only one of them can run.

use jmremote_hub_core::security::{list_private_lan_interfaces, load_or_create_hub_id};
use jmremote_hub_core::{start_hub, HubConfig};

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();

    let ifaces = list_private_lan_interfaces();
    println!("=== JmRemote Hub CLI {} ===", env!("CARGO_PKG_VERSION"));
    if ifaces.is_empty() {
        eprintln!("Warning: No private IPv4 LAN interface detected; falling back to 127.0.0.1");
    } else {
        println!("Detected private LAN interfaces:");
        for (idx, iface) in ifaces.iter().enumerate() {
            println!("  [{}] {} ({})", idx, iface.name, iface.ip);
        }
    }

    let hub_id = match load_or_create_hub_id() {
        Ok(id) => Some(id),
        Err(e) => {
            eprintln!("Warning: could not read or save the hub id ({e}); using a temporary one");
            None
        }
    };

    let chosen = ifaces.into_iter().next();
    let hub = match start_hub(HubConfig {
        lan_interface: chosen,
        hub_id,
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
        "\nPlugin Loopback : ws://127.0.0.1:{}/plugin",
        hub.loopback_port
    );
    println!("Local Admin UI  : {}", hub.admin_url);
    println!("Mobile Web URL  : {}", hub.qr_url);
    println!(
        "\nOpen the Local Admin UI in your PC browser to view the QR code and approve devices."
    );
    println!("Press Ctrl+C to stop.\n");

    let _ = tokio::signal::ctrl_c().await;
    println!("\nShutting down JmRemote Hub...");
    hub.shutdown().await;
}
