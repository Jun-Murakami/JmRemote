#!/usr/bin/env bash
# Builds JmRemote Hub for Linux (deb, rpm and tar.gz) into releases/<version>/.
#
#   ./build_linux.sh            # in an Ubuntu 22.04 container (docker or podman): releases
#   ./build_linux.sh --native   # on this machine: test builds (needs bun, Rust, Tauri CLI,
#                               # and the packages listed in hub/Dockerfile.linux)
#
# A native build needs the glibc of the machine that made it, so release the container build.
# There is no AppImage on purpose: it would carry its own WebKitGTK, which is what draws empty
# windows on systems newer than the one it was built on. The packages use the system's.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HUB_DIR="$REPO_DIR/hub"
IMAGE=jmremote-hub-builder:22.04

# The packages keep the permissions of the files they are made from. A Windows drive in WSL
# (/mnt/c, /mnt/d) cannot store them: every file there, and then every installed file, is
# writable by everyone.
PROBE="$(mktemp "$REPO_DIR/.permission-check.XXXXXX")"
chmod 644 "$PROBE" || true
MODE="$(stat -c %a "$PROBE")"
rm -f "$PROBE"
if [[ "$MODE" != 644 ]]; then
    echo "ERROR: $REPO_DIR does not keep file permissions (a Windows drive in WSL?)." >&2
    echo "Clone the repository to a Linux file system, for example below ~, and build there." >&2
    exit 1
fi
# A copy made with its permissions (rsync -a, cp -a) brings them along from such a drive.
if [[ -n "$(find "$HUB_DIR/apps" -type f -perm -o=w -print -quit)" ]]; then
    echo "ERROR: files in $HUB_DIR/apps are writable by everyone, and would be in the packages." >&2
    echo "Clone the repository instead of copying it, or run: chmod -R go-w \"$REPO_DIR\"" >&2
    exit 1
fi

if [[ "${1:-}" != "--native" ]]; then
    if command -v docker >/dev/null; then
        ENGINE=(docker)
        docker info >/dev/null 2>&1 || ENGINE=(sudo docker)
        # Files made in the container belong to the caller.
        RUN_AS=(-u "$(id -u):$(id -g)")
    elif command -v podman >/dev/null; then
        ENGINE=(podman)
        RUN_AS=(--userns=keep-id)
        [[ "$(id -u)" == 0 ]] && RUN_AS=()
    else
        echo "ERROR: docker or podman not found (or use --native for a test build)" >&2
        exit 1
    fi
    "${ENGINE[@]}" build -f "$HUB_DIR/Dockerfile.linux" -t "$IMAGE" "$HUB_DIR/apps/hub-tauri/capabilities"
    # "bash <script>": a folder sync from Windows delivers the file without its executable bit.
    # :z shares the folder with the container on SELinux systems (Fedora); others ignore it.
    exec "${ENGINE[@]}" run --rm "${RUN_AS[@]}" -e HOME=/tmp/home \
        -e CARGO_TARGET_DIR=/work/hub/target/linux-container \
        -v "$REPO_DIR:/work:z" -w /work "$IMAGE" \
        bash -c 'mkdir -p "$HOME" && bash build_linux.sh --native'
fi

export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HUB_DIR/target/linux-native}"
VERSION="$(awk -F'"' '/^\[workspace\.package\]/{s=1} s && /^version/{print $2; exit}' "$HUB_DIR/Cargo.toml")"
[[ -n "$VERSION" ]] || { echo "ERROR: no [workspace.package] version in hub/Cargo.toml" >&2; exit 1; }
for tool in bun cargo; do
    command -v "$tool" >/dev/null || { echo "ERROR: $tool not found" >&2; exit 1; }
done
cargo tauri --version >/dev/null 2>&1 || {
    echo 'ERROR: Tauri CLI not found: cargo install tauri-cli --version "^2" --locked' >&2; exit 1; }

echo "=== JmRemote Hub $VERSION: web bundles (phone page, hub window, licence list) ==="
cd "$REPO_DIR/web"
bun install --frozen-lockfile
bun run build
bun run build:admin   # regenerates src/admin/third-party-licenses.json first
if [[ -n "$(git -C "$REPO_DIR" status --porcelain -- web/src/admin/third-party-licenses.json 2>/dev/null)" ]]; then
    echo "Note: the licence list changed; commit web/src/admin/third-party-licenses.json."
fi

echo "=== tauri build (deb, rpm) ==="
BUNDLE_DIR="$CARGO_TARGET_DIR/release/bundle"
rm -rf "$BUNDLE_DIR"
cd "$HUB_DIR/apps/hub-tauri"
cargo tauri build --bundles deb,rpm

echo "=== Copy to releases/$VERSION ==="
DEST="$REPO_DIR/releases/$VERSION"
NAME="JmRemoteHub_${VERSION}_Linux_x64"
mkdir -p "$DEST"
cp "$BUNDLE_DIR"/deb/*.deb "$DEST/$NAME.deb"
cp "$BUNDLE_DIR"/rpm/*.rpm "$DEST/$NAME.rpm"
# For other distributions: bin/ and share/, to unpack into ~/.local or /usr/local.
tar -C "$BUNDLE_DIR"/deb/*/data/usr --owner=0 --group=0 -czf "$DEST/$NAME.tar.gz" .

GLIBC="$(objdump -T "$CARGO_TARGET_DIR/release/jmremote-hub" | grep -o 'GLIBC_[0-9.]*' | sort -Vu | tail -1)"
echo "Done (needs $GLIBC or newer):"
ls -l "$DEST/$NAME".*
