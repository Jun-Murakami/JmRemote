#!/bin/zsh
# Packs JmRemote Hub and the eight JUCE plug-ins into one macOS installer (.pkg) in releases/<version>/,
# signed and notarized.
#
#   zsh build_all_in_one_macos.zsh                   # release
#   zsh build_all_in_one_macos.zsh --skip-codesign   # test build for this Mac only; also accepts an unsigned hub
#
# It builds none of them: it takes the finished packages of the hub (build_macos.zsh here) and of the
# plug-ins (build_macos.zsh in the repositories next to this one). Their component packages go in as they
# are, with the same identifiers, so each product can still be updated with its own installer.
#
# macOS shows one page with two groups, "Plug-ins" and "Formats". Each plug-in in each format is a hidden
# choice that follows the two. The rules, the same as in installer_all_in_one.iss:
#   - a format that is already installed is updated too, so that no plug-in is left in two versions
#   - a product of which a newer version is installed is left alone
#   - copies in the user's own Library (the plug-ins' installers offer "Install for me only") are replaced:
#     the new version goes to the system's Library, and tidy.pkg moves the old copy to the Trash
#
# Credentials come from the environment, under the same names as in build_macos.zsh:
#   INSTALLER_IDENTITY   "Developer ID Installer: ..."  (default: the first one in the keychain,
#                        of CODESIGN_TEAM_ID if that is set)
#   and for the notarization one of
#     APPLE_API_KEY_PATH, APPLE_API_KEY_ID (or APPLE_API_KEY), APPLE_API_ISSUER
#     NOTARYTOOL_PROFILE
#     APPLE_ID, APP_PASSWORD, TEAM_ID
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
PLUGINS_DIR="$(dirname "$REPO_DIR")"
PRODUCTS=(MixCompare ZeroEQ ZeroComp ZeroLimit ZeroGate ZeroStrip TinyVU TestTone)
FORMATS=(vst3 au clap aax app)
FIRST=MixCompare
PRODUCT_LIST="$(printf '%s, ' "${PRODUCTS[@]}")"
PRODUCT_LIST="${PRODUCT_LIST%, }"
HUB_ID=com.bucketrelay.jmremote.hub
TIDY_ID=com.bucketrelay.jmremote.all-in-one.tidy

typeset -A ABOUT FORMAT_TITLE COMPONENT
ABOUT=(
    MixCompare "Compares your mix with reference tracks."
    ZeroEQ     "Equalizer."
    ZeroComp   "Compressor."
    ZeroLimit  "Limiter."
    ZeroGate   "Gate."
    ZeroStrip  "Channel strip with the four effects above in five slots."
    TinyVU     "VU meter."
    TestTone   "Test signals."
)
FORMAT_TITLE=(vst3 "VST3" au "Audio Unit (Logic Pro, GarageBand)" clap "CLAP" aax "AAX (Pro Tools)" app "Standalone applications")
# The names of the component packages in the products' own packages, after "<Product>_"
COMPONENT=(vst3 VST3 au AU clap CLAP aax AAX app Standalone)

fail() { echo "ERROR: $1" >&2; exit 1; }
step() { STEP="$1"; echo; echo "=== $1 ==="; }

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

HUB_VERSION="$(sed -n '/^\[workspace\.package\]/,/^\[/s/^version *= *"\([^"]*\)".*/\1/p' "$REPO_DIR/hub/Cargo.toml")"
[[ -n "$HUB_VERSION" ]] || fail "no [workspace.package] version in hub/Cargo.toml"
# The plug-ins support the same versions of macOS as the hub.
MIN_MACOS="$(sed -n 's/.*"minimumSystemVersion": *"\([0-9.]*\)".*/\1/p' "$REPO_DIR/hub/apps/hub-tauri/tauri.conf.json")"
[[ -n "$MIN_MACOS" ]] || fail "no minimumSystemVersion in hub/apps/hub-tauri/tauri.conf.json"

# --- Everything that can be missing, before the long part ---------------------------------------

step "All-in-one installer $HUB_VERSION for macOS $MIN_MACOS and newer: check the packages"
[[ "$(uname -s)" == Darwin ]] || fail "this script needs macOS"

typeset -A VERSION PACKAGE
VERSION[hub]="$HUB_VERSION"
PACKAGE[hub]="$REPO_DIR/releases/$HUB_VERSION/JmRemoteHub_${HUB_VERSION}_macOS_universal.pkg"
if [[ "$SIGN" == 0 && ! -f "${PACKAGE[hub]}" ]]; then
    PACKAGE[hub]="${PACKAGE[hub]%.pkg}_unsigned.pkg"
fi
for product in "${PRODUCTS[@]}"; do
    [[ -f "$PLUGINS_DIR/$product/VERSION" ]] || fail "$product not found: its repository must be next to this one ($PLUGINS_DIR/$product)"
    VERSION[$product]="$(tr -d '[:space:]' < "$PLUGINS_DIR/$product/VERSION")"
    PACKAGE[$product]="$PLUGINS_DIR/$product/releases/${VERSION[$product]}/${product}_${VERSION[$product]}_macOS.pkg"
done
MISSING=0
for product in hub "${PRODUCTS[@]}"; do
    if [[ ! -f "${PACKAGE[$product]}" ]]; then
        echo "  missing: ${PACKAGE[$product]}" >&2
        MISSING=1
        continue
    fi
    if [[ "$SIGN" == 1 ]]; then
        pkgutil --check-signature "${PACKAGE[$product]}" >/dev/null || fail "not signed: ${PACKAGE[$product]}"
        xcrun stapler validate "${PACKAGE[$product]}" >/dev/null || fail "not notarized: ${PACKAGE[$product]}"
    fi
    echo "  $product ${VERSION[$product]}  $(stat -f %Sm -t '%Y-%m-%d %H:%M' "${PACKAGE[$product]}")"
done
[[ "$MISSING" == 0 ]] || fail "run the build_macos.zsh of these products first"

NOTARY_ARGS=()
if [[ "$SIGN" == 1 ]]; then
    INSTALLER_IDENTITY="${INSTALLER_IDENTITY:-$(security find-identity -v 2>/dev/null | awk -F'"' -v team="${CODESIGN_TEAM_ID:-}" \
        'index($2, "Developer ID Installer: ") == 1 && (team == "" || index($2, team)) && !found++ { print $2 }' || true)}"
    [[ -n "$INSTALLER_IDENTITY" ]] || fail "no Developer ID Installer certificate in the keychain (or use --skip-codesign for a test build)"
    echo "Installer: $INSTALLER_IDENTITY"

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

# --- Take the component packages out of the products' packages ------------------------------------

step "Component packages"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/jmremote-all-in-one.XXXXXX")"
mkdir -p "$WORK_DIR/expanded" "$WORK_DIR/packages" "$WORK_DIR/resources" "$WORK_DIR/tidy-scripts"

# take <expanded component> <file name>: packs it again as it is, and sets PACKAGE_ID
PACKAGE_ID=""
take() {
    [[ -f "$1/PackageInfo" ]] || fail "not found in the product's package: $(basename "$1")"
    PACKAGE_ID="$(sed -n 's/.*<pkg-info[^>]* identifier="\([^"]*\)".*/\1/p' "$1/PackageInfo" | head -n 1)"
    [[ -n "$PACKAGE_ID" ]] || fail "no identifier in $(basename "$1")"
    # A relocatable package would follow a copy of the program to any other folder.
    if sed -n '/<relocate>/,/<\/relocate>/p' "$1/PackageInfo" | grep -q '<bundle'; then
        fail "$(basename "$1") is relocatable"
    fi
    pkgutil --flatten "$1" "$WORK_DIR/packages/$2"
}

typeset -A IDS   # "<product>_<format>" -> identifier of the component package
for product in hub "${PRODUCTS[@]}"; do
    pkgutil --expand "${PACKAGE[$product]}" "$WORK_DIR/expanded/$product"
    if [[ "$product" == hub ]]; then
        take "$WORK_DIR/expanded/hub/hub.pkg" hub.pkg
        [[ "$PACKAGE_ID" == "$HUB_ID" ]] || fail "the hub's package has the identifier $PACKAGE_ID"
    else
        for format in "${FORMATS[@]}"; do
            name="${product}_${COMPONENT[$format]}.pkg"
            take "$WORK_DIR/expanded/$product/$name" "$name"
            IDS[${product}_$format]="$PACKAGE_ID"
        done
    fi
    rm -rf "$WORK_DIR/expanded/$product"
    echo "  ${product}: ok"
done

# --- tidy.pkg: old copies in the user's own folders ------------------------------------------------

# Runs after the other packages. A DAW would otherwise find the plug-in twice, and may prefer the old one.
{
    echo '#!/bin/sh'
    echo "PRODUCTS=\"${PRODUCTS[*]}\""
    cat <<'EOF'
# Moves an older copy of a plug-in in the user's own Library to the Trash, if the same plug-in is now in
# the system's Library. Never makes the installation fail.
user="$(/usr/bin/stat -f%Su /dev/console 2>/dev/null)"
[ -n "$user" ] && [ "$user" != root ] || exit 0
home="$(/usr/bin/dscl . -read "/Users/$user" NFSHomeDirectory 2>/dev/null | /usr/bin/tr -d '\n' | /usr/bin/sed 's/^NFSHomeDirectory: *//')"
[ -d "$home" ] || exit 0

version_of() {
    /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$1/Contents/Info.plist" 2>/dev/null
}

# is_newer A B: A is a newer version than B
is_newer() {
    /usr/bin/awk -v a="$1" -v b="$2" 'BEGIN {
        n = split(a, x, "."); m = split(b, y, "."); if (m > n) n = m
        for (i = 1; i <= n; i++) if (x[i] + 0 != y[i] + 0) exit !(x[i] + 0 > y[i] + 0)
        exit 1 }'
}

# put_away BUNDLE FOLDER: as the user, so that nothing outside the user's own files can be touched
put_away() {
    name="$(/usr/bin/basename "$1")"
    /usr/bin/sudo -u "$user" /bin/mkdir -p "$2" 2>/dev/null
    /usr/bin/sudo -u "$user" /bin/mv -n "$1" "$2/${name%.*} (replaced $(/bin/date +%Y-%m-%d\ %H.%M.%S)).${name##*.}" 2>/dev/null
    [ ! -e "$1" ]
}

for product in $PRODUCTS; do
    for place in "Library/Audio/Plug-Ins/VST3/$product.vst3" "Library/Audio/Plug-Ins/Components/$product.component" \
                 "Library/Audio/Plug-Ins/CLAP/$product.clap" "Library/Application Support/Avid/Audio/Plug-Ins/$product.aaxplugin" \
                 "Applications/$product.app"; do
        old="$home/$place"
        [ -d "$old" ] && [ ! -L "$old" ] && [ -d "/$place" ] || continue
        [ "$old" -ef "/$place" ] && continue
        if is_newer "$(version_of "$old")" "$(version_of "/$place")"; then
            echo "Left alone, it is newer: $old"
        # macOS may protect the Trash even from an installer
        elif put_away "$old" "$home/.Trash" || put_away "$old" "$home/Library/Audio/Plug-Ins/Replaced"; then
            echo "Moved away: $old"
        else
            echo "Could not move away: $old"
        fi
    done
done
exit 0
EOF
} > "$WORK_DIR/tidy-scripts/postinstall"
chmod 755 "$WORK_DIR/tidy-scripts/postinstall"
sh -n "$WORK_DIR/tidy-scripts/postinstall"
pkgbuild --nopayload --scripts "$WORK_DIR/tidy-scripts" --identifier "$TIDY_ID" --version "$HUB_VERSION" "$WORK_DIR/packages/tidy.pkg"

# --- Installer ----------------------------------------------------------------------------------

step "Installer"
for product in "${PRODUCTS[@]}"; do
    diff -qbB "$PLUGINS_DIR/$product/LICENSE" "$PLUGINS_DIR/$FIRST/LICENSE" >/dev/null ||
        fail "$product has another licence text than $FIRST"
done
LINE="------------------------------------------------------------------------"
{
    printf 'JmRemote Hub is under the MIT License.\n\n'
    printf 'The plug-ins (%s) are under the GNU Affero General Public License, version 3 or later.\n\n' "$PRODUCT_LIST"
    # The AGPL asks for the way to the source code next to the program.
    echo "They are separate programs that this installer only brings together. The source code of each version is at:"
    printf '  https://github.com/Jun-Murakami/%s\n' JmRemote "${PRODUCTS[@]}"
    printf '\nBoth licences follow.\n'
    printf '\n%s\n\n' "$LINE"
    cat "$REPO_DIR/LICENSE"
    printf '\n%s\n\n' "$LINE"
    cat "$PLUGINS_DIR/$FIRST/LICENSE"
} > "$WORK_DIR/resources/LICENSE.txt"
cat > "$WORK_DIR/resources/Welcome.txt" <<EOF
This installs JmRemote Hub and the plug-ins you choose:

$PRODUCT_LIST.

Versions that are already installed are updated.

Please close your DAW before continuing.
EOF

# any <prefix> <names...>: "choices['<prefix><name>'].selected || ..."
any() {
    local prefix="$1" out="" name
    shift
    for name in "$@"; do
        out+="${out:+ || }choices['$prefix$name'].selected"
    done
    echo "$out"
}

# Note: "selected" is evaluated again at every click, "start_selected" only once. So the choices the user
# sees have the second, and the hidden ones the first.
{
    cat <<EOF
<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="1">
  <title>JmRemote All-in-One $HUB_VERSION</title>
  <welcome file="Welcome.txt"/>
  <license file="LICENSE.txt"/>
  <options customize="always" require-scripts="false" allow-external-scripts="no" hostArchitectures="arm64,x86_64"/>
  <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>
  <volume-check>
    <allowed-os-versions><os-version min="$MIN_MACOS"/></allowed-os-versions>
  </volume-check>
  <script><![CDATA[
var VERSIONS = {
EOF
    for product in "${PRODUCTS[@]}"; do
        echo "  '$product': '${VERSION[$product]}',"
    done
    cat <<EOF
  'JmRemote Hub': '$HUB_VERSION'
};
EOF
    cat <<'EOF'
var FORMATS = ['vst3', 'au', 'clap', 'aax', 'app'];

function placeOf(product, format) {
  switch (format) {
    case 'vst3': return '/Library/Audio/Plug-Ins/VST3/' + product + '.vst3';
    case 'au': return '/Library/Audio/Plug-Ins/Components/' + product + '.component';
    case 'clap': return '/Library/Audio/Plug-Ins/CLAP/' + product + '.clap';
    case 'aax': return '/Library/Application Support/Avid/Audio/Plug-Ins/' + product + '.aaxplugin';
    default: return '/Applications/' + product + '.app';
  }
}

// The system's folders and the user's own, if the installer tells where those are
function roots() {
  var home = '';
  try { home = system.env.HOME || ''; } catch (e) {}
  return home && home !== '/' ? ['', home] : [''];
}

function isThere(product, format) {
  var all = roots();
  for (var i = 0; i < all.length; i++)
    if (system.files.fileExistsAtPath(all[i] + placeOf(product, format))) return true;
  return false;
}

// A newer version than ours is installed, in any format
function isNewer(product) {
  var all = roots();
  for (var i = 0; i < all.length; i++)
    for (var j = 0; j < FORMATS.length; j++) {
      var path = all[i] + placeOf(product, FORMATS[j]);
      if (!system.files.fileExistsAtPath(path)) continue;
      var info = system.files.bundleAtPath(path);
      var version = info && info.CFBundleShortVersionString;
      if (version && system.compareVersions(version, VERSIONS[product]) > 0) return true;
    }
  return false;
}

// The formats that are in use on this computer, or all of them on a new one
function isUsual(format) {
  var any = false;
  for (var product in VERSIONS) {
    if (product === 'JmRemote Hub') continue;
    for (var j = 0; j < FORMATS.length; j++)
      if (isThere(product, FORMATS[j])) {
        if (FORMATS[j] === format) return true;
        any = true;
      }
  }
  return !any;
}
  ]]></script>
  <choices-outline>
    <line choice="hub"/>
    <line choice="products">
EOF
    for product in "${PRODUCTS[@]}"; do echo "      <line choice=\"p_$product\"/>"; done
    echo '    </line>'
    echo '    <line choice="formats">'
    for format in "${FORMATS[@]}"; do echo "      <line choice=\"f_$format\"/>"; done
    echo '    </line>'
    for product in "${PRODUCTS[@]}"; do
        for format in "${FORMATS[@]}"; do echo "    <line choice=\"${product}_$format\"/>"; done
    done
    cat <<EOF
    <line choice="tidy"/>
  </choices-outline>

  <choice id="hub" title="JmRemote Hub $HUB_VERSION" description="Controls the plug-ins from a phone in the same network. Left alone if a newer version is installed." start_selected="!isNewer('JmRemote Hub')" start_enabled="!isNewer('JmRemote Hub')">
    <pkg-ref id="$HUB_ID"/>
  </choice>
  <choice id="products" title="Plug-ins" description="The plug-ins to install, in the formats selected below."/>
  <choice id="formats" title="Formats" description="The formats apply to all selected plug-ins. A format that is already installed is updated even if it is not selected here, so that no plug-in is left in two versions."/>
EOF
    for product in "${PRODUCTS[@]}"; do
        echo "  <choice id=\"p_$product\" title=\"$product ${VERSION[$product]}\" description=\"${ABOUT[$product]} Left alone if a newer version is installed.\" start_selected=\"!isNewer('$product')\" start_enabled=\"!isNewer('$product')\"/>"
    done
    for format in "${FORMATS[@]}"; do
        echo "  <choice id=\"f_$format\" title=\"${FORMAT_TITLE[$format]}\" start_selected=\"isUsual('$format')\"/>"
    done
    for product in "${PRODUCTS[@]}"; do
        for format in "${FORMATS[@]}"; do
            echo "  <choice id=\"${product}_$format\" title=\"$product ${COMPONENT[$format]}\" visible=\"false\" selected=\"choices['p_$product'].selected &amp;&amp; (choices['f_$format'].selected || isThere('$product', '$format')) &amp;&amp; !isNewer('$product')\"><pkg-ref id=\"${IDS[${product}_$format]}\"/></choice>"
        done
    done
    echo "  <choice id=\"tidy\" title=\"Old copies\" visible=\"false\" selected=\"$(any p_ "${PRODUCTS[@]}")\"><pkg-ref id=\"$TIDY_ID\"/></choice>"
    echo
    echo "  <pkg-ref id=\"$HUB_ID\">hub.pkg</pkg-ref>"
    # The installer asks the user to quit a running hub first.
    echo "  <pkg-ref id=\"$HUB_ID\"><must-close><app id=\"$HUB_ID\"/></must-close></pkg-ref>"
    for product in "${PRODUCTS[@]}"; do
        for format in "${FORMATS[@]}"; do
            echo "  <pkg-ref id=\"${IDS[${product}_$format]}\">${product}_${COMPONENT[$format]}.pkg</pkg-ref>"
        done
    done
    echo "  <pkg-ref id=\"$TIDY_ID\">tidy.pkg</pkg-ref>"
    echo '</installer-gui-script>'
} > "$WORK_DIR/Distribution.xml"
xmllint --noout "$WORK_DIR/Distribution.xml"

NAME="JmRemote_AllInOne_${HUB_VERSION}_macOS"
[[ "$SIGN" == 1 ]] || NAME="${NAME}_unsigned"
PRODUCT_ARGS=(--distribution "$WORK_DIR/Distribution.xml" --package-path "$WORK_DIR/packages" --resources "$WORK_DIR/resources")
[[ "$SIGN" == 1 ]] && PRODUCT_ARGS+=(--sign "$INSTALLER_IDENTITY")
productbuild "${PRODUCT_ARGS[@]}" "$WORK_DIR/$NAME.pkg"

# What macOS itself makes of the choices on this Mac. Installs nothing.
step "Check the choices"
installer -pkg "$WORK_DIR/$NAME.pkg" -target / -showChoicesXML > "$WORK_DIR/choices.xml"
for product in "${PRODUCTS[@]}"; do
    for format in "${FORMATS[@]}"; do
        grep -q "<string>${product}_$format</string>" "$WORK_DIR/choices.xml" || fail "the installer does not know the choice ${product}_$format"
    done
done
echo "All $(( ${#PRODUCTS[@]} * ${#FORMATS[@]} )) combinations are known"

# --- Notarize -----------------------------------------------------------------------------------

if [[ "$SIGN" == 1 ]]; then
    step "Notarize (Apple checks the installer and everything in it; usually a few minutes)"
    xcrun notarytool submit "$WORK_DIR/$NAME.pkg" "${NOTARY_ARGS[@]}" --wait 2>&1 | tee "$WORK_DIR/notary.txt" || true
    if ! grep -q 'status: Accepted' "$WORK_DIR/notary.txt"; then
        SUBMISSION="$(awk '$1 == "id:" && !found++ { print $2 }' "$WORK_DIR/notary.txt")"
        [[ -n "$SUBMISSION" ]] && xcrun notarytool log "$SUBMISSION" "${NOTARY_ARGS[@]}" >&2 || true
        fail "the notarization failed (see above)"
    fi
    xcrun stapler staple "$WORK_DIR/$NAME.pkg"
    spctl --assess --type install --verbose=2 "$WORK_DIR/$NAME.pkg"
fi

step "Copy to releases/$HUB_VERSION"
DEST="$REPO_DIR/releases/$HUB_VERSION"
mkdir -p "$DEST"
rm -f "$DEST/$NAME.pkg"
cp "$WORK_DIR/$NAME.pkg" "$DEST/$NAME.pkg"
DONE=1
echo "Done:"
ls -l "$DEST/$NAME.pkg"
