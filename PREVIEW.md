# Try a Shadow preview

The [GitHub releases](https://github.com/adityaapraveen/shadow/releases) contain unsigned Kubuntu amd64 preview builds. Download the assets and SHA256SUMS into the same folder. Run `sha256sum -c SHA256SUMS` to check the downloads.

## Mixed recording

Install the matching unpacked Chrome extension and open the desktop preview using the steps below. Follow [Pair an existing Chrome tab](DESKTOP.md#pair-an-existing-chrome-tab) to teach one sequence across a trusted page and native apps.

Choose **Save task** in Desktop after recording. Reopen the same workspace to access **Saved demonstrations**. Desktop 0.15.1 pairs with extension 0.9.1. Reload the unpacked extension after upgrading. To skip future pairing codes, choose **Remember this exact address** on every trusted tab during pairing. Allow site access. Then save and choose **Open and review**. [See the setup and limits](DESKTOP.md#reopen-a-paired-chrome-task).

## Browser and Dolphin

1. Unzip `shadow-chromium.zip` and load the resulting **chromium** folder as an unpacked extension at `chrome://extensions`. Chrome requires **Developer mode** for unpacked extensions.
2. Make the lab executable and run it.

   ```sh
   chmod +x shadow-lab-linux-amd64
   ./shadow-lab-linux-amd64
   ```

3. Open [Shadow Lab](http://127.0.0.1:8765/), start recording and choose **Pick outcome**, then **Download weekly report**. Stop and reopen Shadow.
4. Choose **Show the completed download in the file manager**, compile and approve the workflow, then run it. Chrome verifies the transfer and asks your local file manager to show the downloaded file. On Kubuntu, Dolphin is the expected file manager.

The lab binds to loopback. Use the same machine for Chrome, Shadow Lab and the native file manager.

## Kubuntu desktop workspace

Extract the package and launch Shadow without installing it. The desktop workspace teaches and verifies local file copies.

```sh
dpkg-deb -x shadow_0.15.1_amd64.deb ./shadow-preview
./shadow-preview/usr/bin/shadow
```

In a fresh workspace, select **Create sample report** → **Review workflow**, check the permission box, then select **Approve and save** → **Run and verify**. See [desktop instructions](DESKTOP.md) for file locations.

## Build a preview

Run `sh package-preview.sh dist/preview-new` on Kubuntu. The script builds the committed Git revision and writes the checksummed assets. The build commands and system dependencies are in [DEVELOPMENT.md](DEVELOPMENT.md). Attach the artifacts to a prerelease tagged at that commit.
