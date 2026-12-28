# Implementation status

## Phase 0

**IMPLEMENTED_UNVERIFIED.** Repository assessment, architecture decisions, OpenAdapt and upstream research, competitive and license review, threat model, workflow format, action protocol, platform status and backlog are documented. Some upstream implementation paths could not be loaded, and providers were not run or integrated. See [UPSTREAM.md](UPSTREAM.md).

## Phase 1 browser milestone

**TESTED on Kubuntu 24.04.5 LTS, x86-64, KDE Plasma 5.27.12, Wayland, Chrome 154.0.8037.92, Go 1.23.2 and Node 22.23.2.** The test loaded the real unpacked extension into a temporary profile, opened the toolbar popup through Chrome DevTools, used Playwright for the page interactions, and kept the Chrome sandbox enabled.

- **P0 recording and review.** TESTED. Start, pause, resume, select an outcome, stop, inspect normalized controls, compile, approve and save. See extension/content.js, extension/panel.js and tests/browser.test.mjs.
- **P0 workflow schema and permissions.** TESTED. Exact plan digest, approved origin and path, capability negotiation and input binding. Scope denial is covered by both browser and Go checks. See runtime/workflow.go and runtime/workflow_test.go.
- **P0 runtime and verification.** TESTED. A queue filter, parameterized note preview and delayed report preview are replayed through the actual DOM adapter. The suite covers stale results, ambiguous and missing controls, wrong outcomes, emergency stop, interrupted runs, and existing saved data after browser restart. See runtime/execution.go, extension/browser.js and tests/browser.test.mjs.
- **P0 local history and privacy bounds.** TESTED. The browser retains saved workflows and 50 recent runs. The test verifies that typed demonstration and replay input strings do not enter local storage. DOM labels and approved literal outcomes are retained.
- **P0 distribution.** TESTED for unpacked installation through Chrome's developer API. The quickstart gives the manual Chrome workflow. No signed package or store release exists.

Browser results were 8 passes including the parent suite and 7 subtests. The native Go tests, go vet, gofmt and JavaScript syntax checks also passed. The replay adapter is limited to local HTTP on localhost or 127.0.0.1, a single top-level document, named supported controls, and DOM evidence. Closing the popup interrupts the run. Query strings and fragments are outside the scope identity. A renamed target stops the run and needs a new recording.

## Phase 2 desktop increment

**TESTED on Kubuntu 24.04.5 LTS x86-64, KDE Plasma 5.27.12 on Wayland.** The app ran in GTK 3.24.41 and WebKitGTK 2.52.6, with Go 1.23.2 and SQLite 3.45.1. A freshly extracted amd64 .deb passed UI acceptance for teaching, reviewing and approving a copy, verified publication, and recent activity. Go tests and go vet passed. The Chrome suite still passed all eight reported tests.

- **P1 desktop workspace.** TESTED. The package launcher resolves bundled assets and starts the GTK/WebKit app. The UI stores approvals and history locally through Go and SQLite. See desktop/shadow.py, desktop/ui and tests/desktop_wayland.py.
- **P1 file capability.** TESTED. Folder binding, basename-only inputs, atomic no-replace publication, cancellation before publish, and read-back verification. Tests cover symlinks, collisions, changed directory identity and staged inode replacement. See desktop/backend and runtime/files.go.
- **P1 package.** TESTED for package creation and extraction. System installation and application-menu registration were not performed.
- **P1 native chooser.** PARTIALLY TESTED. The test opened and cancelled the native chooser, then used a fixture selection to complete the workflow. GTK reported that this session could not export the parent-window handle through xdg-foreign. Actual KDE portal selection and dialog parenting need a manual or compositor-specific check.
- **P1 desktop breadth.** NOT_STARTED. Tauri, native interaction observation, suspend/resume, richer file operations and OpenAdapt integration remain future work. The existing GTK/WebKit shell is a deliberate Kubuntu-first choice.

## Phase 2 checkpoint 0.3.0

**TESTED on the same Kubuntu Wayland host.** The extracted amd64 package taught and verified both same-folder copies and copies between separate approved folders. Cross-folder replay kept the original basename. The tests opened and dismissed both native chooser types and supplied fixture selections. Manual KDE selection and dialog parenting remain unverified.

SQLite schema v2 was exercised against a database created and used by the previous GitHub checkpoint. The saved approval and prior run survived, a new copy verified using the original approval, and SQLite integrity checks passed. Go tests and vet passed, and Chrome reported all eight regression tests passing.

## Browser download checkpoint

**TESTED on Kubuntu Wayland and Chrome 154.** The extension teaches a visible local report link without starting a download during review. A run reads the approved same-origin path, starts a new Chrome download and checks that transfer's completion. Browser acceptance separately checked the downloaded CSV bytes and refused changed link targets and redirects. Go tests, vet and all nine browser test results passed.

The first download capability accepts up to 1 MiB of local text, CSV or JSON. It uses Chrome's Downloads permission and leaves filename collision handling to Chrome. The optional native file manager handoff is covered below.

## Chrome-to-Dolphin checkpoint

**TESTED on Kubuntu Wayland with Chrome 154 and Dolphin 23.08.5.** The workflow verified a new Chrome download, recorded the result, and sent its exact file URI to Dolphin's ShowItems D-Bus API. The isolated test used Chrome's native download delegate, compared the actual CSV bytes and reopened Shadow to confirm the verified run and handoff history. All ten browser test results passed, along with Go tests and vet. The automated check confirms the request to Dolphin. Visual selection and the standard session portal route remain unverified.

## Later milestones
- **P1 reliability and portability.** NOT_STARTED. Add correction versions, independent read-back, checkpoints and compensation. Validate Kubuntu X11, then Windows and macOS after the Kubuntu support baseline.
- **P2 models, discovery, mobile and devices.** NOT_STARTED. No OS adapter, OpenAdapt provider, model provider, scheduling, device pairing, MCP or companion app is included.

## Desktop 0.4.0 guided first run

**TESTED on Kubuntu Wayland.** The extracted package created a private sample, required consent, saved without copying, verified the first copy, refused an existing destination, then verified a renamed copy. The test checked persisted activity and omission of filenames. Same-folder and cross-folder regression cases used fixture selections after dismissing actual native choosers. GTK still reported a parent-window export warning.

## 0.5.0 native playback

**TESTED on Kubuntu Wayland.** The extracted package observed and verified VLC play and pause on a private session bus. WebKit acceptance covered unchanged state, review, explicit approval, replay, repeated run, revocation and history. Backend checks exercised unavailable players, stale approval and the inverse play action. Same-folder, cross-folder and sample regressions passed. Chrome reported 10 passing results including the isolated Dolphin handoff.

The native scope is the primary system VLC player. The test changed playback through MPRIS using silent audio. It did not click the VLC window. Arbitrary native click capture, app-to-app workflow composition and other OS adapters remain open.

## Desktop 0.6.0 verified copy handoff

**TESTED on Kubuntu Wayland.** The packaged app submitted a verified practice copy to an isolated Dolphin instance, displayed its acknowledgement and cleared the per-run choice. File collisions, subsequent runs, VLC playback, same-folder and cross-folder copies passed. Chrome reported 10 passing results. The native chooser tests still supply fixture paths after dismissal. Dolphin's visible selection remains unverified.

## Desktop 0.7.0 home

Playwright exercised the in-memory preview and navigation at desktop and phone widths. The native package passed the isolated Dolphin handoff, VLC, same-folder and cross-folder tests on Wayland. An initial WebKit test returned unsupported result type during startup. An isolated retry and a subsequent complete suite passed. The preview creates no desktop activity entries.

## Website

Tested the shared in-memory preview, workflow navigation, disclosure controls, release link and viewport width in Playwright at 1280 × 850 and 390 × 844. The smaller viewport uses reduced motion. Browser visitors cannot invoke the installed desktop backend.

## Desktop 0.8 recording preview

The packaged WebKit app on Kubuntu Wayland recorded and replayed changes from two separate GTK test processes using AT-SPI. Ordered capture, summary, unchanged targets, closed-window refusal, discard and empty recording passed. This is a session-only demonstration of accessible checkbox and toggle state changes. Support for arbitrary buttons, inferred high-level intent, web content and replay after restart is unverified or unimplemented.

## Website recorder demo

The public sample captures only changes to the two switches inside its panel. It resets those sample switches before replay to make the sequence visible. Playwright tested record, summary, replay and reset at 1280 and 390 pixels. The installed desktop instead preserves initial state and skips already-matching controls.

## Desktop native field and button preview

A synthetic GTK test exposed a named single-line field, a password control and a button focus notification. On Wayland, the recorder grouped edits, omitted demonstrated text, accepted a fresh binding, verified its read-back and invoked the confirmed button. A separate fixture output confirmed the new text. Button focus is a candidate only. This does not establish global mouse capture.

## Chromium 0.4 HTTPS scope

Chrome on Kubuntu Wayland passed all 11 reported results with an intercepted synthetic HTTPS page. The test moved the toolbar, recorded a named textarea and a default button, replayed with fresh input, verified a named output and rejected a query URL. The password control remained empty on replay. Local downloads and Dolphin handoff still passed. Third-party sites were not exercised.

## Local desktop AI

The Qwen 2.5 1.5B model ran locally via Ollama on synthetic drawing controls. The packaged GTK/WebKit test displayed an inferred goal for a demonstration across two GTK processes and replayed the reviewed steps. Unit tests covered metadata filtering, offline fallback and malformed output. The tests establish integration, not a general measure of reasoning accuracy.

## 0.9 preview distribution

The merged package passed native recording with local inference, file-copy and VLC checks and all 11 Chromium results. Redownloaded assets matched SHA256SUMS. The public sandbox demonstrates ordered title edits, Preview clicks and switches with a fresh replay title. It uses local scripted controls and has no access to desktop apps or AI.

## Unified desktop and web session

Tested on Kubuntu Wayland using two GTK fixture processes and a real WebKit loopback document. Run `/usr/bin/python3 tests/unified_wayland.py dist/desktop/shadow.py --live` after building desktop with local Ollama configured. Omit --live for deterministic adapter checks. No existing-tab attachment, multi-page replay, arbitrary input capture or automatic transfer of values between apps.

## Shared run inputs

The desktop review can reuse an earlier replacement value across native and web fields by explicit selection. Desktop layout fixtures test independent defaults, reusing step one, editing the source and unlinking at desktop and mobile sizes. Resolution happens at approval and uses the existing transient input map.

## 0.10 practice page

The static Drawing desk provides a trusted HTTPS example for combined desktop recordings. Playwright checks the title, grid and preview on narrow and wide layouts. Its controls update the page in memory.

## 0.11 Chrome pairing

On Kubuntu Wayland, build the desktop, extension and lab, then run `SHADOW_TEST_PAIR=1 SHADOW_HEADED=0 SHADOW_BROWSER=/usr/bin/google-chrome npm run test:browser`. The test uses a temporary browser profile, a real action popup, a loopback lab and a GTK fixture. It rejects an invalid code, replays a mixed four-step session, verifies the draft outcome and refuses a reloaded document before native dispatch. One tab per demonstration. No navigation recovery.

## Packaged 0.11 preview

Verified the extracted desktop app and unpacked 0.5 extension together with the public HTTPS Drawing desk, a GTK test process and local Ollama. Confirmed the preview text changed on replay, the native toggle returned to its demonstrated state, and replay refused the reloaded page before dispatch. The site links both release artifacts.

## 0.12 multi-tab demonstrations

The Chrome pairing suite covers a single reload and separate tabs with identical URLs, controls and local indices. It checks distinct replacement titles, a native GTK action before and after Chrome, and invalidation before a subsequent native change. Run the 0.11 pairing command above with the current desktop and extension builds.

Verified four simultaneous copies of the local lab, distinct values for each, numbered review badges and refusal to attach a fifth. Renaming a button in tab four prevented replay before the first native effect.

The 0.12 packaged desktop and extension passed a six-step GTK → two public HTTPS Drawing desk tabs → GTK run with local goal inference. Both preview results matched distinct replacement titles. The public release assets matched the build checksums.

## 0.13 parameterized replay

One reviewed session can run on a bounded table of inputs across the existing adapters. The queue test in tests/batch_test.py simulates 100 rows and a failed preflight on row 37. The native UI test drives two real GTK rows. The mixed Wayland test covers three rows, malformed inputs and cancellation. These tests establish action dispatch and selected readbacks, not successful business transactions or durable background processing.

## Redrawn fields

The WebKit test replaces the text input during an input event, rejects duplicate IDs and rejects a field changed to password. The Chrome test replaces the first tab's field after each preview and checks independent values across two tabs and two rows.

## Packaged batch exercise

With the packaged 0.13 UI and Chrome 0.7, one six-step demonstration ran on three rows across GTK and two live HTTPS Drawing desk tabs. Verified both final titles, three completed rows, six dispatched button actions and refusal after tab closure. The practice page includes example inputs and a per-page counter.

## Saved desktop demonstrations

Tested explicit native save, discard, open for review, fresh inputs and batch replay via the WebKit shell. The mixed GTK and temporary web test opens a saved plan in a fresh recorder, rejects a changed URL and duplicate native controls, and removes the task. Run tests/tasks_test.py with system Python for validation and file permissions.

## 0.14 Chrome reconnection

The paired Chrome suite saves a mixed task, clears the recorder, restores into a new recorder, pairs each tab again and replays two rows. A different path is rejected before the second tab joins. No automatic reconnection or cross-document navigation during a run.

## Packaged restart check

The packaged 0.14 desktop UI recorded six steps across a native GTK fixture and two public Drawing desk tabs, saved the task, restarted the desktop process and the native fixture, and reloaded both pages. After explicit reconnection, three fresh rows replayed. Both page counters showed three previews and both final titles matched. Closing a paired page prevented another replay.

## 0.15 automatic navigation

Tested on Kubuntu Wayland with Chrome 154. A mixed task reopened a GTK fixture and two fresh Chrome tabs, replayed two rows, stopped after tab loss and cleared remembered addresses. The headed navigation case used Chrome's command-line handoff to a running disposable profile. The full headless Chrome suite passed 14 checks with Dolphin skipped. GTK/WebKit, watch, batch, task library, Go tests and vet passed. A duplicate test fixture demonstrated refusal on ambiguous controls. The fixture now cleans up on pipe closure.

The test substitutes a launcher for the synthetic app and pre-grants loopback site access. The installed Kate desktop entry resolved locally. Cold Chrome start, interactive site permission prompts and real third-party app startup remain unverified. User-specific desktop files, ambiguous launchers, in-app navigation to hidden controls and sign-in are outside this release.

## 0.15.1 cold start

Tested on Kubuntu with Chrome, KCalc and FeatherPad completely closed in a private Xvfb session. Shadow launched both native apps through the system desktop entries, connected both public HTTPS sites and replayed five steps. Readback verified the calculator digit, second editor tab, drawing title and preview count, and Selenium checkbox. The launch page closed without broad tab URL permission.

The test supplies native button candidates from live controls and uses a persistent test extension and a separate Chrome profile with automated-test startup options. First-run consent and account selection remain manual. On the normal Wayland session the two Qt applications failed to connect to AT-SPI during separate probes. The Xvfb result only covers an accessible session. Mouse clicks on these Qt buttons also lacked reliable focus events. Cold replay and native click capture have separate coverage.
