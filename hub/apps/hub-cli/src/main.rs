use jmremote_hub_core::security::list_private_lan_interfaces;
use jmremote_hub_core::{start_hub, HubConfig};

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();

    let ifaces = list_private_lan_interfaces();
    println!("=== JmRemote Hub (PoV v0.1) ===");
    if ifaces.is_empty() {
        eprintln!("Warning: No private IPv4 LAN interface detected; falling back to 127.0.0.1");
    } else {
        println!("Detected private LAN interfaces:");
        for (idx, iface) in ifaces.iter().enumerate() {
            println!("  [{}] {} ({})", idx, iface.name, iface.ip);
        }
    }

    let chosen = ifaces.into_iter().next();
    let hub = match start_hub(HubConfig {
        lan_interface: chosen,
        ..HubConfig::default()
    })
    .await
    {
        Ok(h) => h,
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
