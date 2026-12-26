#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p dist/site
python3 desktop/render.py website dist/site/index.html
cp desktop/ui/home.css desktop/ui/home.js website/site.css website/demo.js website/practice.html website/practice.js dist/site/
