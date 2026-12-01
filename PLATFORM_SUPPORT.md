# Platform support

**First support target: Kubuntu.** Browser teaching and execution passed on Kubuntu 24.04.5 LTS x86-64 with KDE Plasma 5.27.12 on Wayland, using Chrome 154.0.8037.92. The unpacked extension uses Chrome's temporary active-tab permission and requires no native Wayland session hooks. Tested workflows run in the popup on a loopback HTTP page. They include DOM outcomes, verified browser downloads and an exact-file reveal request to Dolphin in an isolated Wayland acceptance session. See [implementation evidence](IMPLEMENTATION_STATUS.md).

Kubuntu X11 is an untested follow-up. The standalone GTK/WebKit app and extracted amd64 package passed a scoped file workflow on the same Kubuntu Wayland host. Global installation and end-to-end KDE portal selection remain unverified. The native chooser opens and cancels. The test used a synthetic file selection to complete the workflow. Verify Kubuntu X11 separately. Expand to Windows and macOS after establishing this baseline.

ChromeOS is a compatibility candidate. Android needs a verified mobile adapter. iOS and iPadOS are companion and Shortcuts/App Intents targets. Headless servers and FreeBSD are future adapter targets. Browser compatibility does not imply native recording, background execution, remote initiation or companion support.
