//! Windows: a value in the user's `Run` registry key, which is what an app without a package
//! identity uses (the `StartupTask` API is for packaged apps).
//!
//! Task Manager and Settings > Apps > Startup list the value and keep the user's on/off switch
//! beside it, in `StartupApproved\Run`: 12 bytes whose first is even for on and odd for off (no
//! value: on). Microsoft does not document that format, so it is only read, and only to tell the
//! user why ticking the box has no effect. Writing it would undo the user's choice, which
//! Windows does not let packaged apps do either.

use super::{this_program, LoginStart, AT_LOGIN_ARG, ENTRY_NAME};
use std::io;
use std::path::Path;
use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
use winreg::RegKey;

/// The longest command line Windows takes from the `Run` key.
const MAX_COMMAND: usize = 260;

struct StartupKeys<'a> {
    run: &'a str,
    approved: &'a str,
}

const KEYS: StartupKeys = StartupKeys {
    run: r"Software\Microsoft\Windows\CurrentVersion\Run",
    approved: r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",
};

pub fn state() -> LoginStart {
    KEYS.state()
}

pub fn set(enabled: bool) -> Result<(), String> {
    if enabled {
        KEYS.add(&command_line(&this_program()?)?)
    } else {
        KEYS.remove()
    }
    .map_err(|e| format!("Couldn't change the Windows startup apps: {e}"))
}

pub fn repair() {
    let Some(program) = KEYS.command().as_deref().and_then(program_of) else {
        return;
    };
    if !Path::new(&program).exists() {
        match set(true) {
            Ok(()) => tracing::info!("start at login now points at this program"),
            Err(e) => tracing::warn!("{e}"),
        }
    }
}

impl StartupKeys<'_> {
    fn command(&self) -> Option<String> {
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(self.run)
            .and_then(|key| key.get_value(ENTRY_NAME))
            .ok()
    }

    fn turned_off_by_user(&self) -> bool {
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(self.approved)
            .and_then(|key| key.get_raw_value(ENTRY_NAME))
            .is_ok_and(|value| value.bytes.first().is_some_and(|b| b & 1 == 1))
    }

    fn state(&self) -> LoginStart {
        if self.command().is_none() {
            LoginStart::Off
        } else if self.turned_off_by_user() {
            LoginStart::Blocked
        } else {
            LoginStart::On
        }
    }

    fn add(&self, command: &str) -> io::Result<()> {
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(self.run)?;
        key.set_value(ENTRY_NAME, &command)
    }

    fn remove(&self) -> io::Result<()> {
        let removed = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(self.run, KEY_SET_VALUE)
            .and_then(|key| key.delete_value(ENTRY_NAME));
        match removed {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            other => other,
        }
    }
}

/// Quoted: without quotes Windows would first try `C:\Program.exe` for `C:\Program Files\…`.
fn command_line(program: &str) -> Result<String, String> {
    let command = format!("\"{program}\" {AT_LOGIN_ARG}");
    if command.encode_utf16().count() > MAX_COMMAND {
        return Err("The hub's folder path is too long for Windows to start it at login.".into());
    }
    Ok(command)
}

fn program_of(command: &str) -> Option<String> {
    let (program, _) = command.strip_prefix('"')?.split_once('"')?;
    Some(program.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use winreg::enums::RegType;
    use winreg::RegValue;

    /// Registry keys of the test's own; the real startup list is never touched.
    struct TestKeys {
        root: String,
        run: String,
        approved: String,
    }

    impl TestKeys {
        fn new(name: &str) -> Self {
            let root = format!(r"Software\JmRemote Hub test {name} {}", std::process::id());
            Self {
                run: format!(r"{root}\Run"),
                approved: format!(r"{root}\StartupApproved"),
                root,
            }
        }

        fn keys(&self) -> StartupKeys<'_> {
            StartupKeys {
                run: &self.run,
                approved: &self.approved,
            }
        }

        fn windows_records(&self, first_byte: u8) {
            let mut bytes = vec![0u8; 12];
            bytes[0] = first_byte;
            let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
                .create_subkey(&self.approved)
                .unwrap();
            let value = RegValue {
                bytes: bytes.into(),
                vtype: RegType::REG_BINARY,
            };
            key.set_raw_value(ENTRY_NAME, &value).unwrap();
        }
    }

    impl Drop for TestKeys {
        fn drop(&mut self) {
            let _ = RegKey::predef(HKEY_CURRENT_USER).delete_subkey_all(&self.root);
        }
    }

    #[test]
    fn the_entry_is_added_and_removed() {
        let test = TestKeys::new("add-remove");
        let keys = test.keys();
        assert_eq!(keys.state(), LoginStart::Off);
        keys.remove().expect("nothing to remove is fine");

        keys.add("\"C:\\hub.exe\" --at-login").unwrap();
        assert_eq!(keys.state(), LoginStart::On);
        assert_eq!(keys.command().unwrap(), "\"C:\\hub.exe\" --at-login");

        keys.remove().unwrap();
        assert_eq!(keys.state(), LoginStart::Off);
    }

    #[test]
    fn a_switch_turned_off_in_windows_is_reported_and_kept() {
        let test = TestKeys::new("blocked");
        let keys = test.keys();
        keys.add("x").unwrap();
        // On, with and without the bytes Windows has been seen to write.
        for on in [0x02, 0x06, 0x00] {
            test.windows_records(on);
            assert_eq!(keys.state(), LoginStart::On, "{on:#04x}");
        }
        // Off; the time stamp after it may be missing, so only the first byte counts.
        for off in [0x03, 0x01, 0x07] {
            test.windows_records(off);
            assert_eq!(keys.state(), LoginStart::Blocked, "{off:#04x}");
        }
        // Ticking the box again does not override the user's choice in Windows.
        keys.add("x").unwrap();
        assert_eq!(keys.state(), LoginStart::Blocked);
        // Nothing to block once the entry is gone.
        keys.remove().unwrap();
        assert_eq!(keys.state(), LoginStart::Off);
    }

    #[test]
    fn the_program_path_is_quoted_and_read_back() {
        let program = r"C:\Program Files\JmRemote Hub\jmremote-hub.exe";
        let command = command_line(program).unwrap();
        assert_eq!(command, format!("\"{program}\" --at-login"));
        assert_eq!(program_of(&command).as_deref(), Some(program));
        // Written by something else: not ours to repair.
        assert_eq!(program_of(r"C:\hub.exe --at-login"), None);
    }

    #[test]
    fn a_command_windows_would_ignore_is_refused() {
        let fits = "x".repeat(MAX_COMMAND - "\"\" --at-login".len());
        assert!(command_line(&fits).is_ok());
        assert!(command_line(&format!("{fits}x")).is_err());
    }
}
