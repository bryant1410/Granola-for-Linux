#!/usr/bin/env bash
# Build Granola from its macOS .dmg (with granola-linux.sh) and package it as a
# local AppImage. Nothing is installed or uploaded.
#
#   ./make-appimage.sh Granola.dmg [output.AppImage]
#
# The output defaults to ./Granola-<version>-<arch>.AppImage.
set -euo pipefail

DMG="${1:-}"
OUT="${2:-}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CACHE_DIR="${CACHE_DIR:-$REPO_DIR/.cache}"

die()  { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
step() { printf '\n\033[1;36m==>\033[0m \033[1m%s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }

[[ -n "$DMG" ]] || die "usage: $0 <path-to-granola.dmg> [output.AppImage]"
[[ -f "$DMG" ]] || die "no such file: $DMG"

# appimagetool and the AppImage runtime it embeds, pinned by version and by
# the SHA-256 GitHub reports for each release asset.
TOOL_VER=1.9.1
RUNTIME_VER=20251108
case "$(uname -m)" in
  x86_64)
    AI_ARCH=x86_64
    TOOL_SHA=ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0
    RUNTIME_SHA=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d ;;
  aarch64|arm64)
    AI_ARCH=aarch64
    TOOL_SHA=f0837e7448a0c1e4e650a93bb3e85802546e60654ef287576f46c71c126a9158
    RUNTIME_SHA=00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444 ;;
  *) die "unsupported architecture $(uname -m)" ;;
esac

WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
APPDIR="$WORK/AppDir"
mkdir -p "$CACHE_DIR"

# fetch <url> <file> <sha256>: download once into the cache, verify every time.
fetch() {
  local url="$1" file="$2" sha="$3"
  if [[ ! -f "$file" ]]; then
    curl -fsSL -o "$file.part" "$url" || die "could not download $url"
    mv "$file.part" "$file"
  fi
  echo "$sha  $file" | sha256sum -c --status - \
    || { rm -f "$file"; die "$(basename "$file") failed checksum verification (deleted; re-run to retry)"; }
  chmod +x "$file"
}

step "Fetching appimagetool $TOOL_VER and runtime $RUNTIME_VER"
TOOL="$CACHE_DIR/appimagetool-$TOOL_VER-$AI_ARCH.AppImage"
RUNTIME="$CACHE_DIR/appimage-runtime-$RUNTIME_VER-$AI_ARCH"
fetch "https://github.com/AppImage/appimagetool/releases/download/$TOOL_VER/appimagetool-$AI_ARCH.AppImage" "$TOOL" "$TOOL_SHA"
fetch "https://github.com/AppImage/type2-runtime/releases/download/$RUNTIME_VER/runtime-$AI_ARCH" "$RUNTIME" "$RUNTIME_SHA"
info "sha256 verified"

# Build without a desktop entry or granola:// handler: those belong to
# whoever integrates the AppImage (AppImageLauncher, Gear Lever, ...).
NO_DESKTOP=1 INSTALL_DIR="$APPDIR/granola" "$REPO_DIR/granola-linux.sh" "$DMG"

step "Packaging the AppImage"

VERSION="$(node -p "require('$APPDIR/granola/resources/app.asar.unpacked/package.json').version")"
[[ -n "$OUT" ]] || OUT="$PWD/Granola-$VERSION-$AI_ARCH.AppImage"

cp "$APPDIR/granola/granola-icon.png" "$APPDIR/granola.png"
ln -s granola.png "$APPDIR/.DirIcon"
cat > "$APPDIR/granola.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=Granola
Comment=AI Notepad for meetings
Exec=granola %U
Icon=granola
Terminal=false
Categories=Office;
StartupWMClass=granola
MimeType=x-scheme-handler/granola;
EOF

# AppRun starts the same launcher as a normal install (it restores the system
# audio monitor volume). The Chromium sandbox stays on: an AppImage cannot use
# the setuid chrome-sandbox (FUSE mounts are nosuid), so it relies on
# unprivileged user namespaces, which Ubuntu 23.10+ blocks without an AppArmor
# profile. A path-based profile does not fit an AppImage either: it mounts at a
# new /tmp/.mount_* path every run. So on those systems, say so and point at
# the regular install, rather than silently passing --no-sandbox to an app
# that renders remote content.
cat > "$APPDIR/AppRun" <<'EOF'
#!/usr/bin/env bash
HERE="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
if [[ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" == 1 ]]; then
  echo "granola-linux: this system restricts user namespaces (Ubuntu 23.10+), so the Chromium" >&2
  echo "sandbox cannot start from an AppImage. Use granola-linux.sh and its AppArmor profile instead." >&2
fi
exec "$HERE/granola/granola.sh" "$@"
EOF
chmod +x "$APPDIR/AppRun"

mkdir -p "$(dirname "$OUT")"
# APPIMAGE_EXTRACT_AND_RUN: run appimagetool without FUSE (CI, containers).
ARCH="$AI_ARCH" APPIMAGE_EXTRACT_AND_RUN=1 "$TOOL" --no-appstream \
  --runtime-file "$RUNTIME" "$APPDIR" "$OUT" >"$WORK/appimagetool.log" 2>&1 \
  || { tail -20 "$WORK/appimagetool.log"; die "appimagetool failed"; }

printf '\n\033[32m✓ %s\033[0m (%s)\n' "$OUT" "$(du -h "$OUT" | cut -f1)"
printf '  Run it with: %s\n\n' "$OUT"
