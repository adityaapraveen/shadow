# Testing

- Native Go tests exercise compilation, schema validation, exact workflow approval, scope and capability negotiation, input binding, and execution transitions. A scripted test adapter confirms a refusal stops dispatch before later effects.
- Browser acceptance installs the shipped manifest into a disposable profile, triggers Chrome's actual toolbar action and drives the popup and page. It records three tasks, reviews the normalized demonstrations, compiles and approves their workflows, runs them and checks page outcomes.
- Failure cases exercise an already-satisfied outcome, duplicate targets, a renamed control, wrong output, page-scope denial, non-loopback denial, cancellation and a closed popup. It checks profile restart persistence and absence of demonstration and replay field values from local storage.

See [DEVELOPMENT.md](DEVELOPMENT.md) for commands and [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for the tested environment. A new browser or operating system needs its own end-to-end run before it receives a support claim. Cross-document navigation, downloads and durable side effects need their own acceptance tests when implemented.

## Kubuntu desktop coverage

Go tests exercise exact approval binding, changed folder identity, traversal rejection, source and destination symlink refusal, destination collisions, cancellation before publish, mismatched content, and SQLite history across launches. Migration coverage confirms that a v1 workspace keeps its approvals and history, and a saved same-folder workflow still runs. Cross-folder approval checks cover reordered roles, alternate destinations and replacement directory identities. The native acceptance script opens and dismisses the choosers, supplies fixture paths, and drives the packaged app through teach, approve, run and activity on a clean workspace in both modes. The desktop launcher and package contents can be checked through package extraction. Global installation remains a separate check.


Download acceptance uses a real browser-managed transfer and a profile-local download directory. It confirms on-disk payload bytes and refusal on changed links and redirects.


Run `SHADOW_BROWSER=/usr/bin/google-chrome sh tests/dolphin-handoff.sh` from a graphical Kubuntu Wayland session after building the extension and lab. It runs Chrome and Dolphin in a private session bus, leaves Chrome's normal download delegate active, and matches the exact saved file URI sent to Dolphin's ShowItems API. The test also checks the saved bytes and run journal. It does not inspect Dolphin's rendered selection.

Run `GDK_BACKEND=wayland /usr/bin/python3 tests/media_wayland.py` after building the desktop app, with system VLC installed. An optional argument points at the extracted shadow.py. The test uses a temporary private bus for VLC and the backend, silent generated audio, and an isolated workspace. It drives the actual WebKit application and simulates the user's playback change through MPRIS.

Run `sh tests/copy-handoff.sh` after building the desktop app. Pass the extracted shadow.py as an optional argument. The test runs the GTK shell on Wayland and places Dolphin and the backend on a private D-Bus session. It checks explicit opt-in, acknowledgement, history, collision refusal and reset on the next run. Go tests cover URI encoding, cancellation, unavailable handoff and replaced paths.

Build with `sh build-desktop.sh` then run `SHADOW_BROWSER=/usr/bin/google-chrome node tests/design.mjs desktop`. Playwright uses a test bridge for layout and navigation checks at 1280 and 390 pixels, saves PNGs in dist/design and runs the preview under normal and reduced motion. The separate WebKit acceptance tests exercise real backend operations.

Run `GDK_BACKEND=wayland /usr/bin/python3 tests/watch_wayland.py dist/desktop/shadow.py` on a desktop with AT-SPI. Two temporary GTK processes expose synthetic controls. The test filters events to those processes, drives the real WebKit controls, and verifies ordered capture, two-line summary, state read-back, repeat replay, closed-window refusal and empty recording.

Run `/usr/bin/python3 tests/intent_test.py` for input projection, offline behavior and malformed output checks. With Ollama and qwen2.5:1.5b available, add `--live` to run a synthetic task. Set `SHADOW_TEST_AI=1` for tests/watch_wayland.py to require the packaged review UI to display a goal before replay.

With both builds and dist/shadow-lab available, run `SHADOW_TEST_PAIR=1 SHADOW_BROWSER=/usr/bin/google-chrome SHADOW_HEADED=0 npm run test:browser`. The disposable extension copy pre-grants the loopback practice site to avoid the Chrome permission dialog. The automatic case replaces the system launcher with a GTK fixture, closes both original tabs, visits the invitation in the test profile, checks two replay rows, invalidation and removal of remembered pages. Headed mode uses Chrome's actual command-line handoff into that profile. Keep the test desktop free of competing popups.

## Optional real application cold-start check

Use a dedicated test account with KCalc, FeatherPad, Chrome, Xvfb, xauth, xprop, dbus-run-session and the normal desktop and browser dependencies. Build both targets. Prepare a **disposable** Chrome user data directory at dist/testChrome with no personal browsing data. Persistently install the unpacked build via Load unpacked. Grant the two practice hosts through the extension when pairing the [Drawing desk](https://adityaapraveen.github.io/shadow/practice.html) and [Selenium form](https://www.selenium.dev/selenium/web/web-form.html). Exit that Chrome session before running `sh tests/cold-start.sh`. Do not use a personal Chrome directory. The test copies that directory into a temporary home and reloads the extension to pick up local changes.

The script creates an isolated X display and accessibility bus. The two native button candidates come from live AT-SPI controls because focus events alone miss some Qt clicks. The browser teacher uses the actual popup and live sites. After closing all three applications, the test uses the system desktop launchers and a Chrome command scoped to the temporary profile. Chrome test flags suppress first-run UI and expose a local test debugging port for result checks. Desktop never uses that debugging port in production. The test checks the digit 7, the second editor tab, a single drawing preview and the Selenium checkbox without submitting the form. It also checks that the temporary launch page is gone.
