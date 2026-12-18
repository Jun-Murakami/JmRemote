//! Read model and actions for the hub's PC-side management UI.
//!
//! Shared by the loopback HTTP admin page (`/admin/*`, used with the CLI) and the Tauri app's
//! commands, so both show and do exactly the same things.

use crate::protocol::PublicInstanceInfo;
use crate::security::LanInterface;
use crate::state::{ConnectedClientSummary, HubState, PendingApprovalSummary};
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
    pub pending_approvals: Vec<PendingApprovalSummary>,
    pub connected_clients: Vec<ConnectedClientSummary>,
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

pub async fn admin_status(state: &HubState) -> AdminStatus {
    let qr_url = state.current_qr_url().await;
    let mut pending_approvals = state.list_pending_approvals().await;
    pending_approvals.sort_by(|a, b| a.request_id.cmp(&b.request_id));
    let mut connected_clients = state.list_connected_clients().await;
    connected_clients.sort_by(|a, b| a.client_id.cmp(&b.client_id));
    let (hub_id, lan_interface, lan_url, pair_token_used, instances) = {
        let g = state.inner.read().await;
        let mut instances: Vec<PublicInstanceInfo> =
            g.plugins.values().map(|p| p.to_public_info()).collect();
        instances.sort_by_key(|i| i.instance_short_id);
        (
            g.hub_id.clone(),
            g.lan_iface.clone(),
            format!("http://{}:{}", g.lan_iface.ip, g.lan_port),
            g.pair_token.consumed
                || g.pair_token.created_at.elapsed() > crate::state::PAIR_TOKEN_TTL,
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
        pending_approvals,
        connected_clients,
        instances,
    }
}
