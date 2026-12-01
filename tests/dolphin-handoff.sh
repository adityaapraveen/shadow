#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
cat > "$scratch/session.conf" <<'CONFIG'
<busconfig>
  <type>session</type>
  <listen>unix:tmpdir=/tmp</listen>
  <auth>EXTERNAL</auth>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow receive_sender="*" eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>
CONFIG
export XDG_CONFIG_HOME="$scratch/config"
export XDG_CACHE_HOME="$scratch/cache"
export QT_QPA_PLATFORM=wayland
export SHADOW_TEST_DOLPHIN=1
export SHADOW_HEADED=1

# A private session gives this test exclusive use of Dolphin and leaves the user's
# file manager and desktop-portal state alone.
dbus-run-session --config-file="$scratch/session.conf" -- sh -eu -c '
  setsid dolphin --daemon &
  dolphin_pid=$!
  trap '\''kill -TERM -- "-$dolphin_pid" 2>/dev/null || true'\'' EXIT
  gdbus wait --session --timeout 8 org.freedesktop.FileManager1
  npm run test:browser
'
