#!/bin/sh
set -eu
cd "$(dirname "$0")"

if [ "$#" -ne 1 ]; then
  printf 'Usage: sh package-preview.sh OUTPUT_DIRECTORY\n' >&2
  exit 2
fi

output=$(realpath -m -- "$1")
if [ -e "$output" ]; then
  printf 'Choose a new directory for this preview.\n' >&2
  exit 2
fi

go_bin="${GO:-go}"
arch=$(dpkg --print-architecture)
if [ "$arch" != amd64 ]; then
  printf 'The preview package is currently tested on Kubuntu amd64.\n' >&2
  exit 2
fi

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
source=$scratch/source
assets=$scratch/assets
mkdir "$source" "$assets"
commit=$(git rev-parse HEAD)
git archive "$commit" > "$scratch/source.tar"
tar -xf "$scratch/source.tar" -C "$source"
(
  cd "$source"
  export GOFLAGS="${GOFLAGS:+$GOFLAGS }-buildvcs=false"
  sh build.sh
  sh package-desktop.sh
  "$go_bin" build -trimpath -o "$assets/shadow-lab-linux-amd64" ./cmd/lab

  cd dist
  zip -q -r "$assets/shadow-chromium.zip" chromium
  cp shadow_*_amd64.deb "$assets/"
)
(
  cd "$assets"
  sha256sum shadow-chromium.zip shadow-lab-linux-amd64 shadow_*_amd64.deb > SHA256SUMS
)
mkdir -p "$(dirname "$output")"
mkdir "$output"
cp "$assets/"* "$output/"
printf 'Built preview for %s in %s\n' "$commit" "$output"
