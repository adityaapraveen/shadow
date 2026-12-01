# Action protocol v1

- ui.click accepts a button role and semantic name. The adapter requires a unique visible enabled native button with explicit type button. It dispatches at most once.
- ui.fill accepts a textbox role and semantic name plus a transient string. The adapter requires a unique visible enabled writable plain text field with autocomplete off. It dispatches input and change once.
- ui.assert accepts a status role, semantic name and expected visible text. Read-only comparisons may poll within the bounded verification deadline.

The host supplies current scope and capability information. The adapter returns categorical codes. The interpreter treats a click acknowledgment as execution evidence, and observes the outcome separately.

## Desktop capabilities

- **filesystem.copy** takes two basenames and approved source and destination directory bindings. It reads from the source and stages a private regular file on the destination filesystem, then publishes with an atomic no-replace link. It returns the evidence needed for read-back. An existing entry, including a symlink, is a refusal.
- **filesystem.verify_copy** checks source and destination availability before a write and independently opens the published file after a write. Post-execution verification checks file identity, length and SHA-256. A possible effect with failed verification remains a failure for inspection.


## Browser downloads

- **browser.download** resolves a unique visible link and matches its resource pathname to the approved workflow. The adapter reads a bounded same-origin response without cookies or redirects and starts a new Chrome download.
- **browser.verify_download** checks Chrome's completion and existence reports for the identifier created by the current run. The identifier and payload are transient. Chrome completion establishes the browser transfer outcome. The acceptance test separately checks the fixture bytes on disk.

- **filesystem.reveal_download** is an optional approved post-verification action. It takes the just-verified transfer identifier from run memory and asks Chrome to reveal its file through the system file manager. The handoff is recorded separately from transfer verification. Chrome's API does not return the final file-manager selection state.
