#!/usr/bin/env sh
# Removes jIRC's user-installed icons and desktop launcher.
set -eu

ICON_ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"

rm -f "$APPS_DIR/jirc.desktop"
for size in 16 24 32 48 64 128 256 512; do
  rm -f "$ICON_ROOT/${size}x${size}/apps/jirc.png"
done

command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$ICON_ROOT" >/dev/null 2>&1 || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true

echo "Removed jIRC launcher and icons."
