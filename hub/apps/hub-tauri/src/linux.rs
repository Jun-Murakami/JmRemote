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

/// How long a desktop that is still starting may take to show its tray.
const TRAY_LIMIT: Duration = Duration::from_secs(20);

/// Waits for the desktop's tray at login, where the hub may be up before the panel is.
pub async fn tray_icons_appear() -> bool {
    let deadline = tokio::time::Instant::now() + TRAY_LIMIT;
    loop {
        if desktop_shows_tray_icons().await {
            return true;
        }
        if tokio::time::Instant::now() >= deadline {
            return false;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

/// Whether the desktop shows tray icons right now (it can change: GNOME has an extension).
pub async fn desktop_shows_tray_icons() -> bool {
    tokio::time::timeout(BUS_LIMIT, async {
        let bus = zbus::Connection::session().await?;
        // Asked once each time: a cache would only log a warning where there is no watcher.
        let watcher = zbus::proxy::Builder::<zbus::Proxy>::new(&bus)
            .destination("org.kde.StatusNotifierWatcher")?
            .path("/StatusNotifierWatcher")?
            .interface("org.kde.StatusNotifierWatcher")?
            .cache_properties(zbus::proxy::CacheProperties::No)
            .build()
            .await?;
        watcher
            .get_property::<bool>("IsStatusNotifierHostRegistered")
            .await
    })
    .await
    .is_ok_and(|shown: zbus::Result<bool>| shown.unwrap_or(false))
}
