//! What a Linux desktop may lack: a tray to live in, and a GPU path WebKitGTK can draw with.
//!
//! The tray is one common API (StatusNotifierItem over D-Bus, through libappindicator), but the
//! library may be missing, and stock GNOME shows no such icons. The hub has to work without it.

use std::time::Duration;

/// How long closing the window may wait for the session bus to answer.
const BUS_LIMIT: Duration = Duration::from_millis(500);

/// Turns off the WebKitGTK drawing paths that leave windows empty with some GPU drivers, as the
/// plugins do. The hub's window is simple enough to be drawn by the CPU. A value the user has
/// set stays. Call this first in `main`, before any thread or GTK exists.
pub fn prepare_webkit() {
    for name in [
        "WEBKIT_DISABLE_DMABUF_RENDERER",
        "WEBKIT_DISABLE_COMPOSITING_MODE",
    ] {
        if std::env::var_os(name).is_none() {
            std::env::set_var(name, "1");
        }
    }
}

/// Whether the library the tray icon needs is installed. libappindicator-sys looks for the same
/// names and panics without them, so check before building the tray.
pub fn tray_library_installed() -> bool {
    [
        "libayatana-appindicator3.so.1",
        "libappindicator3.so.1",
        "libayatana-appindicator3.so",
        "libappindicator3.so",
    ]
    .iter()
    // SAFETY: only runs the library's own initialisers, as building the tray would.
    .any(|name| unsafe { libloading::Library::new(*name) }.is_ok())
}

/// Whether the desktop shows tray icons right now (it can change: GNOME has an extension).
pub async fn desktop_shows_tray_icons() -> bool {
    tokio::time::timeout(BUS_LIMIT, async {
        let bus = zbus::Connection::session().await?;
        let watcher = zbus::Proxy::new(
            &bus,
            "org.kde.StatusNotifierWatcher",
            "/StatusNotifierWatcher",
            "org.kde.StatusNotifierWatcher",
        )
        .await?;
        watcher
            .get_property::<bool>("IsStatusNotifierHostRegistered")
            .await
    })
    .await
    .is_ok_and(|shown: zbus::Result<bool>| shown.unwrap_or(false))
}
