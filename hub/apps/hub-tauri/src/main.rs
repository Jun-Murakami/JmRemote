//! JmRemote Hub desktop app (docs/08-roadmap.md Phase 1-B, ADR-04).
//!
//! Runs `jmremote-hub-core` in-process and gives it a tray icon and a management window
//! (`web/admin.html`, built to `web/dist-admin`): QR pairing, device approval, connected phones
//! and plugins, LAN interface choice, quit. The UI is English only.
//!
//! Lifecycle rules (docs/01-architecture.md §4):
//! - one hub per user: the Tauri single-instance plugin focuses the running app, and hub-core's
//!   per-user lock also keeps the CLI and the app from running at the same time;
//! - closing the window only hides it; the hub keeps running in the tray (on macOS the Dock icon
//!   brings the window back too; on a Linux desktop without a tray it is minimized instead);
//! - quitting stops the listeners, then deletes `hub.json`, then exits (also when macOS ends the
//!   app without asking: Cmd+Q, Dock Quit, logout; and on SIGTERM, SIGINT and SIGHUP);
//! - started at login (optional, `login_start`), the hub stays in the tray and waits for the
//!   network if that is not up yet;
//! - no auto-updater and no other outbound network access.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "linux")]
mod linux;
mod login_start;

use jmremote_hub_core::admin::{admin_status, AdminStatus};
use jmremote_hub_core::devices::default_device_store_path;
use jmremote_hub_core::order::default_instance_order_path;
use jmremote_hub_core::security::{
    list_private_lan_interfaces, load_or_create_hub_id, remove_hub_lock_file, LanInterface,
};
use jmremote_hub_core::state::ApprovalDecision;
use jmremote_hub_core::state::HubState;
use jmremote_hub_core::{start_hub, HubConfig, HubHandle};
use login_start::LoginStart;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, UserAttentionType, WindowEvent};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::Mutex;

/// Event the management window listens to; emitted whenever approvals, phones or plugins change.
const HUB_CHANGED_EVENT: &str = "hub-changed";
const MAIN_WINDOW: &str = "main";
const SETTINGS_FILE: &str = "settings.json";
/// How long the app may hold up its own exit to stop a hub that is still running (see
/// `stop_hub_on_exit`). The ordered stop normally takes a few milliseconds.
const EXIT_STOP_LIMIT: Duration = Duration::from_secs(2);
/// How often to look for the network the hub should be on (see `spawn_network_watcher`).
const NETWORK_CHECK: Duration = Duration::from_secs(3);

type CmdResult<T = ()> = Result<T, String>;

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

struct HubSlot {
    handle: Option<HubHandle>,
    /// Why the hub is not running.
    error: Option<String>,
    hub_id: Option<String>,
    settings: Settings,
    settings_path: Option<PathBuf>,
}

struct AppState {
    hub: Mutex<HubSlot>,
    quitting: AtomicBool,
    /// Whether the app has a tray icon (always, except on a Linux without the tray library).
    has_tray: AtomicBool,
}

/// Saved in the app config dir. Only the user's interface choice for now.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    /// LAN interface name chosen in the window; `None` = automatic.
    preferred_interface: Option<String>,
}

impl HubSlot {
    fn save_settings(&self) {
        let Some(path) = &self.settings_path else {
            return;
        };
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        match serde_json::to_string_pretty(&self.settings) {
            Ok(json) => {
                if let Err(e) = std::fs::write(path, json) {
                    tracing::warn!("could not save settings: {e}");
                }
            }
            Err(e) => tracing::warn!("could not encode settings: {e}"),
        }
    }

    /// Starts the hub on the preferred interface (or the automatic choice when it is gone).
    async fn start(&mut self) {
        let lan_interface = self.settings.preferred_interface.as_ref().and_then(|name| {
            list_private_lan_interfaces()
                .into_iter()
                .find(|i| &i.name == name)
        });
        let config = HubConfig {
            lan_interface,
            hub_id: self.hub_id.clone(),
            instance_order_path: Some(default_instance_order_path()),
            device_store_path: Some(default_device_store_path()),
            ..HubConfig::default()
        };
        match start_hub(config).await {
            Ok(handle) => {
                tracing::info!("hub listening on {}", handle.qr_url);
                self.handle = Some(handle);
                self.error = None;
            }
            Err(e) => {
                tracing::error!("hub failed to start: {e}");
                self.error = Some(match e.kind() {
                    std::io::ErrorKind::ResourceBusy => "Another JmRemote Hub (the app or the command-line hub) is already running. Quit it, then press Retry.".to_string(),
                    std::io::ErrorKind::AddrInUse => format!("No free network port to listen on ({e}). Close the app that uses it, then press Retry."),
                    _ => format!("The hub could not start: {e}"),
                });
            }
        }
    }

    async fn stop(&mut self) {
        if let Some(handle) = self.handle.take() {
            handle.shutdown().await;
        }
    }

    fn running_state(&self) -> CmdResult<HubState> {
        self.handle
            .as_ref()
            .map(|h| h.state.clone())
            .ok_or_else(|| "The hub is not running.".to_string())
    }
}

fn load_settings(path: &Option<PathBuf>) -> Settings {
    path.as_ref()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

// ---------------------------------------------------------------------------------------------
// View for the management window (keep in step with web/src/admin/hubApi.ts)
// ---------------------------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HubView {
    running: bool,
    error: Option<String>,
    status: Option<AdminStatus>,
    interfaces: Vec<LanInterface>,
    preferred_interface: Option<String>,
    login_start: LoginStart,
    platform: &'static str,
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

#[tauri::command]
async fn hub_view(app: State<'_, AppState>) -> CmdResult<HubView> {
    let slot = app.hub.lock().await;
    let status = match &slot.handle {
        Some(h) => Some(admin_status(&h.state).await),
        None => None,
    };
    Ok(HubView {
        running: slot.handle.is_some(),
        error: slot.error.clone(),
        status,
        interfaces: list_private_lan_interfaces(),
        preferred_interface: slot.settings.preferred_interface.clone(),
        login_start: login_start::state(),
        platform: std::env::consts::OS,
    })
}

/// Approves a pairing request. With `remember`, the device reconnects later without the QR
/// code (it must have sent a key; older phone pages cannot be remembered). With `replace`, the
/// older entries the request lists for this phone are forgotten.
#[tauri::command]
async fn approve_device(
    app: State<'_, AppState>,
    request_id: String,
    remember: Option<bool>,
    replace: Option<bool>,
) -> CmdResult {
    let decision = ApprovalDecision::Approve {
        remember: remember.unwrap_or(true),
        replace: replace.unwrap_or(true),
    };
    decide(&app, &request_id, decision).await
}

#[tauri::command]
async fn reject_device(app: State<'_, AppState>, request_id: String) -> CmdResult {
    decide(&app, &request_id, ApprovalDecision::Reject).await
}

async fn decide(app: &AppState, request_id: &str, decision: ApprovalDecision) -> CmdResult {
    let hub = app.hub.lock().await.running_state()?;
    if hub.decide_pairing(request_id, decision).await {
        Ok(())
    } else {
        Err("This request has expired or was already handled.".into())
    }
}

/// Forgets a remembered device: it disconnects and needs the QR code again.
#[tauri::command]
async fn forget_device(app: State<'_, AppState>, device_id: String) -> CmdResult {
    let hub = app.hub.lock().await.running_state()?;
    if hub.forget_device(&device_id).await {
        Ok(())
    } else {
        Err("This device is already forgotten.".into())
    }
}

#[tauri::command]
async fn disconnect_device(app: State<'_, AppState>, client_id: String) -> CmdResult {
    let hub = app.hub.lock().await.running_state()?;
    if hub.revoke_client(&client_id).await {
        Ok(())
    } else {
        Err("This device is already disconnected.".into())
    }
}

#[tauri::command]
async fn disconnect_all_devices(app: State<'_, AppState>) -> CmdResult {
    let hub = app.hub.lock().await.running_state()?;
    hub.revoke_all_clients().await;
    Ok(())
}

/// Reorders the plugins, as a drag in a phone's list does (`instances.reorder`): every phone gets
/// the new order and it is saved. Ids that are not connected are ignored; connected plugins left
/// out of the list keep their order after the others (see `InstanceOrder::reorder`).
#[tauri::command]
async fn reorder_plugins(app: State<'_, AppState>, instance_ids: Vec<String>) -> CmdResult {
    let hub = app.hub.lock().await.running_state()?;
    hub.reorder_instances(&instance_ids).await;
    Ok(())
}

#[tauri::command]
async fn renew_qr(app: State<'_, AppState>) -> CmdResult {
    let hub = app.hub.lock().await.running_state()?;
    hub.rotate_pair_token().await;
    Ok(())
}

/// Switches the LAN interface phones connect through (restarts the hub). `None` = automatic.
#[tauri::command]
async fn select_interface(app: State<'_, AppState>, name: Option<String>) -> CmdResult {
    let mut slot = app.hub.lock().await;
    slot.settings.preferred_interface = name;
    slot.save_settings();
    slot.stop().await;
    slot.start().await;
    match &slot.error {
        Some(e) => Err(e.clone()),
        None => Ok(()),
    }
}

#[tauri::command]
async fn retry_start(app: State<'_, AppState>) -> CmdResult {
    let mut slot = app.hub.lock().await;
    if slot.handle.is_none() {
        slot.start().await;
    }
    match &slot.error {
        Some(e) => Err(e.clone()),
        None => Ok(()),
    }
}

/// The checkbox at the bottom left: whether the OS starts the hub when the user logs in.
#[tauri::command]
fn set_login_start(enabled: bool) -> CmdResult {
    login_start::set(enabled)
}

/// Opens the OS's own list of startup apps, where the user can allow the hub again.
#[tauri::command]
fn open_login_settings(app: AppHandle) -> CmdResult {
    login_start::open_settings(&app)
}

#[tauri::command]
fn quit_hub(app: AppHandle) {
    request_quit(&app);
}

/// Opens a web page in the system browser: the links of the licence dialog (author, source,
/// package repositories). Only https URLs, so the window cannot have the OS open a file or run
/// another scheme. The hub itself still sends nothing to the internet: the browser does.
#[tauri::command]
fn open_external(app: AppHandle, url: String) -> CmdResult {
    if !is_web_page_url(&url) {
        return Err("Only https:// pages can be opened.".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Couldn't open the browser: {e}"))
}

fn is_web_page_url(url: &str) -> bool {
    url.len() <= 2048
        && url.strip_prefix("https://").is_some_and(|rest| {
            !rest.is_empty()
                && !rest.starts_with('/')
                && !rest.chars().any(|c| c.is_whitespace() || c.is_control())
        })
}

// ---------------------------------------------------------------------------------------------
// Window, tray and lifecycle
// ---------------------------------------------------------------------------------------------

fn show_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Started at login: the window stays away and the hub is in the tray. On a Linux desktop the
/// tray may appear after the hub, so give it a while; where there is none, the window goes to
/// the task bar, minimized, as when it is closed there.
fn stay_away_at_login(app: &AppHandle) {
    #[cfg(target_os = "linux")]
    {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if app.state::<AppState>().has_tray.load(Ordering::SeqCst)
                && linux::tray_icons_appear().await
            {
                return;
            }
            if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
                // Something else may have shown it meanwhile (a phone asking for approval).
                if !w.is_visible().unwrap_or(false) {
                    let _ = w.minimize();
                    let _ = w.show();
                }
            }
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

/// Quits in the documented order: stop the hub (listeners, then `hub.json`), then exit.
fn request_quit(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.quitting.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        {
            let state = app.state::<AppState>();
            let mut slot = state.hub.lock().await;
            slot.stop().await;
        }
        app.exit(0);
    });
}

/// Stops a hub that is still running when the app is already ending. macOS ends the app without
/// `RunEvent::ExitRequested` on Cmd+Q, the app menu's or the Dock's Quit and logout (AppKit's
/// `terminate:`, then `applicationWillTerminate`), so `request_quit` never ran: without this,
/// `hub.json` outlived the process. This runs on the main thread while AppKit waits, hence the
/// time limit; past it, `hub.json` is still removed. After `request_quit` it has nothing to do.
fn stop_hub_on_exit(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.quitting.store(true, Ordering::SeqCst);
    let stopped = tauri::async_runtime::block_on(async {
        tokio::time::timeout(EXIT_STOP_LIMIT, async {
            state.hub.lock().await.stop().await;
        })
        .await
        .is_ok()
    });
    if !stopped {
        tracing::warn!("the hub did not stop in time on exit; removing hub.json");
        remove_hub_lock_file();
    }
}

/// Quits in the same order when the system or a terminal asks the process to end (Linux logout
/// and shutdown, `kill`, Ctrl+C). The default action would leave `hub.json` behind.
#[cfg(unix)]
fn quit_on_termination_signals(app: AppHandle) {
    use tokio::signal::unix::{signal, SignalKind};
    tauri::async_runtime::spawn(async move {
        let signals = (
            signal(SignalKind::terminate()),
            signal(SignalKind::interrupt()),
            signal(SignalKind::hangup()),
        );
        let (Ok(mut term), Ok(mut int), Ok(mut hup)) = signals else {
            tracing::warn!("could not watch for termination signals");
            return;
        };
        tokio::select! {
            _ = term.recv() => {}
            _ = int.recv() => {}
            _ = hup.recv() => {}
        }
        request_quit(&app);
    });
}

/// Puts the window away while the hub keeps running: into the tray, or minimized when nothing
/// would show the tray icon (stock GNOME), so that the window can still be found.
fn put_window_away(window: &tauri::Window) {
    #[cfg(target_os = "linux")]
    {
        let has_tray = window.state::<AppState>().has_tray.load(Ordering::SeqCst);
        if !has_tray || !tauri::async_runtime::block_on(linux::desktop_shows_tray_icons()) {
            let _ = window.minimize();
            return;
        }
    }
    let _ = window.hide();
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    #[cfg(target_os = "linux")]
    if !linux::tray_library_installed() {
        tracing::warn!("no tray icon: libayatana-appindicator3 is not installed");
        return Ok(());
    }

    let show = MenuItemBuilder::with_id("show", "Show Window").build(app)?;
    let renew = MenuItemBuilder::with_id("renew", "Renew QR Code").build(app)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Quit JmRemote Hub").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&show, &renew, &separator, &quit])
        .build()?;

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("JmRemote Hub")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main_window(app),
            "renew" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let hub = {
                        let state = app.state::<AppState>();
                        let slot = state.hub.lock().await;
                        slot.running_state()
                    };
                    if let Ok(hub) = hub {
                        hub.rotate_pair_token().await;
                        let _ = app.emit(HUB_CHANGED_EVENT, ());
                    }
                    show_main_window(&app);
                });
            }
            "quit" => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });
    // macOS: a template image (black and transparent; icons/source/make-macos-icons.swift) that
    // the menu bar draws white or black to match itself. Elsewhere the coloured app icon.
    #[cfg(target_os = "macos")]
    {
        tray = tray.icon_templated(tauri::include_image!("icons/tray-template.png"));
    }
    #[cfg(not(target_os = "macos"))]
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.state::<AppState>()
        .has_tray
        .store(true, Ordering::SeqCst);
    Ok(())
}

/// Watches the hub and (1) tells the window to refresh when something changed, (2) brings the
/// window to the front when a phone asks for approval, even if it was hidden in the tray.
fn spawn_change_watcher(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut last_fingerprint = String::new();
        let mut known_requests: HashSet<String> = HashSet::new();
        let mut tick = tokio::time::interval(Duration::from_millis(400));
        loop {
            tick.tick().await;
            let hub = {
                let state = app.state::<AppState>();
                let slot = state.hub.lock().await;
                slot.handle.as_ref().map(|h| h.state.clone())
            };
            let fingerprint = match &hub {
                Some(hub) => fingerprint(hub, &mut known_requests, &app).await,
                None => "stopped".to_string(),
            };
            if fingerprint != last_fingerprint {
                last_fingerprint = fingerprint;
                let _ = app.emit(HUB_CHANGED_EVENT, ());
            }
        }
    });
}

/// Moves the hub to the network it should be on when that comes up after the hub. At login the
/// hub is often there before the Wi-Fi: it then runs on the loopback address, which no phone can
/// reach, or on another interface than the one chosen in the window.
fn spawn_network_watcher(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut tick = tokio::time::interval(NETWORK_CHECK);
        // The new address may not take connections at once: then the start is tried again.
        let mut retry = false;
        loop {
            tick.tick().await;
            let state = app.state::<AppState>();
            let mut slot = state.hub.lock().await;
            if state.quitting.load(Ordering::SeqCst) {
                return;
            }
            let move_now = match &slot.handle {
                Some(handle) => {
                    let phones = handle.state.list_connected_clients().await;
                    should_change_network(
                        &handle.lan_interface,
                        slot.settings.preferred_interface.as_deref(),
                        &list_private_lan_interfaces(),
                        phones.iter().any(|c| c.connected),
                    )
                }
                None => retry,
            };
            if move_now {
                tracing::info!("the network is up: restarting the hub on it");
                slot.stop().await;
                slot.start().await;
                retry = slot.handle.is_none();
                drop(slot);
                let _ = app.emit(HUB_CHANGED_EVENT, ());
            } else {
                retry = false;
            }
        }
    });
}

/// Whether a hub on `current` should restart because a better network is there now: any private
/// network instead of the loopback address, or the interface the user chose. The latter waits
/// while a phone is connected.
fn should_change_network(
    current: &LanInterface,
    preferred: Option<&str>,
    available: &[LanInterface],
    phone_connected: bool,
) -> bool {
    if current.ip.is_loopback() {
        return !available.is_empty();
    }
    !phone_connected
        && preferred.is_some_and(|name| {
            name != current.name && available.iter().any(|iface| iface.name == name)
        })
}

async fn fingerprint(
    hub: &HubState,
    known_requests: &mut HashSet<String>,
    app: &AppHandle,
) -> String {
    let pending = hub.list_pending_approvals().await;
    let requests: HashSet<String> = pending.iter().map(|p| p.request_id.clone()).collect();
    if requests.iter().any(|r| !known_requests.contains(r)) {
        show_main_window(app);
        if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
            let _ = w.request_user_attention(Some(UserAttentionType::Critical));
        }
    }
    *known_requests = requests;

    let mut clients: Vec<String> = hub
        .list_connected_clients()
        .await
        .into_iter()
        .map(|c| format!("{}:{}", c.client_id, c.connected))
        .collect();
    clients.sort();
    let g = hub.inner.read().await;
    // Track name and colour are part of it: a rename in the DAW refreshes the Plugins panel.
    let mut instances: Vec<(&str, &str, &str)> = g
        .plugins
        .values()
        .map(|p| {
            (
                p.instance_id.as_str(),
                p.track_name.as_str(),
                p.track_color.as_str(),
            )
        })
        .collect();
    instances.sort();
    let mut pending_ids: Vec<&String> = known_requests.iter().collect();
    pending_ids.sort();
    // The order version: a phone's drag refreshes the Plugins panel at once; the devices
    // version: a device remembered, reconnecting or forgotten refreshes the Devices panel.
    format!(
        "{pending_ids:?}|{clients:?}|{instances:?}|{}|{}|{}|{}",
        g.pair_token.token, g.pair_token.consumed, g.instance_order_version, g.devices_version
    )
}

fn main() {
    #[cfg(target_os = "linux")]
    linux::prepare_webkit();

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();

    let app = tauri::Builder::default()
        // Must be first: a second launch hands over to the running app and exits.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !login_start::has_at_login_arg(&args) {
                show_main_window(app);
            }
        }))
        // For open_external only: no opener permission is granted to the window itself.
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            hub_view,
            approve_device,
            reject_device,
            disconnect_device,
            disconnect_all_devices,
            forget_device,
            reorder_plugins,
            renew_qr,
            select_interface,
            retry_start,
            set_login_start,
            open_login_settings,
            quit_hub,
            open_external
        ])
        .setup(|app| {
            let settings_path = app
                .path()
                .app_config_dir()
                .ok()
                .map(|dir| dir.join(SETTINGS_FILE));
            let hub_id = match load_or_create_hub_id() {
                Ok(id) => Some(id),
                Err(e) => {
                    tracing::warn!(
                        "could not read or save the hub id ({e}); using a temporary one"
                    );
                    None
                }
            };
            let mut slot = HubSlot {
                handle: None,
                error: None,
                hub_id,
                settings: load_settings(&settings_path),
                settings_path,
            };
            tauri::async_runtime::block_on(slot.start());
            let started = slot.handle.is_some();
            app.manage(AppState {
                hub: Mutex::new(slot),
                quitting: AtomicBool::new(false),
                has_tray: AtomicBool::new(false),
            });
            // Windows: no title bar either, as on macOS (tauri.conf.json: titleBarStyle). The page's
            // header takes its place and draws the window buttons (web/src/admin/WindowButtons.tsx).
            // The frame stays: shadow, rounded corners, resizing, snapping.
            #[cfg(windows)]
            if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
                w.set_decorations(false)?;
            }
            build_tray(app)?;
            spawn_change_watcher(app.handle().clone());
            spawn_network_watcher(app.handle().clone());
            #[cfg(unix)]
            quit_on_termination_signals(app.handle().clone());
            // A development build must not take over the installed hub's entry.
            if !cfg!(debug_assertions) {
                login_start::repair();
            }
            // The window is created hidden (tauri.conf.json), so that nothing flashes at login.
            // A hub that could not start shows it anyway: the window says why.
            if login_start::launched_at_login() && started {
                stay_away_at_login(app.handle());
            } else {
                show_main_window(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the hub running.
            if let WindowEvent::CloseRequested { api, .. } = event {
                let quitting = window.state::<AppState>().quitting.load(Ordering::SeqCst);
                if !quitting {
                    api.prevent_close();
                    put_window_away(window);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to build the JmRemote Hub app");

    app.run(|app, event| match event {
        // Any other exit path that asks first (Windows logout, last window gone) still goes
        // through the ordered stop.
        RunEvent::ExitRequested { api, .. } => {
            if !app.state::<AppState>().quitting.load(Ordering::SeqCst) {
                api.prevent_exit();
                request_quit(app);
            }
        }
        // The paths that do not ask (macOS Cmd+Q, Dock Quit, logout) stop the hub here.
        RunEvent::Exit => stop_hub_on_exit(app),
        // macOS: a click on the Dock icon, or opening the app again from the Finder, brings back
        // the window that closing hid (the running app gets this, not a second launch).
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show_main_window(app),
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn iface(name: &str, ip: [u8; 4]) -> LanInterface {
        LanInterface {
            name: name.into(),
            ip: ip.into(),
            netmask: [255, 255, 255, 0].into(),
        }
    }

    #[test]
    fn a_hub_started_before_the_network_moves_to_it() {
        let loopback = iface("loopback", [127, 0, 0, 1]);
        let wifi = iface("Wi-Fi", [192, 168, 1, 5]);
        assert!(!should_change_network(&loopback, None, &[], false));
        assert!(should_change_network(
            &loopback,
            None,
            std::slice::from_ref(&wifi),
            false
        ));
        // The chosen interface is still missing: any network beats none.
        assert!(should_change_network(
            &loopback,
            Some("Ethernet"),
            std::slice::from_ref(&wifi),
            false
        ));
        // It is where it should be, and stays there.
        assert!(!should_change_network(
            &wifi,
            None,
            std::slice::from_ref(&wifi),
            false
        ));
    }

    #[test]
    fn the_chosen_interface_is_used_once_it_is_there() {
        let wifi = iface("Wi-Fi", [192, 168, 1, 5]);
        let ethernet = iface("Ethernet", [192, 168, 1, 6]);
        let both = [wifi.clone(), ethernet.clone()];
        let only_wifi = std::slice::from_ref(&wifi);
        assert!(!should_change_network(
            &wifi,
            Some("Ethernet"),
            only_wifi,
            false
        ));
        assert!(should_change_network(&wifi, Some("Ethernet"), &both, false));
        // Not under the hands of someone using it.
        assert!(!should_change_network(&wifi, Some("Ethernet"), &both, true));
        assert!(!should_change_network(
            &ethernet,
            Some("Ethernet"),
            &both,
            false
        ));
    }
}
