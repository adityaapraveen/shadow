#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
scratch=$(mktemp -d)
cleanup() {
  if [ -n "${dolphin_pid:-}" ]; then kill "$dolphin_pid" 2>/dev/null || true; wait "$dolphin_pid" || true; fi
  if [ -n "${bus_pid:-}" ]; then kill "$bus_pid" 2>/dev/null || true; fi
  rm -rf "$scratch"
}
trap cleanup EXIT
# Only the backend wrapper and Dolphin join this private bus.
dbus-daemon --session --fork --print-address=1 --print-pid=1 > "$scratch/bus"
SHADOW_TEST_FILE_BUS=$(head -1 "$scratch/bus")
bus_pid=$(tail -1 "$scratch/bus")
export SHADOW_TEST_FILE_BUS
env DBUS_SESSION_BUS_ADDRESS="$SHADOW_TEST_FILE_BUS" XDG_CONFIG_HOME="$scratch/config" \
  XDG_CACHE_HOME="$scratch/cache" QT_QPA_PLATFORM=wayland dolphin --daemon &
dolphin_pid=$!
DBUS_SESSION_BUS_ADDRESS="$SHADOW_TEST_FILE_BUS" gdbus wait --session --timeout 8 org.freedesktop.FileManager1
SHADOW_HANDOFF_ROOT="$scratch" GDK_BACKEND=wayland SHADOW_TEST_SAMPLE=1 /usr/bin/python3 tests/desktop_wayland.py "${1:-dist/desktop/shadow.py}"
