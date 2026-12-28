# Shadow

[Try the interactive preview](https://adityaapraveen.github.io/shadow/) · [Download Shadow Desktop 0.15.1](https://github.com/adityaapraveen/shadow/releases/tag/v0.15.1-preview.1)

Teach a task, review what Shadow may do, and run it again with a result you can check.

Shadow is a local automation preview for **Kubuntu 24.04 on KDE Wayland**. Pair up to four Chrome tabs with a desktop demonstration or run the extension independently.

## Record a demonstration

**Starting from closed apps.** Finish Chrome setup once and reload the extension after upgrades. Check **Remember this exact address** when pairing each trusted tab, grant site access and save the demonstration. Next time, choose **Open and review** to launch supported Kubuntu apps and Chrome tabs together. Check the account and targets before replay. [Cold-start limits](DESKTOP.md#starting-with-everything-closed) · [Privacy](PRIVACY.md#automatic-opening)

Choose **Save task** after review to reuse native, paired Chrome and temporary web demonstrations across sessions. [Reopening a task](DESKTOP.md#save-a-demonstration-for-another-session) requires fresh inputs and approval.

For repetitive work, teach one item and choose **Run for multiple rows**. Paste a spreadsheet range and review the destinations before approving the batch. See [batch limits and safeguards](DESKTOP.md#run-a-demonstration-for-many-rows).

Try the [Drawing desk](https://adityaapraveen.github.io/shadow/practice.html) in the desktop URL field. Record a native edit, enter a drawing title and click Preview. Choose **Reuse** on replay to share a fresh value with the web page.

Press **Start recording**, work in your open native apps and optionally in the temporary web window and press **Stop recording**. Shadow shows an ordered timeline and a two-line summary. Supply fresh text for detected fields and check **Press on replay** for intended buttons before choosing **Approve and replay**.

For a local AI estimate of the overall task, install Ollama, run `ollama pull qwen2.5:1.5b` and enable **Infer the task on this device** before recording. The model sees control labels and action types. It cannot modify the replay plan.

The desktop recorder uses AT-SPI. Button focus can come from the keyboard or app activation, so it is only a suggestion. Unfocused buttons and custom-drawn controls can be missed. Keep the original windows open. For one mixed session, enter a trusted HTTPS URL before starting. For an existing tab, choose **Pair an existing Chrome tab** and paste the one-time code into the Shadow extension. On additional tabs, choose **Add this tab to recording**. See [recording limits](DESKTOP.md).

## What works today

| Task | What you teach | What Shadow checks |
| --- | --- | --- |
| Demonstration | Change toggles, edit named single-line fields and review focused buttons. | Shadow checks text and toggle states. Check button results in the target app. |
| Copy a file | Choose an example file and approve the source and destination folders. | A new file was created without overwriting an existing one. Its SHA-256 matches the source bytes read. |
| Show a copy in Dolphin | Opt in on the run form. | The desktop file manager acknowledged the request after the copy passed verification. |
| Play or pause VLC | Change playback between two readings and approve the resulting state. | The primary system VLC player reports the requested state. Repeating the run skips an unnecessary command. |
| Replay a browser task | Record named controls and choose an outcome on a trusted HTTPS or local test page. | The expected page result appears, or Chrome completes the approved download. |

## Try the desktop app

For a packaged build, see the [preview guide](PREVIEW.md). To build from the checkout, install Go 1.23 or newer, a C compiler, pkg-config, SQLite and GIO development headers, Python 3 with PyGObject, GTK 3 and WebKitGTK 4.1 introspection. See [development setup](DEVELOPMENT.md).

```sh
sh build-desktop.sh
./dist/desktop/shadow.py
```

1. In a fresh workspace choose **Create sample report**. Shadow creates a small text file in a private practice folder.
2. Select **Review workflow**, check both paths, then **Approve and save**. Saving leaves the copy for you to start.
3. Optionally select **Show the verified copy in my file manager for this run** and choose **Run and verify**.
4. Open **Activity** to see the result. To make a second copy, change the destination name.

For playback, open a track in the system VLC package and select **VLC playback** in Shadow. See the [desktop guide](DESKTOP.md) for teaching, revoking access and workspace locations.

## Try the Chrome extension

```sh
sh build.sh
go run ./cmd/lab
```

Enable Developer mode at `chrome://extensions`, choose **Load unpacked**, and select `dist/chromium`. Open [Shadow Lab](http://127.0.0.1:8765/) and follow the [recording walkthrough](QUICKSTART.md).

## Scope and privacy

- Browser replay is limited to a single trusted HTTPS document without a query or fragment, or a loopback HTTP document. Keep the extension popup open during standalone browser replay. Approved control labels and literal outcomes are stored locally. Typed demonstration values and run inputs are excluded from history.
- Desktop copies support regular files up to 256 MiB directly inside approved directories. File manager requests share the destination URI with that application. Acknowledgement does not prove visible selection.
- VLC teaching compares playback states. Shadow does not record arbitrary desktop clicks. General website automation, Windows and macOS support remain on the [roadmap](ROADMAP.md).

## Project guides

[System design](ARCHITECTURE.md) · [UI design](DESIGN.md) · [Privacy](PRIVACY.md) · [Testing](TESTING.md) · [Implementation status](IMPLEMENTATION_STATUS.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
