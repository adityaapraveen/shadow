# Try Shadow on Kubuntu

You need Go 1.23 or newer and Chrome with unpacked extension support. Built and tested with Go 1.23.2 and Chrome 154. Run these from the Shadow checkout.

```sh
sh build.sh
go run ./cmd/lab
```

If Go is installed under /usr/local/go on Kubuntu, run the build with GO=/usr/local/go/bin/go and use /usr/local/go/bin/go to start the lab.

1. In Chrome, open chrome://extensions. Enable **Developer mode**, choose **Load unpacked**, then select the checkout's **dist/chromium** folder. Optionally pin Shadow from the Extensions menu.
2. Open [Shadow Lab](http://127.0.0.1:8765/). Open Shadow from the Extensions menu or with **Ctrl+Shift+Y** if Chrome assigned the shortcut.
3. Select **Start recording**. On the page, click **Show pending items**.
4. In the on-page toolbar, select **Pick outcome**, click **Showing pending items**, then select **Stop recording**.
5. Reopen Shadow. Inspect the recorded action, name it, and select **Compile workflow**. Approve the listed interactions and select **Approve and save**.
6. Refresh the lab before replaying. Reopen Shadow, choose the saved workflow and select **Run workflow**. Keep the popup open. **Verified** in Run history means the approved text appeared after replay. **Emergency stop** is available while a run is in progress.

For a parameterized workflow, select **Include text field edit metadata** before recording. Type a sample draft title, choose **Preview draft**, and pick the preview outcome. During review choose **Run input · Draft title** for verification. Enter a different title when you replay.

For delayed verification, teach **Choose weekly report**, then **Generate preview**, and pick the report outcome after **Weekly preview ready** appears.

If Chrome does not open Shadow from the shortcut, use the Extensions menu or inspect the assignment at chrome://extensions/shortcuts. If a run reports that its outcome already matches, refresh or reset the page before replaying. Recordings are held by the active document, so stop and save before reloading.


## Teach a download

Start recording on Shadow Lab, choose **Pick outcome**, then choose **Download weekly report** and stop recording. Review the specific approved download path before saving. Replay places a new file in Chrome's download folder and checks that Chrome completed this particular transfer. The packaged extension declares Chrome's Downloads permission for this feature.

Only same-origin local HTTP links with an explicit download attribute and a supported text, CSV or JSON path are supported. The link stays subject to Chrome's download protections. Shadow refuses redirects, authenticated fetches and payloads larger than 1 MiB. Chrome can choose a unique filename if the destination already exists.


For a Chrome-to-desktop workflow, select **Show the completed download in the file manager** before compiling. After verifying the transfer, Chrome sends the exact downloaded item to your system file manager. On Kubuntu this is typically Dolphin. Review the transfer status and handoff request separately in run history.

## Record a trusted HTTPS app

Use the toolbar on a trusted HTTPS page with no query string or fragment. Shadow uses temporary active-tab access. It can record named buttons and non-form ARIA buttons. Enable text edit metadata to capture labels for text inputs, search boxes and textareas. Use **Move toolbar** when a control is obscured. Choose a named status or output as the expected result.

Replay requires the same origin and path. Supply fresh field values. Avoid sensitive fields and irreversible actions. Pages can act on a click even when a button is not a submit button. Downloads remain limited to the local lab and other supported loopback pages. Navigation, embedded frames, arbitrary canvas clicks and cross-tab replay are outside the browser adapter.
