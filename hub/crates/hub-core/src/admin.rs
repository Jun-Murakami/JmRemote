//! Read model for the hub's PC-side management UIs: the Tauri app's window and the development
//! CLI's terminal. Both run in the hub's process; there is no HTTP management API.

use crate::protocol::PublicInstanceInfo;
use crate::security::LanInterface;
use crate::state::{
    sorted_public_instances, ConnectedClientSummary, HubState, PendingApprovalSummary,
    RememberedDeviceSummary,
};
use serde::Serialize;

/// Everything the management UI shows. Field names are the JSON the UI reads.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminStatus {
    pub hub_id: String,
    pub hub_version: String,
    /// The LAN interface phones connect through.
    pub lan_interface: LanInterface,
    /// `http://<lan ip>:<port>` (without the pairing fragment).
    pub lan_url: String,
    /// Pairing URL encoded in the QR code (contains the current one-time pair token).
    pub qr_url: String,
    /// The QR code as an SVG document.
    pub qr_svg: String,
    /// `true` once the current pair token was used (or expired): the QR must be renewed before
    /// another phone can pair.
    pub pair_token_used: bool,
    /// The QR's pairing as a code to type in (`4F7K-9QX2`), for Home Screen apps that cannot
    /// scan. Used up together with the QR code.
    pub pair_code: String,
    pub pending_approvals: Vec<PendingApprovalSummary>,
    pub connected_clients: Vec<ConnectedClientSummary>,
    /// Devices that reconnect without the QR code (most recently seen first).
    pub remembered_devices: Vec<RememberedDeviceSummary>,
    pub instances: Vec<PublicInstanceInfo>,
}

/// Renders `text` as a QR code SVG (empty string if it cannot be encoded).
pub fn qr_svg(text: &str) -> String {
    qrcode::QrCode::new(text.as_bytes())
        .map(|code| {
            code.render::<qrcode::render::svg::Color>()
                .min_dimensions(200, 200)
                .quiet_zone(true)
                .build()
        })
        .unwrap_or_default()
}

/// Renders `text` as a QR code made of Unicode half blocks for a terminal with a dark
/// background (light modules are drawn, so phone cameras read it as a normal QR code).
pub fn qr_terminal(text: &str) -> String {
    use qrcode::render::unicode::Dense1x2;
    qrcode::QrCode::new(text.as_bytes())
        .map(|code| {
            code.render::<Dense1x2>()
                .dark_color(Dense1x2::Light)
                .light_color(Dense1x2::Dark)
                .quiet_zone(true)
                .build()
        })
        .unwrap_or_default()
}

pub async fn admin_status(state: &HubState) -> AdminStatus {
    let qr_url = state.current_qr_url().await;
    let mut pending_approvals = state.list_pending_approvals().await;
    pending_approvals.sort_by(|a, b| a.request_id.cmp(&b.request_id));
    let mut connected_clients = state.list_connected_clients().await;
    connected_clients.sort_by(|a, b| a.client_id.cmp(&b.client_id));
    let remembered_devices = state.list_remembered_devices().await;
    let (hub_id, lan_interface, lan_url, pair_token_used, pair_code, instances) = {
        let g = state.inner.read().await;
        let instances = sorted_public_instances(&g);
        (
            g.hub_id.clone(),
            g.lan_iface.clone(),
            format!("http://{}:{}", g.lan_iface.ip, g.lan_port),
            g.pair_token.consumed || g.pair_token.created_at.elapsed() > g.timings.pair_token_ttl,
            crate::security::format_pair_code(&g.pair_token.code),
            instances,
        )
    };
    AdminStatus {
        hub_id,
        hub_version: env!("CARGO_PKG_VERSION").to_string(),
        lan_interface,
        lan_url,
        qr_svg: qr_svg(&qr_url),
        qr_url,
        pair_token_used,
        pair_code,
        pending_approvals,
        connected_clients,
        remembered_devices,
        instances,
    }
}
