# Shadow system design

Shadow turns an approved demonstration into a versioned workflow and verifies the result of replay. The first supported environment is Kubuntu Wayland. The Chrome extension handles single-page browser tasks and can hand a verified download to the system file manager. The desktop workspace handles guided file copies. These are separate adapters and stores behind the same Go execution state machine.

## System context

```text
               User
                 |
       +---------+----------+
       |                    |
 Chrome extension      Desktop workspace
 record, review, run   teach, review, run, activity
       |                    |
       | Go via WASM        | GTK/WebKit host → private stdio → Go
       +---------+----------+
                 |
          Shared workflow core
    compile → approve → bind → interpret → verify
       |           |                         |
  browser DOM   local file adapter        planned adapters
       |           |                  portals · API · native UI
 browser store   SQLite
```

The browser and desktop surfaces currently start local runs. Planned scheduler, companion, and developer surfaces will submit the same bounded requests to an authenticated runtime. Their transports should confer access to a named capability and workflow revision.

## Ownership and boundaries

- **Clients** own interaction, consent, input collection and status presentation. They display approved scope and expected outcomes before approval. They never map a page label or an assistant response to executable code.
- **Observation and normalization** own recording sessions and capture policy. Current observation is a volatile, active-document browser log and a guided file example. Future native observation will activate permission-scoped OS APIs, redact before persistence, and make dropped events visible so an incomplete trace cannot silently compile.
- **Compiler** owns the transition from examples to plans. Current compilation infers explicit prompts from eligible browser edits and builds a two-filename operation from a copy example. Future compilation can compare demonstrations and propose branches or semantic locator changes. Proposed generalizations require scope analysis, repeatable tests and user review.
- **Policy and planning** own versioned contracts, input validation, per-action requirements and approval binding. A digest commits to canonical workflow content and local scope. Negotiation checks the actual adapter capabilities before dispatch. Higher-risk integrations will need authorization policies with revocation and operation-specific confirmation.
- **Interpreter** owns execution order and state transitions. Adapter hosts handle cancellation, deadlines and I/O. The interpreter runs a precondition, advances through typed operations, then runs a separate verification operation. Browser and desktop tests exercise the same transitions.
- **Adapters** resolve resources, apply platform constraints, dispatch the effect, and obtain the evidence required by the contract. They must recheck the execution boundary at I/O time. Browser limits bind origin, path and exact document. The file adapter binds separate open directory roles for source and destination, accepts plain basenames, publishes without overwriting, and independently reads the destination.
- **Persistence** owns approved revisions, run status and evidence metadata. Chrome uses extension-local storage. The desktop uses a private SQLite database with migrations, WAL, foreign keys and bounded recent history. The workflows table stores the approved name, source and destination directory identities, digest and creation time. The runs table links each attempt to a workflow and stores status, reason and timestamps. Each backend request opens this store under one local lock. A persistent service becomes worthwhile when multiple clients need concurrent queries or background operations. Run-time filename inputs and browser text are transient. Direct interoperability and a shared workflow library are future work.

## Request lifecycle

1. **Teach.** Start a scoped recording or choose a sample. Normalize observed facts and represent parameter candidates separately. Avoid storing example values when a prompt is enough.
2. **Compile and approve.** Resolve a named workflow, inputs, effects and expected outcomes. Validate the schema and bind approval to its revision and scope. Teaching and approval are read-only with respect to the target application and files.
3. **Prepare.** Load the approved revision, bind inputs, check adapter capabilities, verify the active resource and take a run lock. Reject a change to either folder identity, a missing capability or unexpected input before an effect.
4. **Run.** Persist the operation state before dispatch. Report scoped progress. Treat observable refusals and ambiguous outcomes as failures or as interruptions that require inspection. Cancel future operations and stop in-progress effects at their adapter-defined safe point.
5. **Verify and conclude.** Observe the outcome separately. The browser checks that a previously unmatched DOM outcome becomes true. The file run compares the published file against the digest of source bytes read during copy. Keep the final status and safe diagnostic metadata in history. An approved Chrome-to-file-manager handoff runs after transfer verification. It uses the exact transfer ID and records that a reveal was requested, since the browser cannot inspect the resulting native selection.

## Adapter contracts and portability

The [action protocol](ACTION_PROTOCOL.md) is the contract between workflow semantics and host I/O. An adapter needs a versioned identity, supported actions, resource binding rules, predictable result codes, and conformance evidence. A platform label alone says little about whether an operation is available. For example, browser replay and Wayland screen capture have different permissions and failure conditions.

A portable version should refer to semantic resources such as a selected documents folder or browser application. Device-local bindings map each reference to a real URI, directory identity or app. Current local approval digests intentionally bind concrete resources, so moving one to another machine requires rebinding and approval. Compatibility checks should report missing capabilities and ask the user to map resources before a portable plan can run. The targets and tested support order are in [PLATFORM_SUPPORT.md](PLATFORM_SUPPORT.md).

## Reliability, ordering and recovery

- A local run has a single owner. The extension uses a scoped lock and desktop execution uses a filesystem lock around the SQLite journal. Interrupted rows are marked when another owner safely opens the journal.
- There is no atomic transaction spanning a browser click or file publication and the journal. A crash after dispatch may leave a real effect with no terminal record. Recovery needs an independent read-back or a human decision before retrying.
- Reads may retry with a bounded deadline when results can arrive later. Effects require a proof of idempotency or an explicit reconciliation policy before automatic retry. The current browser UI never retries effects. File collision is always a refusal.
- Future checkpoints need stable operation IDs and a classified effect state. Reversible actions need explicit compensation and proof that their targets have not changed in the meantime. An uncertain effect should pause instead of running a blind undo.
- Keep an event timeline with run, workflow revision, step and adapter identifiers as evidence needs increase. Start with a local journal. Structured diagnostic exports should omit sensitive payloads. Add benchmarks for startup, step latency, refusal and verification cost under reproducible workloads.

## Trust, privacy and resource safety

The trusted base is the packaged UI, local execution host, Go runtime and local profile. Web pages, labels, model output, imported plans and remote devices are untrusted at their boundaries. Current browser access is temporary and active-tab scoped. The desktop renders only bundled code on an internal scheme and uses bounded subprocess messages. File reads and writes use their respective approved directory descriptors. Publication never replaces an existing entry.

Future approval and secret storage should use OS facilities and avoid general shell access. Untrusted providers need sandboxing and least-privilege transport. Encrypt sensitive artifacts and use explicit retention controls where long-lived capture is needed. Ability to read a local resource does not grant authority to share it. See the [threat model](THREAT_MODEL.md) and [privacy policy](PRIVACY.md).

## Planned subsystems

- **Scheduling and triggers.** A local host owns schedules and approved events. Trigger admission should deduplicate within a bounded window, surface pending approvals and run the normal interpreter. A background trigger should carry the same approved revision and input policy as a manual request.
- **Local intelligence.** A provider interface proposes drafts, parameter generalizations, corrections or alternate plans. Treat structured provider results as untrusted data and validate them before review. Keep ordinary successful execution deterministic. Discovery should use opt-in, bounded summaries with retention controls. Approved corrections create new versions and preserve old test results.
- **Device execution.** Begin with explicit public-key pairing and capability advertisements. Assign a run to one eligible device with a short-lived lease. Keep plain workflow and artifact access local where possible, authenticate commands and bind them to device, run and revision. Transfer approved artifacts separately from control messages, with integrity checks and expiry. A disconnect after a possible effect requires reconciliation before reassignment.
- **Ecosystem.** A future CLI, local API, MCP surface and SDK can invoke individually authorized workflows. A registry, remote relay and backup remain optional. Imports require version compatibility, schema validation, capability and permission checks, and local approval. Gate releases on native and browser conformance for each claimed platform.

## Decision records and trade-offs

1. **Go core.** A small dependency-free interpreter serves both a native host and WASM. Hosts own platform APIs and storage. The file adapter's Linux system calls stay in the desktop package.
2. **Browser MV3.** The extension captures and acts from an explicitly invoked tab. Bundled semantic matching handles a deliberately small vocabulary. Playwright is the acceptance-test driver.
3. **Local storage first.** The browser and desktop retain their own session histories. SQLite provides transactional local history. A shared runtime service would increase complexity and needs a concrete interoperability requirement.
4. **Start with bounded effects.** Browser replay binds the active document to a trusted HTTPS or loopback HTTP origin and exact path. Downloads require loopback HTTP. Native copy avoids overwrite and verifies bytes. Extend capability contracts ahead of page navigation, irreversible writes or high-risk actions.
5. **OpenAdapt is an optional provider.** Pin and audit it before adoption. Prefer import or bounded stdio operations. Whole-program execution outside Shadow would erase step-level authorization and evidence. See [UPSTREAM.md](UPSTREAM.md).
6. **Kubuntu desktop shell.** The available GTK and WebKitGTK runtime made a real Wayland app possible with no privileged installation. A short-lived Go backend owns SQLite and filesystem policy. The UI and the backend protocol can be reused in a later Tauri shell. Rust and the WebKitGTK development package are needed for that build path. [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/)

The [implementation status](IMPLEMENTATION_STATUS.md) tracks evidence and the [roadmap](ROADMAP.md) orders the remaining milestones.

## Desktop first run

The empty workspace offers a practice report. The explicit sample request crosses the same WebKit and GTK bridge as file selection. The Go host creates a private practice directory under the locked workspace and writes fixed text to an exclusive file. The UI cannot supply the practice path or content. Only the practice directory is presented for approval. The sample and its copies remain local even if the user abandons setup.

Both starting points feed the same preview, approval, save and run operations. Save returns the committed workflow ID. The editor carries the reviewed filenames in memory into the first run form, so no chooser is required again. Running is a separate user action with fresh scope checks, journaling and verification. Reopening a saved workflow requires fresh inputs.

## Native playback on Kubuntu

The desktop host compares two user-requested MPRIS PlaybackStatus readings. The transition is a proposed goal. Other media controllers can also change playback, so the user must review it. Neither pointer events nor track metadata are collected. The Go backend resolves the primary VLC service to its unique D-Bus owner and checks the PID's executable. Save requires a fresh match on both owner and state. Approved states are stored separately from file scopes. Only the fixed Play and Pause actions are supported.

A run holds the workspace lock, records intent in SQLite, and resolves the current primary player. When the goal already holds, the run verifies without dispatch. Otherwise the adapter sends one explicit command to that unique owner and checks its state. An unavailable player, uncertain result or interrupted journal never triggers a retry. Revocation leaves prior history intact. The last 50 results combine playback and file runs. The adapter currently lives in the Linux backend. General action composition and portable media plans remain future work.

## Desktop copy and file manager handoff

The run form sends a one-time reveal flag alongside the copy inputs. The saved approval still scopes the copy to two specific directory identities. After the destination passes read-back, SQLite records a verified copy with an unconfirmed handoff before dispatch. The Linux host reopens the folder without following symlinks and compares the destination inode with the publication receipt. A cancelled run or changed path skips dispatch. GIO sends a single encoded file URI to FileManager1.ShowItems over the session bus. The manager may resolve the path asynchronously, so a successful reply confirms acceptance only. A crash, timeout or missing acknowledgement cannot repeat the copy or the handoff.

## One-button desktop demonstrations

The trusted WebKit view requests start and stop. The GTK process registers a temporary AT-SPI checked-state listener. It retains live control references, process and window identity, app and control names, action index, role and target state in memory. The WebKit renderer receives display data only. Replay accepts no target supplied by the renderer. The two-line summary is generated locally from observed labels and states.

Preflight examines all targets before dispatch. The host rechecks control identity before each operation, journals pending actions in memory and polls the requested checked state. A mismatch or missing acknowledgement halts execution without a retry. Stopping cannot reverse completed changes. This session-only path does not create durable SQLite workflows or activity records. Rebinding targets after restart and interpreting arbitrary interactions remain open.

## Local task interpretation

The GTK host snapshots the recorder's ordered public steps after stop. With opt-in, desktop/intent.py projects them onto a fixed list of app, action kind and control label. A worker calls the local Ollama chat API with a single-field JSON schema, bounded output and no tools. The response can only replace the first summary line as plain text. The UI ignores late replies after discard, replay or a new recording. The executor receives the original controls and separately reviewed user bindings. It never consumes generated goals.

The design separates the [control-based approach in Power Automate](https://learn.microsoft.com/en-us/power-automate/desktop-flows/recording-flow) and [Playwright locators](https://playwright.dev/docs/codegen) from the continuous screen stream described in [OpenAI's Skydive overview](https://openai.com/index/meet-skydive/). Shadow's input consists of accessibility observations, without desktop video. The tradeoff is limited visibility into canvas interfaces, custom widgets and actions that leave no accessible event.

## Desktop mixed-session replay

The desktop host starts AT-SPI and optionally opens one ephemeral WebKit view with a separate content manager. Only an isolated script world receives the observation channel. The remote page has no desktop command bridge. The script keeps DOM references by index. Python retains native accessibility references and ordered web indices in one volatile timeline. Consecutive edits coalesce until another control intervenes. A public projection supplies app or host, label, action and toggle state for review and optional local goal inference. No model output reaches dispatch.

Approval binds replacement values by timeline position. Before effects, the host validates all web targets, then selected native controls. Each operation checks identity again. The recorder journals pending dispatch in memory and waits for the adapter before advancing. Web edits and checkboxes use immediate readback. Buttons report dispatch only. A five-second web timeout, failed check or cancellation ends the run without retry. A late callback cannot resume another run. Already dispatched actions may still complete. Standalone Chrome workflows retain their own approval and storage.

## Existing Chrome document

A recording can substitute ChromeTab for WebSession. Both receive a fixed vocabulary of stopCapture, preflight and applyStep commands. The Chrome worker uses a port pinned to the selected main-frame document ID. Both builds package desktop/page.js in an isolated world. It checks the URL, original DOM reference, type and label. The tab receives structured operations only. No remote script evaluation is exposed.

The Soup 3 listener binds IPv4 loopback on an ephemeral port and checks the extension origin format. Unpacked extension IDs vary, so possession of the transient pairing code is the trust boundary. The code contains the port and two independent random tokens. Chrome sends one token and verifies the returned second token before attaching. The listener closes on pairing. A worker heartbeat keeps the session available when the popup closes. Document loss closes the channel. Each result must match the current request serial. Timed-out commands are never retried automatically.

## Multiple Chrome documents

Protocol 2 requires Desktop 0.12 and extension 0.6 together. A single pairing session owns up to four document ports. Each tab is added through an explicit activeTab grant while recording. Its stable number reflects attachment order, independent of title, origin or position in the tab strip. The desktop indexes each Chrome action by the pair of tab number and document-local control index. This prevents collisions between matching copies of a page.

The worker distributes preflight to all participating documents and waits for every response under one request serial. It dispatches an approved effect only to its owning port. A disconnect closes all ports and prevents subsequent replay. An already dispatched action can still take effect. The global 32-step and two-minute capture limits remain unchanged.

## Scaling a demonstration

The unit of reuse is an ordered task with input slots. A field gets its slot from its position in the timeline, so equally named controls in two apps remain distinct. The desktop review converts tab-separated rows into bindings and resolves user-selected references within each row. The model sees only the demonstration metadata. It has no access to batch values or dispatch authority.

One approval covers the reviewed sequence and the supplied rows. The recorder checks every binding before starting, then runs a single row at a time. Each row gets fresh web and native preflight, a new in-memory action journal and a completion count. A failed check stops the queue. Cancellation clears queued values. A press is acknowledged as sent and still needs human outcome verification. No automatic retries or restart recovery are implied.

This follows the [Power Automate For each pattern](https://learn.microsoft.com/en-us/power-automate/desktop-flows/actions-reference/loops). One desktop is a shared resource. Parallel workers would require isolated desktops or profiles, explicit authorization for each environment, durable non-sensitive item IDs and application-level verification before resuming an interrupted item. Those parts remain future work.

### Re-resolving a redrawn field

[Playwright locators](https://playwright.dev/docs/locators) resolve elements again when a page rerenders. Shadow applies this pattern only to text inputs with a unique ID at capture. Within the same document and URL, the replacement must have that unique ID, the original parent and form objects, the same input type, name and label, and pass the field eligibility checks. A connected original cannot silently switch to another node. Readback uses the current field even if the input handler replaced it. Shadow never retries a write to repair a failed readback. Buttons and toggles keep their original references.

## Durable demonstration metadata

The desktop host projects live steps onto a closed, versioned JSON schema. Each explicit save publishes a new private file under the workspace demonstrations directory using a synced temporary file and an atomic hard link. No executable script or live reference is serialized. These files are separate from the Go backend's file and media workflow database.

Opening a task matches the application executable path, accessibility app name, role and label against the open accessibility tree. The lookup has a bounded node budget and rejects duplicates. A temporary WebKit page requires the original user-provided address to match its saved fingerprint. Web preflight resolves a unique eligible control for each action kind and label in that page. No effect is dispatched until fresh review and approval. These checks cannot establish business context or account identity.

## Reconnecting saved Chrome tasks

Protocol 3 exchanges an origin and a SHA-256 fingerprint of each canonical page URL. Address fingerprints are equality checks, not secrets. A saved Chrome recipe retains only participating tabs in pairing order. On reopen an explicitly paired extension verifies each URL before attaching the document port. The desktop independently checks the slot, origin and fingerprint. The worker suppresses capture and the desktop waits for every required tab before accepting replay. The existing group preflight resolves the saved controls by action kind and label within each approved document. No native action runs if a web target fails preflight.

## Opening a whole saved task (Desktop 0.15)

1. The library projects app names, origins and automatic availability into the task list. **Open and review** authorizes startup and navigation. The host loads a private recipe, looks for exact live controls and resolves each missing executable to a single visible non-terminal entry in /usr/share/applications. It launches each missing app once with no task arguments. A bounded GLib poll waits up to 15 seconds for AT-SPI. Already running apps with missing controls need user attention.
2. On manual pairing, opting in stores the exact canonical URL in extension-local storage keyed by digest. The authenticated worker shares a profile key with Desktop. Version 3 requires that key for every participating slot. Incomplete grants produce a manual version 2 task. Version 1 temporary web windows still require their original URL.
3. Desktop starts Google Chrome with a temporary loopback page containing a random nonce. The extension's launch script passes no DOM data. Using the sender URL, the worker and desktop derive separate client and server proofs with HMAC-SHA256 over role, port and nonce. The private key stays out of the launch command. The listener accepts one authenticated peer and expires after 40 seconds.
4. The worker checks **all** saved address hashes, origins and permissions before creating tabs. Each new top-level document must finish loading at its exact address and pass document ID checks. Slot order is preserved even for duplicate URLs. The worker allows 30 seconds for the group. A failed launch may leave windows open. Shadow never retries a launch or a task action automatically.
5. Fresh inputs, approval and the existing group preflight gate replay. Website loads can have effects of their own. Opening a task does not restore accounts, files, transient app state or hidden dialogs.

### Cold launch lifecycle

A saved task can encounter a native application that has registered with AT-SPI before its window has finished opening. Desktop waits for these controls with the same bounded poll it uses for new processes. Only accessibility lookup can repeat. Duplicate matches stop immediately, and the timer never repeats a launch or a replay action.

The browser startup state distinguishes launching the process, receiving the loopback request, authenticating the extension and attaching each document. A successful Chrome process exit can mean that another browser process took over. A failed exit before the page arrives ends the invitation early. The process callback holds a weak reference to the session so a long-lived browser cannot retain an old task.

After attachment, the worker asks the original launch document to acknowledge its URL and single-entry history before removing its tab. A closed or replaced document cannot acknowledge that request. No general tab URL permission is needed. The normal approval and preflight still run before any recorded action.
