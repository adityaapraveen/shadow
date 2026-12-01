# Licenses

Shadow source uses MIT. The extension includes the Go standard library and its matching wasm_exec.js helper. The build carries the Go license alongside these artifacts. Playwright and playwright-core use Apache-2.0 and are test dependencies. Chromium builds have separate distributions and notices. OpenAdapt's root uses MIT. Research candidates are not bundled and require package-level license review before integration.

## Candidate repository license screen

- MIT candidates include [OpenAdapt](https://github.com/OpenAdaptAI/OpenAdapt/blob/main/LICENSE), [Browser Use](https://github.com/browser-use/browser-use), [WXT](https://github.com/wxt-dev/wxt), [xa11y](https://github.com/xa11y/xa11y), [Touchpoint](https://github.com/Touchpoint-Labs/touchpoint), [FlaUI](https://github.com/FlaUI/FlaUI), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [Ollama](https://github.com/ollama/ollama) and the [MCP specification repository](https://github.com/modelcontextprotocol/modelcontextprotocol).
- The repository declarations for [Tauri](https://github.com/tauri-apps/tauri) and [Accessibility CLI](https://github.com/DioxusLabs/accessibility-cli) include Apache-2.0 and MIT. [Appium](https://github.com/appium/appium), [OpenCV](https://github.com/opencv/opencv) and [Playwright](https://github.com/microsoft/playwright) declare Apache-2.0.
- [ActivityWatch](https://github.com/ActivityWatch/activitywatch) declares MPL-2.0 and [AutoHotkey](https://github.com/AutoHotkey/AutoHotkey) declares GPL-2.0. Check covered-file and redistribution obligations before any code reuse.

This is a screen of the public repository declarations. Binaries, models, SDKs, submodules and dependencies can carry additional notices and obligations. Audit the exact artifacts before shipping an integration.

The desktop package includes the Shadow Go backend and a copy of Go's BSD-style license. It uses system GTK, WebKitGTK, PyGObject and SQLite at runtime. These libraries come from the platform package manager and are distributed independently.
