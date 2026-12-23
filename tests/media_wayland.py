#!/usr/bin/python3
"""Run the packaged WebKit UI with only the backend and VLC on a private bus."""
import importlib.util
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import time
import wave
from gi.repository import GLib

path = Path(sys.argv[1] if len(sys.argv) > 1 else "dist/desktop/shadow.py").resolve()
spec = importlib.util.spec_from_file_location("host", path)
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)
backend = path.with_name("shadow-backend")

with tempfile.TemporaryDirectory() as directory, subprocess.Popen(
        ["dbus-daemon", "--session", "--nofork", "--print-address=1"],
        stdout=subprocess.PIPE, text=True) as daemon:
    try:
        root = Path(directory)
        state = root / "state"
        address = daemon.stdout.readline().strip()
        assert address and address != os.environ.get("DBUS_SESSION_BUS_ADDRESS")
        env = dict(os.environ, DBUS_SESSION_BUS_ADDRESS=address, XDG_CONFIG_HOME=directory,
                   XDG_CACHE_HOME=directory, XDG_DATA_HOME=directory)
        wrapper = root / "backend"
        wrapper.write_text("#!/bin/sh\nexport DBUS_SESSION_BUS_ADDRESS=" + shlex.quote(address) +
                           "\nexec " + shlex.quote(str(backend)) + ' "$@"\n')
        wrapper.chmod(0o700)

        def request(op, **fields):
            return json.loads(subprocess.check_output([backend, "-data-dir", state],
                input=json.dumps(dict(op=op, **fields)), env=env, text=True, timeout=8))

        assert "error" in request("mediaObserve")
        assert "error" in request("mediaRun", target="Paused")
        assert "error" in request("mediaSave", target="Stop")
        track = root / "private-sample.wav"
        with wave.open(str(track), "wb") as stream:
            stream.setparams((1, 2, 8000, 0, "NONE", ""))
            stream.writeframes(bytes(16000 * 120))
        player = subprocess.Popen(["/usr/bin/vlc", "-I", "dummy", "--ignore-config",
            "--extraintf", "dbus", "--aout", "dummy", "--no-video", track], env=env,
            stderr=subprocess.DEVNULL)
        try:
            for _ in range(40):
                if request("mediaObserve").get("value", {}).get("target") == "Playing":
                    break
                time.sleep(.1)
            else:
                raise RuntimeError("VLC did not start")
            assert "error" in request("mediaSave", target="Playing", owner=":9.9999")

            def change(action):
                subprocess.run(["busctl", "--user", "call", "org.mpris.MediaPlayer2.vlc",
                    "/org/mpris/MediaPlayer2", "org.mpris.MediaPlayer2.Player", action],
                    env=env, check=True, timeout=3)

            app = host.Shadow(str(wrapper), str(state), application_id="org.shadow.MediaAcceptance")
            steps = [
                ("Open playback", "true", "#nav-media", None),
                ("Observe", "!q('#media').hidden", "#media-next", None),
                ("Unchanged", "q('#media-step').textContent.includes('playing')", "#media-next", None),
                ("Demonstrate pause", "q('#message').textContent.includes('No change')", None, "Pause"),
                ("Compare", "true", "#media-next", None),
                ("Approve", "q('#media-step').textContent === 'Playing → Paused'", "#media-next", None),
                ("Restore", "q('#media-list button')", None, "Play"),
                ("Replay", "true", "#media-list .primary", None),
                ("Verified", "q('#media-result').textContent.includes('Verified')", "#media-list .primary", None),
                ("No duplicate", "q('#media-result').textContent.includes('already matched')", "#media-list .inline-action", None),
                ("Revoked", "!q('#media-list button')", "#nav-activity", None),
                ("History", "q('#run-list').textContent.includes('Pause VLC')", None, None),
            ]
            index = 0
            pending = False
            deadline = time.monotonic() + 35

            def done(view, result, _data):
                global pending, index
                try:
                    if view.evaluate_javascript_finish(result).to_boolean():
                        label, _, _, effect = steps[index]
                        if effect:
                            change(effect)
                        print("Passed:", label, flush=True)
                        index += 1
                        if index == len(steps):
                            app.quit()
                    pending = False
                except Exception:
                    app.quit()
                    raise

            def tick():
                global pending
                if time.monotonic() > deadline:
                    app.quit()
                    return False
                if not pending and app.view and not app.view.is_loading():
                    _, check, button, _ = steps[index]
                    script = """(() => {const q = s => document.querySelector(s);
                        if (!q('#nav-media') || q('#nav-media').disabled || !(%s)) return false;
                        %s return true;})()""" % (check, "q('%s').click();" % button if button else "")
                    pending = True
                    app.view.evaluate_javascript(script, -1, None, None, None, done, None)
                return True

            GLib.timeout_add(240, tick)
            app.run(["media-test"])
            assert index == len(steps), steps[index][0]
            assert request("mediaObserve")["value"]["target"] == "Paused"
            assert "error" in request("mediaRun", target="Paused")
            saved = request("list")["value"]
            assert saved["media"] == [] and len(saved["runs"]) == 2
            assert track.name not in json.dumps(saved)
            playing = request("mediaObserve")["value"]
            change("Play")
            time.sleep(.3)
            assert "error" in request("mediaSave", **playing)
            assert request("mediaSave", **request("mediaObserve")["value"])["value"]
            change("Pause")
            time.sleep(.3)
            assert request("mediaRun", target="Playing")["value"]["status"] == "verified"
            assert request("mediaObserve")["value"]["target"] == "Playing"
            print("Passed: missing player, stale approvals, revocation and play")
        finally:
            player.terminate()
            player.wait(timeout=5)
    finally:
        daemon.terminate()
