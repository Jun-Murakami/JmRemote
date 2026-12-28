//! Linux: a desktop entry in the user's autostart directory (freedesktop.org Desktop Application
//! Autostart Specification), which GNOME, KDE, Xfce and the others all read, directly or through
//! systemd-xdg-autostart-generator.
//!
//! The file has the name of the package's own launcher (`jmremote-hub.desktop`, from
//! `tauri.linux.conf.json`): a desktop's startup page that copies the launcher there makes the
//! same entry as the checkbox, not a second one. `TryExec` makes the desktop skip the entry once the hub is
//! uninstalled, since a package cannot clean up in home directories.
//!
//! Plain files, so it is compiled for the tests on every OS.
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use super::{this_program, LoginStart, AT_LOGIN_ARG, ENTRY_NAME};
use std::io;
use std::path::{Path, PathBuf};

const FILE_NAME: &str = "jmremote-hub.desktop";

pub fn state() -> LoginStart {
    entry_path().map_or(LoginStart::Off, |path| state_of(&path))
}

pub fn set(enabled: bool) -> Result<(), String> {
    let path = entry_path().ok_or("Couldn't find your home folder.")?;
    if enabled {
        let program = this_program()?;
        if !can_be_started(&program) {
            return Err(format!(
                "Linux desktops can't start a program at login whose path contains % or =: {program}"
            ));
        }
        add(&path, &program)
    } else {
        remove(&path)
    }
    .map_err(|e| format!("Couldn't change {}: {e}", path.display()))
}

pub fn repair() {
    let Some(path) = entry_path() else { return };
    if state_of(&path) == LoginStart::On && program_is_gone(&path) {
        match set(true) {
            Ok(()) => tracing::info!("start at login now points at this program"),
            Err(e) => tracing::warn!("{e}"),
        }
    }
}

fn entry_path() -> Option<PathBuf> {
    let config = config_dir(
        std::env::var_os("XDG_CONFIG_HOME"),
        std::env::var_os("HOME"),
    )?;
    Some(config.join("autostart").join(FILE_NAME))
}

/// `$XDG_CONFIG_HOME` when it is an absolute path (the specification ignores others), else
/// `~/.config`.
fn config_dir(
    xdg: Option<std::ffi::OsString>,
    home: Option<std::ffi::OsString>,
) -> Option<PathBuf> {
    xdg.map(PathBuf::from)
        .filter(|dir| dir.is_absolute())
        .or_else(|| {
            home.filter(|h| !h.is_empty())
                .map(|h| PathBuf::from(h).join(".config"))
        })
}

fn state_of(path: &Path) -> LoginStart {
    let Ok(text) = std::fs::read_to_string(path) else {
        return LoginStart::Off;
    };
    // Desktops turn an entry off by marking it instead of deleting it: `Hidden` is the standard,
    // the others are what GNOME, Cinnamon and MATE write.
    let off = value_of(&text, "Hidden").is_some_and(|v| v == "true")
        || ["X-GNOME-Autostart-enabled", "X-MATE-Autostart-enabled"]
            .iter()
            .any(|key| value_of(&text, key).is_some_and(|v| v == "false"));
    if off {
        LoginStart::Off
    } else {
        LoginStart::On
    }
}

fn add(path: &Path, program: &str) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, desktop_entry(program))
}

fn remove(path: &Path) -> io::Result<()> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

/// Whether the entry is one of ours and its program no longer exists.
fn program_is_gone(path: &Path) -> bool {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|text| value_of(&text, "TryExec").map(unescape))
        .is_some_and(|program| Path::new(&program).is_absolute() && !Path::new(&program).exists())
}

fn desktop_entry(program: &str) -> String {
    format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name={ENTRY_NAME}\n\
         Comment=Control plugins from a phone or tablet over the local network\n\
         Exec={} {AT_LOGIN_ARG}\n\
         TryExec={}\n\
         Icon=jmremote-hub\n\
         Terminal=false\n\
         StartupNotify=false\n",
        escape(&quote_program(program)),
        escape(program),
    )
}

/// The specification forbids `=` in the program's path. It allows `%` (written `%%`), but
/// systemd's generator and GLib look for the program before they undo that, and find nothing.
fn can_be_started(program: &str) -> bool {
    !program.contains(['%', '='])
}

/// The program of an `Exec` line: in double quotes, with the characters that are special there
/// escaped (`%` cannot occur: `can_be_started`).
fn quote_program(program: &str) -> String {
    let mut quoted = String::from("\"");
    for c in program.chars() {
        match c {
            '"' | '`' | '$' | '\\' => quoted.extend(['\\', c]),
            _ => quoted.push(c),
        }
    }
    quoted.push('"');
    quoted
}

/// Any string value of a desktop entry: a backslash starts an escape sequence.
fn escape(value: &str) -> String {
    value
        .replace('\\', r"\\")
        .replace('\n', r"\n")
        .replace('\t', r"\t")
        .replace('\r', r"\r")
}

fn unescape(value: &str) -> String {
    let mut plain = String::new();
    let mut chars = value.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            plain.push(c);
            continue;
        }
        match chars.next() {
            Some('n') => plain.push('\n'),
            Some('t') => plain.push('\t'),
            Some('r') => plain.push('\r'),
            Some('s') => plain.push(' '),
            Some(other) => plain.push(other),
            None => {}
        }
    }
    plain
}

/// A key of the `[Desktop Entry]` group.
fn value_of<'a>(text: &'a str, key: &str) -> Option<&'a str> {
    text.lines()
        .map(str::trim)
        .skip_while(|line| *line != "[Desktop Entry]")
        .skip(1)
        .take_while(|line| !line.starts_with('['))
        .filter_map(|line| line.split_once('='))
        .find(|(name, _)| name.trim_end() == key)
        .map(|(_, value)| value.trim_start())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestDir(PathBuf);

    impl TestDir {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "jmremote-login-start-{name}-{}",
                std::process::id()
            ));
            let _ = std::fs::remove_dir_all(&dir);
            Self(dir)
        }

        fn entry(&self) -> PathBuf {
            self.0.join("autostart").join(FILE_NAME)
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn the_entry_is_added_and_removed() {
        let dir = TestDir::new("add-remove");
        let entry = dir.entry();
        assert_eq!(state_of(&entry), LoginStart::Off);
        remove(&entry).expect("nothing to remove is fine");

        add(&entry, "/usr/bin/jmremote-hub").expect("the autostart folder is created");
        assert_eq!(state_of(&entry), LoginStart::On);
        let text = std::fs::read_to_string(&entry).unwrap();
        assert_eq!(
            value_of(&text, "Exec"),
            Some("\"/usr/bin/jmremote-hub\" --at-login")
        );
        assert_eq!(value_of(&text, "TryExec"), Some("/usr/bin/jmremote-hub"));

        remove(&entry).unwrap();
        assert_eq!(state_of(&entry), LoginStart::Off);
    }

    #[test]
    fn an_entry_turned_off_by_the_desktop_is_off_until_ticked_again() {
        let dir = TestDir::new("hidden");
        let entry = dir.entry();
        for mark in [
            "Hidden=true",
            "X-GNOME-Autostart-enabled=false",
            "X-MATE-Autostart-enabled = false",
        ] {
            add(&entry, "/usr/bin/jmremote-hub").unwrap();
            let text = std::fs::read_to_string(&entry).unwrap();
            std::fs::write(&entry, format!("{text}{mark}\n")).unwrap();
            assert_eq!(state_of(&entry), LoginStart::Off, "{mark}");
        }
        add(&entry, "/usr/bin/jmremote-hub").unwrap();
        assert_eq!(state_of(&entry), LoginStart::On);
    }

    #[test]
    fn only_the_main_group_counts() {
        let text = "# Hidden=true\n[Desktop Entry]\nName=x\n[Desktop Action a]\nHidden=true\n";
        assert_eq!(value_of(text, "Hidden"), None);
        assert_eq!(value_of(text, "Name"), Some("x"));
    }

    #[test]
    fn special_characters_in_the_path_survive() {
        let program = r#"/home/a b/"$x`\hub"#;
        let text = desktop_entry(program);
        assert_eq!(
            value_of(&text, "Exec"),
            Some(r#""/home/a b/\\"\\$x\\`\\\\hub" --at-login"#)
        );
        assert_eq!(unescape(value_of(&text, "TryExec").unwrap()), program);
        assert!(can_be_started(program));
        assert!(!can_be_started("/home/100%/hub"));
        assert!(!can_be_started("/home/a=b/hub"));
    }

    #[test]
    fn a_missing_program_is_noticed() {
        let dir = TestDir::new("moved");
        let entry = dir.entry();
        let here = std::env::current_exe().unwrap();
        add(&entry, here.to_str().unwrap()).unwrap();
        assert!(!program_is_gone(&entry));
        add(&entry, dir.0.join("gone").to_str().unwrap()).unwrap();
        assert!(program_is_gone(&entry));
        // An entry made by a desktop's own startup page has no TryExec of ours.
        std::fs::write(&entry, "[Desktop Entry]\nExec=jmremote-hub\n").unwrap();
        assert!(!program_is_gone(&entry));
    }

    #[test]
    fn the_config_folder_follows_the_specification() {
        // An absolute path on the OS the test runs on.
        let xdg = std::env::temp_dir();
        let home = Some("/home/me".into());
        assert_eq!(
            config_dir(Some(xdg.clone().into()), home.clone()),
            Some(xdg)
        );
        let default = Some(PathBuf::from("/home/me").join(".config"));
        assert_eq!(config_dir(Some("relative".into()), home.clone()), default);
        assert_eq!(config_dir(None, home), default);
        assert_eq!(config_dir(None, None), None);
    }
}
