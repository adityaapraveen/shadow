# Shadow on Kubuntu

Use the [Kubuntu amd64 package](dist/shadow_0.2.0_amd64.deb) if the project has been built. The app runs locally and needs an available Kubuntu desktop session.

## Launch without installing

```sh
sh build-desktop.sh
./dist/desktop/shadow.py
```

Kubuntu builds need Go, a C compiler, pkg-config and libsqlite3-dev. The runtime uses the system Python, GTK 3 and WebKitGTK 4.1 introspection. Set GO=/usr/local/go/bin/go if Go is installed there and missing from your PATH.

To build and unpack the .deb without changing the system, run these commands on amd64.

```sh
sh package-desktop.sh
dpkg-deb -x dist/shadow_0.2.0_amd64.deb ./dist/package
./dist/package/usr/bin/shadow
```

System installation through Kubuntu's package manager adds the Shadow application launcher. The package is a local unsigned development build.

## Teach and run a copy

1. Open **Teach a file copy**, name the workflow and pick a local example file.
2. Enter a new file name. Choose **Review workflow**, check the folder and approve. Saving does not create a copy.
3. Open the saved workflow, choose a file in the same folder and enter the new file name. Choose **Run and verify**.
4. Check **Activity** for the outcome. A verified result means the newly published file had the same SHA-256 as the bytes read from the source.

The folder is scoped to direct children. Files are limited to 256 MiB and the adapter rejects symlinks and existing destinations. The filesystem needs support for hard-link publication. The resulting copy is private and preserves content. Permissions, timestamps and other source metadata are outside the copy contract. Stop can prevent publication before the file is linked into place.

The desktop workspace and Chrome extension each have their own workflows and history. The app stores desktop data in `$XDG_DATA_HOME/shadow`, or `~/.local/share/shadow` by default. Pass `--data-dir` for a separate workspace.
