#!/bin/sh
set -eu
cd "$(dirname "$0")"
sh build-desktop.sh
version=0.15.1
arch=$(dpkg --print-architecture)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT HUP INT TERM
install -d "$stage/DEBIAN" "$stage/usr/bin" "$stage/usr/lib/shadow/ui" \
  "$stage/usr/share/applications" "$stage/usr/share/doc/shadow"
install -m 755 desktop/package/shadow "$stage/usr/bin/shadow"
install -m 755 dist/desktop/shadow.py dist/desktop/shadow-backend "$stage/usr/lib/shadow/"
install -m 644 dist/desktop/recorder.py dist/desktop/tasks.py dist/desktop/intent.py dist/desktop/websession.py dist/desktop/chrometab.py dist/desktop/page.js "$stage/usr/lib/shadow/"
install -m 644 dist/desktop/ui/* "$stage/usr/lib/shadow/ui/"
install -m 644 desktop/package/org.shadow.Desktop.desktop "$stage/usr/share/applications/"
install -m 644 LICENSE "$stage/usr/share/doc/shadow/copyright"
install -m 644 dist/desktop/LICENSE-go "$stage/usr/share/doc/shadow/copyright-go"
cat > "$stage/DEBIAN/control" <<CONTROL
Package: shadow
Version: $version
Architecture: $arch
Section: utils
Priority: optional
Maintainer: Shadow contributors <maintainers@example.invalid>
Depends: gir1.2-soup-3.0, gir1.2-atspi-2.0, libglib2.0-0t64, systemd, libc6 (>= 2.39), libsqlite3-0 (>= 3.37), python3, python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1
Suggests: vlc
Description: Local workflow authoring and replay
 Shadow records or teaches supported tasks and verifies the result after execution.
 This package provides the native desktop workspace and local file copy adapter.
CONTROL
dpkg-deb --root-owner-group --build "$stage" "dist/shadow_${version}_${arch}.deb"
