#!/usr/bin/python3
"""Exercise the real WebKit UI, Python bridge, Go runtime and SQLite on a disposable workspace."""
import importlib.util
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import time

from gi.repository import GLib

app_path = Path(sys.argv[1] if len(sys.argv) > 1 else "dist/desktop/shadow.py").resolve()
spec = importlib.util.spec_from_file_location("shadow_host", app_path)
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)

# The handoff harness removes its own workspace after Dolphin exits.
handoff_root = os.environ.get("SHADOW_HANDOFF_ROOT")
with tempfile.TemporaryDirectory(prefix="shadow-desktop-check-", dir=handoff_root,
                                 delete=not handoff_root) as workspace:
    root = Path(workspace)
    files = root / "files"
    state = root / "data"
    files.mkdir()
    original = files / "meeting-notes.txt"
    cross_folder = os.environ.get("SHADOW_TEST_CROSS_FOLDER") == "1"
    destination = root / "archive" if cross_folder else files
    destination.mkdir(exist_ok=True)
    copy = destination / (original.name if cross_folder else "meeting-notes-copy.txt")
    original.write_text("synthetic acceptance sample\n", encoding="utf-8")

    class AcceptanceApp(host.Shadow):
        opened_choosers = set()

        def choose_path(self, key, folder, directory=False):
            if directory not in self.opened_choosers:
                super().choose_path(key, str(files), directory=directory)
                assert self.dialog and self.dialog.get_visible(), "Native file dialog was not presented"
                self.opened_choosers.add(directory)

                def cancel_dialog():
                    self.dialog.hide()
                    self.dialog.emit("response", host.Gtk.ResponseType.CANCEL)
                    return GLib.SOURCE_REMOVE

                GLib.timeout_add(400, cancel_dialog)
                return
            # The fixture substitutes for the user's choice after the native chooser smoke check.
            value = str(destination) if directory else host.file_selection(str(original))
            self.reply(key, {"value": value})

    binary = str(app_path.with_name("shadow-backend"))
    file_bus = os.environ.get("SHADOW_TEST_FILE_BUS")
    if file_bus:
        assert file_bus != os.environ.get("DBUS_SESSION_BUS_ADDRESS")
        wrapper = root / "backend"
        wrapper.write_text("#!/bin/sh\nexport DBUS_SESSION_BUS_ADDRESS=" + shlex.quote(file_bus) +
                           "\nexec " + shlex.quote(binary) + ' "$@"\n')
        wrapper.chmod(0o700)
        binary = str(wrapper)
    app = AcceptanceApp(binary, str(state), application_id="org.shadow.Desktop.Acceptance")
    truth = "Boolean(document.getElementById('workflow-list'))"
    source_ready = "!document.querySelector('#preview').disabled && document.querySelector('#destination').value === "
    submit = "document.querySelector('#copy-form').requestSubmit();"
    if cross_folder:
        destination_phases = [
            ("source selected", source_ready + "'meeting-notes-copy.txt'", "document.querySelector('#pick-destination').click();"),
            ("folder chooser can be dismissed", source_ready + "'meeting-notes-copy.txt'", "document.querySelector('#pick-destination').click();"),
            ("destination selected", source_ready + json.dumps(copy.name), submit),
        ]
    else:
        destination_phases = [("source selected", source_ready + json.dumps(copy.name), submit)]
    sample = os.environ.get("SHADOW_TEST_SAMPLE") == "1"
    ready = truth + " && !document.querySelector('#nav-workflows').disabled"
    phases = [
        ("app ready", truth + " && !document.querySelector('#nav-workflows').disabled", """
          document.querySelector('#first-copy').click();
        """),
        ("teach form ready", "!document.querySelector('#editor').hidden && !document.querySelector('#pick-source').disabled", """
          document.querySelector('#workflow-name').value = 'Back up meeting notes';
          document.querySelector('#pick-source').click();
        """),
        ("native chooser can be dismissed", "!document.querySelector('#pick-source').disabled && document.querySelector('#destination').value === ''", """
          document.querySelector('#pick-source').click();
        """),
        *destination_phases,
        ("approval visible", "!document.querySelector('#review').hidden && !document.querySelector('#consent').disabled", """
          if (!document.querySelector('#save').disabled) throw Error('Save should need consent');
          if (document.querySelector('#review-destination').textContent !== """ + json.dumps(str(copy)) + """) {
            throw Error('Review should show the exact destination');
          }
          document.querySelector('#consent').click();
          document.querySelector('#save').click();
        """),
        ("saved and ready", source_ready + json.dumps(copy.name) + " && document.querySelector('#destination-choice').hidden", """
          document.querySelector('#back').click();
        """),
        ("saved workflow", "Boolean(document.querySelector('.workflow-card button:not(:disabled)'))", """
          document.querySelector('.workflow-card button').click();
        """),
        ("run form ready", "!document.querySelector('#editor').hidden && !document.querySelector('#pick-source').disabled", """
          if (!document.querySelector('#destination-choice').hidden) throw Error('Run should use the approved destination');
          document.querySelector('#pick-source').click();
        """),
        ("run ready", source_ready + json.dumps(copy.name), submit),
        ("copy verified", "document.querySelector('#progress').textContent.startsWith('Verified.') && !document.querySelector('#nav-activity').disabled", """
          document.querySelector('#nav-activity').click();
        """),
        ("activity recorded", "document.querySelector('#run-list').textContent.includes('Verified')", None),
    ]
    if sample:
        expected_name = "weekly-report-copy.txt"
        phases = [
            ("app ready", ready, "document.querySelector('#sample').click();"),
            ("sample ready", source_ready + json.dumps(expected_name), submit),
            ("sample review", "!document.querySelector('#review').hidden && !document.querySelector('#consent').disabled", """
              if (!document.querySelector('#save').disabled) throw Error('Missing consent gate');
              document.querySelector('#consent').click();
              document.querySelector('#save').click();
            """),
            ("saved and ready", source_ready + json.dumps(expected_name) + " && document.querySelector('#destination-choice').hidden", None),
            ("explicit first run", ready, submit),
            ("first run", ready + " && document.querySelector('#progress').textContent.startsWith('Verified.')", submit),
            ("collision", ready + " && document.querySelector('#progress').textContent.includes('already exists')", """
              const field = document.querySelector('#destination');
              field.value = 'another.txt';
              field.dispatchEvent(new Event('input'));
              if (!document.querySelector('#progress').hidden) throw Error('Stale status');
              document.querySelector('#copy-form').requestSubmit();
            """),
            *phases[-2:],
        ]
        if file_bus:
            phases[4:6] = [
                ("one-time request", ready, """
                  const box = document.querySelector('#reveal');
                  if (box.checked || !box.getClientRects().length) throw Error('Check opt-in');
                  box.click();
                """ + submit),
                ("Dolphin accepted", ready + " && document.querySelector('#progress').textContent.includes('file manager accepted')", """
                  if (document.querySelector('#reveal').checked) throw Error('Choice persisted');
                """ + submit),
            ]
    position = 0
    outstanding = False
    deadline = time.monotonic() + 35
    success = False

    def evaluated(view, result, _unused):
        global position, outstanding, success, original, copy
        outstanding = False
        try:
            match = view.evaluate_javascript_finish(result).to_boolean()
        except GLib.Error as error:
            print("WebKit error:", error, file=sys.stderr)
            app.quit()
            return
        if not match:
            return
        label, _, _ = phases[position]
        if sample and label == "sample ready":
            original, = state.glob("practice-*/weekly-report.txt")
            copy = original.with_name(expected_name)
            assert original.parent.stat().st_mode & 0o077 == 0
            assert original.stat().st_mode & 0o077 == 0
        if label in {"saved and ready", "saved workflow"} and copy.exists():
            print("Approval should leave filesystem unchanged", file=sys.stderr)
            app.quit()
            return
        print("Passed:", label, flush=True)
        position += 1
        if position == len(phases):
            success = True
            screenshot = os.environ.get("SHADOW_DESKTOP_SCREENSHOT")
            if screenshot:
                def take_screenshot():
                    # Capture the active test window only. Skip if another app took focus.
                    if app.window.is_active():
                        subprocess.run(["spectacle", "--activewindow", "--background", "--nonotify",
                                        "--output", screenshot], timeout=10, check=False)
                    app.quit()
                    return GLib.SOURCE_REMOVE
                GLib.timeout_add(300, take_screenshot)
            else:
                app.quit()

    def tick():
        global outstanding
        if success:
            return GLib.SOURCE_REMOVE
        if time.monotonic() >= deadline:
            print("Timed out:", phases[position][0], file=sys.stderr)
            app.quit()
            return GLib.SOURCE_REMOVE
        if outstanding or not app.view or app.view.is_loading() or not app.view.get_uri():
            return GLib.SOURCE_CONTINUE
        _, condition, action = phases[position]
        code = "(() => { if (!(" + condition + ")) return false; " + (action or "") + " return true; })()"
        outstanding = True
        app.view.evaluate_javascript(code, -1, None, None, None, evaluated, None)
        return GLib.SOURCE_CONTINUE

    GLib.timeout_add(100, tick)
    app.run(["shadow-acceptance"])
    expected_choosers = {False, True} if cross_folder else {False}
    if sample:
        expected_choosers = set()
    assert success and app.opened_choosers == expected_choosers, "Desktop flow or native chooser check did not finish"
    assert copy.read_bytes() == original.read_bytes(), "Copy contents changed"

    response = subprocess.run([binary, "-data-dir", str(state)], input=b'{"op":"list"}',
                              capture_output=True, check=True, timeout=10)
    stored = json.loads(response.stdout)["value"]
    if sample:
        if file_bus:
            assert "file manager accepted" in stored["runs"][2]["reason"]
            assert not stored["runs"][0]["reason"]
        assert len(stored["workflows"]) == 1
        assert [r["status"] for r in stored["runs"]] == ["verified", "failed", "verified"]
        assert original.with_name("another.txt").read_bytes() == original.read_bytes()
        assert "weekly-report.txt" not in response.stdout.decode() and "another.txt" not in response.stdout.decode()
        print("Passed: practice copy, collision recovery and history")
        sys.exit(0)
    assert stored["workflows"][0]["name"] == "Back up meeting notes"
    assert stored["workflows"][0]["folder"] == str(files)
    assert stored["workflows"][0]["destinationFolder"] == str(destination)
    assert stored["runs"][0]["status"] == "verified"
    assert "meeting-notes.txt" not in response.stdout.decode("utf-8")
    print("Passed: copy bytes and persisted approval/history")
