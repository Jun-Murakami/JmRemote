//! "Start at login": the checkbox at the bottom left of the management window.
//!
//! The operating system keeps the setting, never the hub's own settings file: each desktop has
//! its own page where the user can turn login items off, and the checkbox has to agree with it.
//!
//! | OS | Where | Turned off by the user in the OS |
//! | --- | --- | --- |
//! | Windows | the user's `Run` registry key | [`LoginStart::Blocked`]: Settings > Apps > Startup |
//! | macOS 13+ | `SMAppService.mainApp` | [`LoginStart::Blocked`]: Login Items & Extensions |
//! | Linux | `~/.config/autostart` (XDG) | `Off`: the entry is the user's own file |
//!
//! Where the OS says "blocked", only the user can allow it again, on the OS's own page: the hub
//! shows the way there and never overrides the choice (nor can an app that uses Windows's API
//! for packaged apps, or macOS's).
//! That is also why this is not `tauri-plugin-autostart`: it re-enables an entry the user turned
//! off in Task Manager, reports macOS's "needs approval" as plain "off", and writes the program's
//! path without quotes.
//!
//! Started at login, the hub stays in the tray (`launched_at_login`).

use serde::Serialize;

#[cfg(any(target_os = "linux", test))]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(windows)]
mod windows;

#[cfg(target_os = "linux")]
use linux as platform;
#[cfg(target_os = "macos")]
use macos as platform;
#[cfg(windows)]
use windows as platform;

/// The name the entry has in the OS's list of startup apps.
#[cfg(any(not(target_os = "macos"), test))]
const ENTRY_NAME: &str = "JmRemote Hub";

/// Tells the hub that the OS started it at login. macOS takes no arguments for a login item; it
/// says so in the launch event instead.
pub const AT_LOGIN_ARG: &str = "--at-login";

/// What the OS will do at the next login (keep in step with web/src/admin/hubApi.ts).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // each OS has its own subset
pub enum LoginStart {
    Off,
    On,
    /// The hub asked for it, but the user has it turned off (or not yet allowed) in the OS.
    Blocked,
    /// This version of the OS has no supported way (macOS 12 and older).
    Unsupported,
}

/// Read from the OS every time: the user may change it there while the window is open.
pub fn state() -> LoginStart {
    platform::state()
}

/// Turns it on or off for this user. After `Ok`, `state` may still say `Blocked`.
pub fn set(enabled: bool) -> Result<(), String> {
    platform::set(enabled)
}

/// Points an existing entry at this program when the one it names is gone (the app was moved, or
/// a portable copy was replaced by an installed one). Never adds an entry.
pub fn repair() {
    platform::repair();
}

/// Whether the OS started this process at login. Call it in Tauri's `setup`: macOS knows it only
/// while the app is finishing its launch.
pub fn launched_at_login() -> bool {
    #[cfg(target_os = "macos")]
    if macos::launched_as_login_item() {
        return true;
    }
    has_at_login_arg(std::env::args())
}

pub fn has_at_login_arg(args: impl IntoIterator<Item = impl AsRef<str>>) -> bool {
    args.into_iter().any(|arg| arg.as_ref() == AT_LOGIN_ARG)
}

/// Opens the OS page where the user can allow the hub again.
#[cfg_attr(not(windows), allow(unused_variables))]
pub fn open_settings(app: &tauri::AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_url("ms-settings:startupapps", None::<&str>)
            .map_err(|e| format!("Couldn't open Windows Settings: {e}"))
    }
    #[cfg(target_os = "macos")]
    {
        macos::open_settings()
    }
    #[cfg(target_os = "linux")]
    {
        Err("This desktop has no such settings page.".into())
    }
}

/// This program, as a path that can be written into an entry.
#[cfg(not(target_os = "macos"))]
fn this_program() -> Result<String, String> {
    let path = std::env::current_exe()
        .map_err(|e| format!("Couldn't find the hub's own program file: {e}"))?;
    let path = path
        .to_str()
        .ok_or("The hub's folder has a name that can't be written into a startup entry.")?;
    // Linux: how /proc/self/exe reads once a package update has replaced the running program.
    Ok(path.strip_suffix(" (deleted)").unwrap_or(path).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_exact_argument_means_started_at_login() {
        assert!(has_at_login_arg(["jmremote-hub", "--at-login"]));
        assert!(!has_at_login_arg(["jmremote-hub"]));
        assert!(!has_at_login_arg(["jmremote-hub", "--at-login=no"]));
    }
}
