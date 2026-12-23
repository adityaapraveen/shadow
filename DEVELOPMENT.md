# Development

The application build has no npm dependencies. Go compiles runtime/ to WebAssembly via cmd/wasm/, and build.sh copies extension/ and the version-matched Go bootstrap into dist/chromium. The Go toolchain also builds the loopback lab under cmd/lab/. Playwright is a development-only dependency.

```sh
go test ./...
go vet ./...
sh build.sh
go build -o dist/shadow-lab ./cmd/lab
npm ci
SHADOW_BROWSER=/usr/bin/google-chrome npm run test:browser
```

The browser suite requires Node.js 20+, a recent Chrome supporting the DevTools extension testing commands, permission to start a loopback server, and a graphical session for the toolbar test. On Wayland it explicitly launches Chrome with its Wayland backend. It uses a disposable Chrome profile and starts the lab on an ephemeral loopback port. Alternatively, install the matching browser with npx playwright install chromium and omit SHADOW_BROWSER. The sandbox remains enabled for the Chrome process.

For UI changes, edit extension/ and rerun the build. Use **Reload** on the unpacked extension in Chrome before testing. If the browser reports an old adapter after reloading the extension, reload the lab tab too. Check [TESTING.md](TESTING.md) and update evidence in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

## Kubuntu desktop

Run these commands on Kubuntu from the checkout.

```sh
sh build-desktop.sh
GDK_BACKEND=wayland /usr/bin/python3 tests/desktop_wayland.py
GDK_BACKEND=wayland SHADOW_TEST_SAMPLE=1 /usr/bin/python3 tests/desktop_wayland.py
GDK_BACKEND=wayland SHADOW_TEST_CROSS_FOLDER=1 /usr/bin/python3 tests/desktop_wayland.py
sh package-desktop.sh
```

The desktop backend uses Go with CGo, pkg-config, GIO and SQLite development headers. The shell uses system Python with GTK 3 and WebKitGTK 4.1 introspection. The test launches the real GTK window, bridges to the Go executable, and uses a temporary SQLite store and synthetic input. It opens and cancels the native chooser, then injects a fixture path. The cross-folder case exercises the destination chooser as well. Browser and desktop acceptance can run with current user permissions. Packaging and extraction do not require root.

For a downloadable preview, build the committed revision with the instructions in [PREVIEW.md](PREVIEW.md).

## Desktop landing page

Run `sh build-site.sh` and serve `dist/site` with `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist/site`. The site shares the static hero and local in-memory demo with the desktop shell. Only the four generated site files are deployed to GitHub Pages. Update the version and download URL in website/index.html and its test when publishing a new desktop package.

After building the site and desktop, use `SHADOW_BROWSER=/usr/bin/google-chrome node tests/design.mjs desktop site` to check both layouts and capture screenshots in dist/design.
