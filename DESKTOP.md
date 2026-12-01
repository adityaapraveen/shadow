# Shadow on Kubuntu

Use the [Kubuntu amd64 package](dist/shadow_0.3.0_amd64.deb) if the project has been built. The app runs locally and needs an available Kubuntu desktop session.

## Launch without installing

```sh
sh build-desktop.sh
./dist/desktop/shadow.py
```

Kubuntu builds need Go, a C compiler, pkg-config and libsqlite3-dev. The runtime uses the system Python, GTK 3 and WebKitGTK 4.1 introspection. Set GO=/usr/local/go/bin/go if Go is installed there and missing from your PATH.

To build and unpack the .deb without changing the system, run these commands on amd64.

```sh
sh package-desktop.sh
dpkg-deb -x dist/shadow_0.3.0_amd64.deb ./dist/package
./dist/package/usr/bin/shadow
```

System installation through Kubuntu's package manager adds the Shadow application launcher. The package is a local unsigned development build.

## Teach and run a copy

1. Open **Teach a file copy**, name the workflow and pick a local example file.
2. Keep the source folder as the destination or choose a different existing folder. Choose a filename for the copy. Select **Review workflow** and approve the displayed read and write locations.
3. Open the saved workflow, choose a file in the approved source folder and confirm the destination filename. Choose **Run and verify**.
4. Check **Activity** for the outcome. A verified result means the newly published file had the same SHA-256 as the bytes read from the source.

Each folder is scoped to direct children. A copy in a different folder can keep the original filename. Files are limited to 256 MiB and the adapter rejects symlinks and existing destinations. The filesystem needs support for hard-link publication. The resulting copy is private and preserves content. Permissions, timestamps and other source metadata are outside the copy contract. Stop can prevent publication before the file is linked into place.

The desktop workspace and Chrome extension each have their own workflows and history. The app stores desktop data in `$XDG_DATA_HOME/shadow`, or `~/.local/share/shadow` by default. Pass `--data-dir` for a separate workspace.

Version 0.3.0 upgrades the desktop SQLite schema in place. Existing approvals and run history carry forward. Keep a backup of the pre-upgrade workspace if you need to reopen it with 0.2.0.
