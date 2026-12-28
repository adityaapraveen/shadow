# Shadow on Kubuntu

Use the [Kubuntu amd64 package](dist/shadow_0.15.1_amd64.deb) if the project has been built. The app runs locally and needs an available Kubuntu desktop session.

## Launch without installing

```sh
sh build-desktop.sh
./dist/desktop/shadow.py
```

Kubuntu builds need Go, a C compiler, pkg-config, libglib2.0-dev and libsqlite3-dev. The runtime uses the system Python, GTK 3 and WebKitGTK 4.1 introspection. Set GO=/usr/local/go/bin/go if Go is installed there and missing from your PATH.

To build and unpack the .deb without changing the system, run these commands on amd64.

```sh
sh package-desktop.sh
dpkg-deb -x dist/shadow_0.15.1_amd64.deb ./dist/package
./dist/package/usr/bin/shadow
```

System installation through Kubuntu's package manager adds the Shadow application launcher. The package is a local unsigned development build.

## Try it with a sample

In an empty workspace, choose **Create sample report**. Shadow creates a small text file in a new private practice folder inside its data directory. Choose **Review workflow**, check the paths, give consent and select **Approve and save**. Select **Run and verify** to create the copy. If you want another copy, change the destination name. Practice files remain on disk so saved workflows can use them again.

## Teach and run a copy

1. Choose **Use my own file** or **Teach a file copy**, name the workflow and pick a local example file.
2. Keep the source folder as the destination or choose a different existing folder. Choose a filename for the copy. Select **Review workflow** and approve the displayed read and write locations.
3. Confirm the example inputs or choose another file in the approved source folder. Choose **Run and verify**.
4. Check **Activity** for the outcome. A verified result means the newly published file had the same SHA-256 as the bytes read from the source.

Each folder is scoped to direct children. A copy in a different folder can keep the original filename. Files are limited to 256 MiB and the adapter rejects symlinks and existing destinations. The filesystem needs support for hard-link publication. The resulting copy is private and preserves content. Permissions, timestamps and other source metadata are outside the copy contract. Stop can prevent publication before the file is linked into place.

The desktop workspace and Chrome extension each have their own workflows and history. The app stores desktop data in `$XDG_DATA_HOME/shadow`, or `~/.local/share/shadow` by default. Pass `--data-dir` for a separate workspace.

Version 0.3.0 upgrades the desktop SQLite schema in place. Existing approvals and run history carry forward. Keep a backup of the pre-upgrade workspace if you need to reopen it with 0.2.0.

## Teach VLC playback

Shadow 0.5 uses the system VLC package (`/usr/bin/vlc`) and the user D-Bus session. Start a track in one VLC window. In Shadow, select **VLC playback** → **Read current state**. Pause the track yourself, then select **Check for change**. Review the transition and choose **Approve and save**.

Resume the track and select **Run and verify**. Shadow pauses the primary VLC player and reads its playback status. Repeat the run to see a verified result without sending another command. Reverse the teaching steps to teach Play. Each approval applies to whatever track the primary player has loaded, including after restart. **Revoke approval** removes that action and keeps its activity history.

This version upgrades the SQLite workspace to schema 3. Use a separate workspace with `--data-dir` for previews if you need to use an older version later.

## Show the result in Dolphin

In the run form, check **Show the verified copy in my file manager for this run**. Shadow verifies the new file before it asks the desktop file manager to select it. This shares the destination URI with the file manager only for that run. The checkbox clears on submission. If the request is unconfirmed, check the folder directly. A verified copy is already on disk.

## Record a demonstration

Install the AT-SPI introspection package `gir1.2-atspi-2.0` for a source build. Open the windows you need and press **Start recording** in Shadow. Toggle visible, named checkboxes or toggle buttons in your apps. Press **Stop recording** to review the two-line summary and the complete list. **Approve and replay** checks the original controls, applies only necessary changes and verifies each one. **Stop replay** prevents later steps. It cannot undo changes already made.

The desktop recorder keeps one session in memory until you discard it or close Shadow. Keep the same windows and controls available. If a control already matches, the action is skipped. To see a change during a test, manually reverse the demonstrated settings after stopping. Recording stops after 120 seconds or 32 captured steps.

Only supported accessibility events are observed. Ordinary buttons, typing, gestures and web document contents are outside this recorder. App-generated changes may appear too. There is no way to count every missing interaction. Review the entire timeline before permitting any change and discard incomplete or sensitive demonstrations.

## Field edits and button review in 0.9

The recorder also detects edits to accessible, named, single-line native fields. It groups consecutive edits without reading the event text. Supply fresh replacement text for each field in review. Replay replaces the entire field, then checks the value. Password roles and recognizable credential labels are excluded. Avoid demonstrating sensitive workflows.

A focused push button is a candidate. Keyboard navigation and app activation can also cause focus. Check **Press on replay** separately for each intended button. Shadow reports dispatch separately because it cannot verify arbitrary app outcomes. A button that never takes focus may be missed.

## Optional local task interpretation

Start Ollama locally and install the model with `ollama pull qwen2.5:1.5b` (about 1 GB). Enable **Infer the task on this device** before starting a recording. On stop, the desktop sends the ordered app names, control labels and action kinds to the local model. You can turn this option off before the next recording. The option starts off when the app launches.

The first line estimates the goal. The second line describes replay or review requirements. Check the exact controls below it. The estimate can be wrong, especially when apps generate their own changes. If Ollama is missing, slow or returns an unusable answer, the observed summary remains available. The browser extension does not use this model.

## One demonstration across native apps and a web page

Enter the exact trusted HTTPS page under **Include a trusted web page**, then select **Start recording**. A temporary WebKit window opens. Alternate between that window and your native apps. Return to Shadow to stop. Check the order, confirm any native buttons, supply fresh values and approve once. Keep all original windows open. Discard closes the web window and clears the recording.

Use a page without credentials, redirects, query strings or fragments. HTTP is limited to 127.0.0.1 for local testing. The window has a separate ephemeral session without your browser logins. Choose a non-sensitive task. The page can receive and transmit your interactions normally. Site host and control labels may be sent to local Ollama if enabled. Never use controls with sensitive labels or values.

The page supports named text/search inputs, checkboxes and explicit button-type buttons in the top document. It skips synthetic events, passwords, submissions and frames. Native buttons remain focus candidates. Timing follows arrival at the host, so review closely spaced actions. The session has a shared 32-action, two-minute limit. Button dispatch cannot prove a business outcome. Check the target before repeating anything.

For repeated text, enter a value in the first field. On a later field, choose **Reuse** and the numbered source. Check both applications before approving. This passes the same run input to each selected control, including the website if chosen. It never copies the contents of a live field. Each run defaults to separate values.

## Pair an existing Chrome tab

Desktop 0.15.1 and extension 0.9.1 support up to four Chrome tabs per recording. Update both together. Load the matching unpacked extension from the release. Open the [Drawing desk](https://adityaapraveen.github.io/shadow/practice.html) in Chrome or use a trusted HTTPS page without a query, fragment or credentials.

1. In Shadow Desktop, select **Pair an existing Chrome tab** and **Start recording**. Click the code to select it, then copy it.
2. On the desired tab, open the Shadow toolbar popup. Paste only into **One-time code** and choose **Pair this tab**. Check that Desktop shows the expected site.
3. To add another tab, open the extension on that page and choose **Add this tab to recording**. The badge numbers match the order you paired the tabs, even if you reorder them. After stop, the badge keeps the number so you can check the destination before replay. No second code is needed.
4. Alternate between native apps and the paired tabs. Edit the drawing title and click Preview. Stop in Desktop, check the actions, provide replacement values and approve once.
5. Keep every paired tab open until finished. Closing or reloading one invalidates the entire Chrome session. Discard releases the session. The extension also offers **Disconnect all tabs**.

Use non-sensitive tasks only. The site can see interactions and values. The pairing code is private and single-use. Clipboard managers may retain a copy. Standalone Chrome recording is separate and requires no pairing.

## Run a demonstration for many rows

1. Demonstrate one complete item, including any steps required to prepare for the next item. Stop recording and review the timeline.
2. Select **Run for multiple rows**. Use **Reuse** where two fields should receive the same column. Choose the native buttons that should run on every row.
3. Paste spreadsheet cells in the displayed column order, without a header. Use one line per item and tabs between cells. Embedded tabs, line breaks, empty cells and fields over 512 characters are unsupported.
4. Check the row and button counts. Confirm repetition and approve once. Use **Stop replay** to cancel.

The limit is 100 rows or 1,000 timeline steps, whichever comes first, subject to the desktop message size limit. Try a small batch first. Each row operates on the same open documents and windows. Editing a single field repeatedly can overwrite it. Shadow cannot tell whether a click submitted a record. Avoid destructive or externally visible tasks. Inspect the last attempted item before deciding whether to submit any remaining rows. The queue lives only in memory.

In Desktop 0.15.1 and Chrome extension 0.9.1, a trusted page can redraw a text field between rows. Shadow requires a unique unchanged ID, matching label, name and type, and the original form and parent. A changed page or replaced button still stops replay. A site can change business context without changing a label, so check your results.

## Save a demonstration for another session

After stopping a native, temporary web window or paired Chrome recording, review the captured labels, enter a task name and choose **Save task**. Discard releases the current session and leaves the saved copy available under **Saved demonstrations**. To remove it, choose **Forget** and confirm.

Choose **Open and review** to reuse open windows and launch missing native apps with an unambiguous system desktop entry. Shadow waits up to 15 seconds for their original controls. Open the right file or view yourself if needed. For a temporary web window enter the exact original trusted URL above first. Check the targets, supply fresh values and confirm native buttons before replay. Avoid saving sensitive labels.

### Reopen a paired Chrome task

1. Use Desktop 0.15.1 and Chrome extension 0.9.1. During initial pairing, check **Remember this exact address** on each participating tab and allow site access. Use nonsensitive addresses only. Chrome stores the exact address locally and the permission covers the host across ports.
2. Save the demonstration. For an older task, reconnect once using the original addresses in order with the same checkbox selected on each tab, then save a new copy.
3. Choose **Open and review**. Shadow asks Google Chrome to open up to four fresh tabs in the profile that receives the launch. Use the profile where you granted access. A temporary local page handles the connection. If it fails, discard and use **Connect manually**. For manual pairing use the new code on the first tab, then **Add this tab to recording** on the rest in order.
4. Check the numbered tabs, account and document before **Approve and replay**. Redirects, missing targets or duplicate controls can prevent replay. Page loads and app startup can have effects before approval. Opened windows may remain after a failure.

**Forget** removes one desktop task. To disable all automatic connections use **Forget all automatic addresses** in the disconnected popup and revoke site access in Chrome settings. See [privacy](PRIVACY.md#automatic-opening) for storage and key details.

### Starting with everything closed

Once Chrome is set up, you can close the teaching tabs, quit Chrome and close the native apps. Start Shadow, choose the saved task and select **Open and review**. Desktop waits for accessible controls, starts Chrome and shows the connection stage. It only replays after you review the destinations, enter fresh inputs and approve the run.

- **Starting Chrome** means the local launch page has yet to load. Complete any first-run or profile selection prompt yourself.
- **Waiting for the Shadow extension** means the browser reached the page. Check the active profile, reload the extension in chrome://extensions and verify site access.
- If an app opens without the expected controls, check the document, dialog and desktop accessibility settings. Shadow stops when it cannot identify a unique target. Launching an app never signs you in or selects a particular file.

A Kubuntu Xvfb test checked a calculator digit, an extra editor tab, a drawing preview and a web checkbox from a full stop. KCalc and FeatherPad did not register reliably during separate Wayland probes. Their button clicks can also omit focus events during recording. Check your captured timeline before saving. See the [test setup](TESTING.md#optional-real-application-cold-start-check).
