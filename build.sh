#!/bin/sh
set -eu
cd "$(dirname "$0")"
go_bin="${GO:-go}"
output=dist/chromium
mkdir -p "$output"
cp extension/* desktop/page.js "$output/"
cp LICENSE "$output/LICENSE"
goroot=$("$go_bin" env GOROOT)
helper=$goroot/lib/wasm/wasm_exec.js
if [ ! -f "$helper" ]; then
  helper=$goroot/misc/wasm/wasm_exec.js
fi
cp "$helper" "$output/wasm_exec.js"
cp "$goroot/LICENSE" "$output/LICENSE-go"
GOOS=js GOARCH=wasm CGO_ENABLED=0 "$go_bin" build -trimpath -o "$output/runtime.wasm" ./cmd/wasm
printf 'Extension built at %s\n' "$output"
