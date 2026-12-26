"""Drive a desktop recorder and a GTK fixture alongside the Chrome acceptance test."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, str(Path("dist/desktop").resolve()))
from recorder import Recorder, GLib


def wait(predicate):
    deadline = time.monotonic() + 10
    while not predicate():
        if time.monotonic() > deadline:
            raise TimeoutError("Waiting for desktop fixture")
        GLib.MainContext.default().iteration(False)
        time.sleep(.004)


with tempfile.TemporaryDirectory() as tmp:
    output = Path(tmp) / "grid"
    player = subprocess.Popen([sys.executable, "tests/watch_wayland.py", "fixture",
                               "Canvas", "Show grid", str(output)], stdin=subprocess.PIPE, text=True)
    rec = Recorder(lambda _: None)
    capture = rec.changed
    rec.changed = lambda event,*_: capture(event) if event.source.get_process_id() == player.pid else None
    def toggle():
        player.stdin.write("change\n")
        player.stdin.flush()
    try:
        rec.start(chrome=True)
        print(rec.web.code, flush=True)
        wait(lambda: rec.web.host)
        toggle()
        wait(lambda: len(rec.steps) == 1)
        print("ready", flush=True)
        wait(lambda: len(rec.steps) == 3)
        toggle()
        wait(lambda: len(rec.steps) == 4)
        rec.stop()
        assert [s.kind for s in rec.steps] == ["toggle","fill","press","toggle"]
        assert "Teaching-only secret" not in json.dumps(rec.snapshot())
        rec.replay({"1":"Paired draft"})
        wait(lambda: not rec.running)
        assert rec.journal == ["changed","changed","sent","changed"], rec.journal
        assert output.read_text() == "False" and not rec.inputs
        print("replayed", flush=True)
        wait(lambda: not rec.web.peer)
        rec.replay({"1":"unused"})
        wait(lambda: not rec.running)
        assert not rec.journal and "Stopped" in rec.result
        print("invalidated", flush=True)
    finally:
        rec.clear()
        player.terminate()
        player.wait()
