#!/bin/sh
set -eu
cd "$(dirname "$0")"

go_bin="${GO:-go}"
output=dist/desktop
mkdir -p "$output/ui"
cp desktop/shadow.py desktop/recorder.py desktop/tasks.py desktop/intent.py desktop/websession.py desktop/chrometab.py desktop/page.js "$output/"
cp desktop/ui/* "$output/ui/"
python3 desktop/render.py desktop "$output/ui/index.html"
cp LICENSE "$output/LICENSE"
goroot=$("$go_bin" env GOROOT)
cp "$goroot/LICENSE" "$output/LICENSE-go"
CGO_ENABLED=1 "$go_bin" build -trimpath -o "$output/shadow-backend" ./cmd/desktop
chmod 755 "$output/shadow.py"
printf 'Desktop app built at %s/shadow.py\n' "$output"
