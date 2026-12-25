#!/bin/zsh
# Builds JmRemote Hub for macOS (Apple Silicon and Intel in one app) into releases/<version>/:
# an installer (.pkg) and the bare app (.zip), signed and notarized.
#
#   zsh build_macos.zsh                   # release
#   zsh build_macos.zsh --skip-codesign   # test build for this Mac only, without Apple credentials
#
# Needs Xcode 16.4, bun, Rust (rustup) and the Tauri CLI 2.
#
# Credentials come from the environment, under the same names as in the plug-ins' build_macos.zsh:
#   CODESIGN_IDENTITY    "Developer ID Application: ..."  (default: the first one in the keychain,
#   INSTALLER_IDENTITY   "Developer ID Installer: ..."     of CODESIGN_TEAM_ID if that is set)
#   and for the notarization one of
#     APPLE_API_KEY_PATH, APPLE_API_KEY_ID (or APPLE_API_KEY), APPLE_API_ISSUER
#     NOTARYTOOL_PROFILE
#     APPLE_ID, APP_PASSWORD, TEAM_ID
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
HUB_DIR="$REPO_DIR/hub"
APP_DIR="$HUB_DIR/apps/hub-tauri"
APP_NAME="JmRemote Hub.app"
BUNDLE_ID=com.bucketrelay.jmremote.hub

fail() { echo "ERROR: $1" >&2; exit 1; }
step() { STEP="$1"; echo; echo "=== $1 ==="; }

# Some tools fail with a message that does not look like an error, so say where the build stopped.
STEP="start"
WORK_DIR=""
DONE=0
on_exit() {
    [[ -z "$WORK_DIR" ]] || rm -rf "$WORK_DIR"
    [[ "$DONE" == 1 ]] || echo "STOPPED at: $STEP" >&2
}
trap on_exit EXIT

SIGN=1
for arg in "$@"; do
    case "$arg" in
        --skip-codesign) SIGN=0 ;;
        *) fail "unknown argument: $arg" ;;
    esac
done

VERSION="$(sed -n '/^\[workspace\.package\]/,/^\[/s/^version *= *"\([^"]*\)".*/\1/p' "$HUB_DIR/Cargo.toml")"
[[ -n "$VERSION" ]] || fail "no [workspace.package] version in hub/Cargo.toml"
MIN_MACOS="$(sed -n 's/.*"minimumSystemVersion": *"\([0-9.]*\)".*/\1/p' "$APP_DIR/tauri.conf.json")"
[[ -n "$MIN_MACOS" ]] || fail "no minimumSystemVersion in hub/apps/hub-tauri/tauri.conf.json"

# --- Everything that can be missing, before the long part ---------------------------------------

step "JmRemote Hub $VERSION for macOS $MIN_MACOS and newer: check tools"
[[ "$(uname -s)" == Darwin ]] || fail "this script needs macOS"
command -v bun >/dev/null || fail "bun not found (https://bun.sh)"
command -v rustup >/dev/null || fail "rustup not found (https://rustup.rs); it provides Rust for both processor types"
cargo tauri --version || fail 'Tauri CLI not found: cargo install tauri-cli --version "^2" --locked'
# Xcode 27 cannot target anything older than macOS 12: use Xcode 16.4, like the plug-ins, for this
# process only (xcode-select stays as it is). Set DEVELOPER_DIR to use another one.
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode_16.4.app/Contents/Developer}"
[[ -d "$DEVELOPER_DIR" ]] || fail "Xcode not found: $DEVELOPER_DIR. Install Xcode 16.4 or set DEVELOPER_DIR."
echo "Developer tools: $DEVELOPER_DIR"
SDK_PATH="$(xcrun --sdk macosx --show-sdk-path)"
SDK_MIN_MACOS="$(/usr/libexec/PlistBuddy -c 'Print :SupportedTargets:macosx:MinimumDeploymentTarget' "$SDK_PATH/SDKSettings.plist")"
[[ "$(printf '%s\n' "$SDK_MIN_MACOS" "$MIN_MACOS" | sort -V | tail -n 1)" == "$MIN_MACOS" ]] ||
    fail "the selected SDK needs macOS $SDK_MIN_MACOS or later, and the hub supports $MIN_MACOS. Use Xcode 16.4."
rustup target add aarch64-apple-darwin x86_64-apple-darwin

# find_identity <kind> [security options]: the first certificate of that kind in the keychain
find_identity() {
    local kind="$1"
    shift
    security find-identity -v "$@" 2>/dev/null | awk -F'"' -v kind="$kind: " -v team="${CODESIGN_TEAM_ID:-}" \
        'index($2, kind) == 1 && (team == "" || index($2, team)) && !found++ { print $2 }' || true
}

NOTARY_ARGS=()
if [[ "$SIGN" == 1 ]]; then
    CODESIGN_IDENTITY="${CODESIGN_IDENTITY:-$(find_identity "Developer ID Application" -p codesigning)}"
    [[ -n "$CODESIGN_IDENTITY" ]] || fail "no Developer ID Application certificate in the keychain (or use --skip-codesign for a test build)"
    INSTALLER_IDENTITY="${INSTALLER_IDENTITY:-$(find_identity "Developer ID Installer")}"
    [[ -n "$INSTALLER_IDENTITY" ]] || fail "no Developer ID Installer certificate in the keychain"
    echo "Signing as: $CODESIGN_IDENTITY"
    echo "Installer:  $INSTALLER_IDENTITY"

    API_KEY_ID="${APPLE_API_KEY_ID:-${APPLE_API_KEY:-}}"
    if [[ -n "${APPLE_API_KEY_PATH:-}" && -n "$API_KEY_ID" && -n "${APPLE_API_ISSUER:-}" ]]; then
        NOTARY_ARGS=(--key "$APPLE_API_KEY_PATH" --key-id "$API_KEY_ID" --issuer "$APPLE_API_ISSUER")
    elif [[ -n "${NOTARYTOOL_PROFILE:-}" ]]; then
        NOTARY_ARGS=(--keychain-profile "$NOTARYTOOL_PROFILE")
    elif [[ -n "${APPLE_ID:-}" && -n "${APP_PASSWORD:-}" && -n "${TEAM_ID:-}" ]]; then
        NOTARY_ARGS=(--apple-id "$APPLE_ID" --password "$APP_PASSWORD" --team-id "$TEAM_ID")
    else
        fail "no notarization credentials: see the top of this script"
    fi
    xcrun notarytool history "${NOTARY_ARGS[@]}" >/dev/null || fail "Apple did not accept the notarization credentials"
    echo "Notarization credentials: accepted by Apple"
else
    echo "--skip-codesign: no Developer ID signature, no notarization"
fi

# --- Build --------------------------------------------------------------------------------------

step "Web bundles (phone page, hub window, licence list)"
cd "$REPO_DIR/web"
bun install --frozen-lockfile
bun run build
bun run build:admin   # regenerates src/admin/third-party-licenses.json first
if [[ -n "$(git -C "$REPO_DIR" status --porcelain -- web/src/admin/third-party-licenses.json 2>/dev/null)" ]]; then
    echo "Note: the licence list changed; commit web/src/admin/third-party-licenses.json."
fi

step "tauri build (universal)"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HUB_DIR/target}"
export MACOSX_DEPLOYMENT_TARGET="$MIN_MACOS"
BUILT_APP="$CARGO_TARGET_DIR/universal-apple-darwin/release/bundle/macos/$APP_NAME"
rm -rf "$BUILT_APP"
cd "$APP_DIR"
# Without these variables Tauri neither signs nor notarizes: both happen below, on the installer too.
env -u APPLE_SIGNING_IDENTITY -u APPLE_CERTIFICATE -u APPLE_API_KEY -u APPLE_API_ISSUER -u APPLE_ID \
    cargo tauri build --target universal-apple-darwin --bundles app
[[ -d "$BUILT_APP" ]] || fail "not found after the build: $BUILT_APP"

# --- Sign ---------------------------------------------------------------------------------------

step "Sign the app"
WORK_DIR="$CARGO_TARGET_DIR/macos-package"
rm -rf "$WORK_DIR"
# The package takes over the permissions of this folder, so they are those of /Applications.
mkdir -p "$WORK_DIR/Applications"
chmod 775 "$WORK_DIR/Applications"
APP="$WORK_DIR/Applications/$APP_NAME"
ditto --norsrc "$BUILT_APP" "$APP"   # without extended attributes, which codesign refuses

# One program without frameworks or helpers: signing the bundle covers everything in it.
if [[ "$SIGN" == 1 ]]; then
    codesign --force --timestamp --options runtime --sign "$CODESIGN_IDENTITY" "$APP"
else
    codesign --force --sign - "$APP"
fi
codesign --verify --deep --strict --verbose=2 "$APP"

PROGRAM="$APP/Contents/MacOS/jmremote-hub"
lipo "$PROGRAM" -verify_arch arm64 x86_64 || fail "the app does not contain both processor types"
echo "Processor types: $(lipo -archs "$PROGRAM")"
APP_MIN_MACOS="$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$APP/Contents/Info.plist")"
[[ "$APP_MIN_MACOS" == "$MIN_MACOS" ]] || fail "the app asks for macOS $APP_MIN_MACOS, expected $MIN_MACOS"
APP_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")"
[[ "$APP_VERSION" == "$VERSION" ]] || fail "the app says version $APP_VERSION, expected $VERSION"

# --- Installer ----------------------------------------------------------------------------------

step "Installer"
DEST="$REPO_DIR/releases/$VERSION"
NAME="JmRemoteHub_${VERSION}_macOS_universal"
[[ "$SIGN" == 1 ]] || NAME="${NAME}_unsigned"

# Not relocatable: otherwise the installer updates any copy of the app it finds, such as the one in
# hub/target, instead of the one in /Applications. Written by hand, as in the synths' build_macos.zsh:
# the list from "pkgbuild --analyze" can come without this entry.
cat > "$WORK_DIR/component.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<array>
  <dict>
    <key>BundleHasStrictIdentifier</key><true/>
    <key>BundleIsRelocatable</key><false/>
    <key>BundleIsVersionChecked</key><false/>
    <key>BundleOverwriteAction</key><string>upgrade</string>
    <key>RootRelativeBundlePath</key><string>$APP_NAME</string>
  </dict>
</array>
</plist>
EOF
mkdir -p "$WORK_DIR/packages" "$WORK_DIR/resources"
pkgbuild --root "$WORK_DIR/Applications" --component-plist "$WORK_DIR/component.plist" \
    --identifier "$BUNDLE_ID" --version "$VERSION" --install-location /Applications \
    --ownership recommended "$WORK_DIR/packages/hub.pkg"
pkgutil --expand "$WORK_DIR/packages/hub.pkg" "$WORK_DIR/expanded"
if sed -n '/<relocate>/,/<\/relocate>/p' "$WORK_DIR/expanded/PackageInfo" | grep -q '<bundle'; then
    fail "the installer would follow a copy of the app outside /Applications"
fi

cp "$REPO_DIR/LICENSE" "$WORK_DIR/resources/LICENSE.txt"
# must-close: the installer asks the user to quit a running hub first.
cat > "$WORK_DIR/Distribution.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="1">
  <title>JmRemote Hub $VERSION</title>
  <license file="LICENSE.txt"/>
  <options customize="never" require-scripts="false" hostArchitectures="arm64,x86_64"/>
  <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>
  <volume-check>
    <allowed-os-versions><os-version min="$MIN_MACOS"/></allowed-os-versions>
  </volume-check>
  <choices-outline><line choice="hub"/></choices-outline>
  <choice id="hub" title="JmRemote Hub"><pkg-ref id="$BUNDLE_ID"/></choice>
  <pkg-ref id="$BUNDLE_ID">hub.pkg</pkg-ref>
  <pkg-ref id="$BUNDLE_ID"><must-close><app id="$BUNDLE_ID"/></must-close></pkg-ref>
</installer-gui-script>
EOF
PRODUCT_ARGS=(--distribution "$WORK_DIR/Distribution.xml" --package-path "$WORK_DIR/packages" --resources "$WORK_DIR/resources")
[[ "$SIGN" == 1 ]] && PRODUCT_ARGS+=(--sign "$INSTALLER_IDENTITY")
productbuild "${PRODUCT_ARGS[@]}" "$WORK_DIR/$NAME.pkg"

# --- Notarize -----------------------------------------------------------------------------------

if [[ "$SIGN" == 1 ]]; then
    step "Notarize (Apple checks the installer and the app in it; usually a few minutes)"
    xcrun notarytool submit "$WORK_DIR/$NAME.pkg" "${NOTARY_ARGS[@]}" --wait 2>&1 | tee "$WORK_DIR/notary.txt" || true
    if ! grep -q 'status: Accepted' "$WORK_DIR/notary.txt"; then
        SUBMISSION="$(awk '$1 == "id:" && !found++ { print $2 }' "$WORK_DIR/notary.txt")"
        [[ -n "$SUBMISSION" ]] && xcrun notarytool log "$SUBMISSION" "${NOTARY_ARGS[@]}" >&2 || true
        fail "the notarization failed (see above)"
    fi
    # Attach Apple's ticket to both, so that they open without a connection to Apple.
    xcrun stapler staple "$WORK_DIR/$NAME.pkg"
    xcrun stapler staple "$APP"
    spctl --assess --type install --verbose=2 "$WORK_DIR/$NAME.pkg"
    spctl --assess --type execute --verbose=2 "$APP"
fi

step "Copy to releases/$VERSION"
mkdir -p "$DEST"
rm -f "$DEST/$NAME.pkg" "$DEST/$NAME.zip"
cp "$WORK_DIR/$NAME.pkg" "$DEST/$NAME.pkg"
ditto -c -k --norsrc --keepParent "$APP" "$DEST/$NAME.zip"
DONE=1
echo "Done:"
ls -l "$DEST/$NAME".*
