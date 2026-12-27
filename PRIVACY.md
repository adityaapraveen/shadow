# Privacy

Shadow starts recording only when you request it from the popup. A page toolbar exposes pause, resume, outcome selection, stop and discard. The recorder handles named non-submit button clicks and can include eligible text-edit metadata if you opt in. It records no typed field values. It can copy the visible text of a named outcome when you select it. Choose nonsensitive labels and visible outcomes.

Demonstrations stay in the active document and expire after ten minutes. Saved workflows contain the name, origin, pathname, target labels, input prompts and any approved literal outcome. Query strings, fragments and runtime input values stay out of saved workflow and run history. The current version retains up to 100 approved workflows and 50 recent runs in the browser profile. The browser profile controls local disk access. Removing the extension clears its local extension storage through the browser.

The extension has no model service, telemetry, sync or native filesystem adapter. Its download capability reads an approved same-origin HTTP path on the active local page without cookies or redirects. Only the approved pathname enters the workflow. The payload and the Chrome download identifier stay out of Shadow storage. A page can still perform its own operations when you interact with it. Use the extension only on trusted sites. A page can observe the values supplied at replay. HTTPS queries and fragments are refused.

## Desktop workspace

The desktop app asks you to select a source file and approve where the app may read and create files. It reads file contents to copy and verify them locally. The copy is a new file in the approved destination. The SQLite workspace retains approved workflow names and folders plus 50 recent run outcomes and timestamps. Per-run basenames and file contents stay out of SQLite. Workspace data is protected by local filesystem permissions.

Desktop demonstrations listen for checked-state changes across the user accessibility session during explicit recording. App and control names may contain personal information. The timeline, summary and replay progress stay in memory. Discard the recording to release its references. Shadow does not subscribe to keyboard or pointer events in this mode. An accessibility service may report programmatic changes as well as user input.

As of 0.9 the explicit native recording session also listens for button focus and text-change notifications. Accessibility services may include text in notifications. Shadow ignores the payload and records the accessible control label and an edit marker. It reads back the replacement field for verification, then releases run bindings when replay finishes. Labels themselves can be sensitive. Avoid private apps and review all candidates.

The desktop AI option starts off. Enabling it sends app names, control labels and action kinds to the local Ollama endpoint at 127.0.0.1:11434 after recording. Shadow does not include field values, screenshots or keystrokes. Labels can still contain private information. Use this only with a trusted local service. There is no cloud fallback. Discarding a demonstration ignores any late result but cannot recall information already sent to Ollama.

## Paired Chrome sessions

Pairing or reopening a Chrome task starts a local IPv4 listener on a temporary port. Pair through the Shadow extension only. Each additional tab requires you to choose **Add this tab to recording** on that page. No other Chrome tabs are included. A local clipboard manager may retain the copied one-time code. The desktop closes its listener after pairing or recording stop. The connection remains available for approved replay until discard, disconnect or document loss. The extension sends site origin, named control metadata and toggle state. The desktop supplies approved replacement text to the paired page during replay. Paired steps and run bindings are not saved to browser history by Shadow. Sites can save submitted values themselves. Optional local inference includes the site origin and labels.

### Saved demonstrations

Save task retains the chosen name, native executable paths and app names, control roles and labels, toggle states, action order, web origins and address fingerprints under the private workspace. Fingerprints can reveal guessed URLs. Avoid sensitive labels and addresses. Demonstration text, runtime inputs, pairing codes, AI summaries and replay approvals are excluded. Forget removes the selected file, without erasing separate backups.

Chrome pairing in 0.14 also exchanges a page-address fingerprint for exact matching. Reopening a saved Chrome task shares its expected origins and fingerprints with the newly paired extension. Reconnection does not record additional events.

### Automatic opening

**Remember this exact address** stores the full URL in the Chrome profile at pairing time, even if you later discard the demonstration. Use only trusted, nonsensitive addresses. Site permission covers the host across ports. A content script also runs on 127.0.0.1 under /shadow-launch/ to signal the extension. The local profile and each private automatic task file hold a shared profile key. Protect these files like credentials. Chrome may retain opened addresses and the temporary launch page in history.

**Forget** in Desktop removes one recipe. **Forget all automatic addresses** in the disconnected extension popup removes remembered URLs and the profile key, disabling automatic opening for existing tasks. Remove site permissions separately in Chrome's extension settings. Manually pair and save a new copy to enable opening again.
