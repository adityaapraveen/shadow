#!/bin/sh
# Prepare dist/testChrome only with a disposable, persistently installed test extension.
set -eu
cd "$(dirname "$0")/.."
if [ "${1:-}" != inner ]; then
    test -f dist/testChrome/Default/Preferences
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    export HOME=$tmp XDG_RUNTIME_DIR=$tmp/runtime XDG_CONFIG_HOME=$tmp/.config
    export XDG_CACHE_HOME=$tmp/.cache XDG_DATA_HOME=$tmp/.local/share
    mkdir -m700 "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME"
    export SHADOW_TEACH_PROFILE=$tmp/teacher SHADOW_TEST_COLD=1
    cp -r dist/testChrome "$SHADOW_TEACH_PROFILE"
    xvfb-run -a -s '-screen 0 1200x900x24 -noreset -nolisten tcp' \
        env -u WAYLAND_DISPLAY -u AT_SPI_BUS_ADDRESS XDG_SESSION_TYPE=x11 XDG_CURRENT_DESKTOP=XFCE \
        GTK_USE_PORTAL=0 GDK_BACKEND=x11 QT_QPA_PLATFORM=xcb QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1 \
        dbus-run-session -- sh tests/cold-start.sh inner
    exit
fi
case "$XAUTHORITY" in *xvfb*) ;; *) exit 1;; esac
test "$SHADOW_TEST_COLD" = 1
# Qt 5 looks up the accessibility registry on the private display.
address=$(gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.a11y.Bus.GetAddress | cut -d"'" -f2)
gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.freedesktop.DBus.Properties.Set org.a11y.Status IsEnabled "<true>"
xprop -root -f AT_SPI_BUS 8s -set AT_SPI_BUS "$address"
/usr/bin/python3 tests/cold_start.py
