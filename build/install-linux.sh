#!/usr/bin/env sh
# Installs jIRC's icons and a desktop launcher for the current user.
# Re-run any time after moving the project or regenerating icons.
set -eu

# Resolve the project directory (parent of this build/ folder)
BUILD_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_DIR=$(dirname -- "$BUILD_DIR")

ICON_ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
DESKTOP_FILE="$APPS_DIR/jirc.desktop"

# Pick a launch command: prefer the project's own Electron binary, else npx.
ELECTRON_BIN="$PROJECT_DIR/node_modules/electron/dist/electron"
if [ -x "$ELECTRON_BIN" ]; then
  EXEC="\"$ELECTRON_BIN\" \"$PROJECT_DIR\""
else
  EXEC="sh -c 'cd \"$PROJECT_DIR\" && npm start'"
fi

echo "jIRC project:  $PROJECT_DIR"
echo "Launch command: $EXEC"

# Install icons into the hicolor theme
for size in 16 24 32 48 64 128 256 512; do
  dest="$ICON_ROOT/${size}x${size}/apps"
  mkdir -p "$dest"
  cp "$BUILD_DIR/icons/${size}x${size}.png" "$dest/jirc.png"
done

# Install the .desktop launcher with the resolved Exec line
mkdir -p "$APPS_DIR"
sed "s|__EXEC__|$EXEC|" "$BUILD_DIR/jirc.desktop" > "$DESKTOP_FILE"
chmod +x "$DESKTOP_FILE"

# Refresh caches (best-effort)
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$ICON_ROOT" >/dev/null 2>&1 || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true

echo "Installed launcher: $DESKTOP_FILE"
echo "Installed icons:    $ICON_ROOT/*/apps/jirc.png"
echo "Done. Look for \"jIRC\" in your application menu (log out/in if it doesn't appear immediately)."
