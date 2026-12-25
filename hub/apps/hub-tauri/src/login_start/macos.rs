//! macOS 13 and later: the app itself as a login item (`SMAppService.mainApp`), Apple's
//! replacement for LaunchAgents written by hand and for AppleScript login items.
//!
//! macOS tells the user that a login item was added and lists it in System Settings > General >
//! Login Items & Extensions. An app the user has turned off there needs their approval again.

use super::LoginStart;
use objc2::{available, msg_send};
use objc2_foundation::NSAppleEventManager;
use objc2_service_management::{SMAppService, SMAppServiceStatus};

/// Four-character codes of the launch event (AE.framework: AppleEvents.h, AERegistry.h).
const OPEN_APPLICATION: u32 = u32::from_be_bytes(*b"oapp"); // kAEOpenApplication
const PROPERTY_DATA: u32 = u32::from_be_bytes(*b"prdt"); // keyAEPropData
const LAUNCHED_AS_LOGIN_ITEM: u32 = u32::from_be_bytes(*b"lgit"); // keyAELaunchedAsLogInItem

fn supported() -> bool {
    available!(macos = 13.0)
}

pub fn state() -> LoginStart {
    if !supported() {
        return LoginStart::Unsupported;
    }
    // SAFETY: the class exists since macOS 13 (checked above); reading the status has no
    // requirements.
    match unsafe { SMAppService::mainAppService().status() } {
        SMAppServiceStatus::Enabled => LoginStart::On,
        SMAppServiceStatus::RequiresApproval => LoginStart::Blocked,
        // Never registered, or registered from a copy that is gone.
        _ => LoginStart::Off,
    }
}

pub fn set(enabled: bool) -> Result<(), String> {
    if !supported() {
        return Err("Starting at login needs macOS 13 or later.".into());
    }
    // SAFETY: as in `state`.
    let result = unsafe {
        let app = SMAppService::mainAppService();
        if enabled {
            app.registerAndReturnError()
        } else {
            app.unregisterAndReturnError()
        }
    };
    let Err(error) = result else { return Ok(()) };
    // Registering an app the user has turned off fails, and so does removing one that is not
    // registered. What counts is where that leaves the login item.
    match (enabled, state()) {
        (true, LoginStart::On | LoginStart::Blocked) | (false, LoginStart::Off) => Ok(()),
        _ => Err(format!(
            "macOS didn't change the login item: {}",
            error.localizedDescription()
        )),
    }
}

/// Nothing to do: macOS finds the app by its bundle identifier, not by its path.
pub fn repair() {}

pub fn open_settings() -> Result<(), String> {
    if !supported() {
        return Err("Starting at login needs macOS 13 or later.".into());
    }
    // SAFETY: as in `state`.
    unsafe { SMAppService::openSystemSettingsLoginItems() };
    Ok(())
}

/// Whether the launch event says that macOS opened the app as a login item. Only valid during
/// `applicationDidFinishLaunching`, which is when Tauri runs `setup`.
pub fn launched_as_login_item() -> bool {
    let Some(event) = NSAppleEventManager::sharedAppleEventManager().currentAppleEvent() else {
        return false;
    };
    // SAFETY: NSAppleEventDescriptor methods with the types of their declarations (AEEventID and
    // AEKeyword are 32-bit codes); the typed bindings would pull in all of CoreServices.
    unsafe {
        let id: u32 = msg_send![&*event, eventID];
        if id != OPEN_APPLICATION {
            return false;
        }
        let data: Option<objc2::rc::Retained<objc2_foundation::NSAppleEventDescriptor>> =
            msg_send![&*event, paramDescriptorForKeyword: PROPERTY_DATA];
        data.is_some_and(|data| data.enumCodeValue() == LAUNCHED_AS_LOGIN_ITEM)
    }
}
