"""Drive a desktop recorder and a GTK fixture alongside the Chrome acceptance test."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, str(Path("dist/desktop").resolve()))
from recorder import Recorder, GLib
import tasks
from tasks import Library, describe, restore


def wait(predicate):
    deadline = time.monotonic() + 18
    while not predicate():
        if time.monotonic() > deadline:
            raise TimeoutError("Waiting for desktop fixture")
        GLib.MainContext.default().iteration(False)
        time.sleep(.004)


with tempfile.TemporaryDirectory() as tmp:
    output = Path(tmp) / "grid"
    player = subprocess.Popen([sys.executable, "tests/watch_wayland.py", "fixture",
                               "Canvas", "Show grid "+output.parent.name, str(output)], stdin=subprocess.PIPE, text=True)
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
        values = {"1":"Paired draft"}
        count = {"reload":0,"close":1,"auto":1,"limit":3}[sys.argv[1]]
        for i in range(count):
            wait(lambda: len(rec.web.origins) == i+2)
            print("added", flush=True)
            wait(lambda: len(rec.steps) == 5+2*i)
            assert rec.steps[1].node == (0, 0) and rec.steps[3+2*i].node == (1+i, 0)
            values[str(3+2*i)] = f"Other draft {i}"
        if count == 3:
            assert sys.stdin.readline().strip() == "continue"
        toggle()
        wait(lambda: len(rec.steps) == 2 + 2*len(values))
        rec.stop()
        assert [s.kind for s in rec.steps] == ["toggle"] + ["fill","press"]*len(values) + ["toggle"]
        assert "Teaching-only secret" not in json.dumps(rec.snapshot())
        if count == 1:
            library = Library(tmp)
            ident = library.save(describe(rec,"Paired task"))
            assert "Teaching-only secret" not in library.path(ident).read_text()
            rec.clear()
            rec = Recorder(lambda _:None)
            if sys.argv[1] == "auto":
                plan = library.load(ident)
                assert plan["version"] == 3 and plan["navigationKey"] not in json.dumps(library.items())
                player.terminate()
                player.wait()
                class Fixture:
                    def launch(self, *_):
                        global player
                        player = subprocess.Popen(player.args, stdin=subprocess.PIPE,text=True)
                        return True
                tasks.system_launcher = lambda _: Fixture()
                tasks.launch_chrome = lambda address: print(address,flush=True)
                result = []
                tasks.open_task(rec,plan,"",True,result.append)
                wait(lambda: result)
                assert result == [None] and not rec.snapshot()["pairCode"]
            else:
                restore(rec,Library(tmp).load(ident),"")
                assert rec.snapshot()["pairing"] and not rec.listener
                print(rec.web.code,flush=True)
            wait(lambda: not rec.web.waiting)
            assert not rec.journal and not rec.running and len(rec.steps) == 6
            rec.replay(rows=[{"1":"First","3":"Second"},values])
        else:
            rec.replay(values)
        wait(lambda: not rec.running)
        assert rec.completed == (2 if count == 1 else 1)
        assert rec.journal == ["changed"] + ["changed","sent"]*len(values) + ["changed"], rec.journal
        assert output.read_text() == "False" and not rec.inputs
        print("replayed", flush=True)
        if count == 3:
            assert sys.stdin.readline().strip() == "changed"
            rec.replay(values)
            wait(lambda: not rec.running)
            assert not rec.journal and "Stopped" in rec.result and output.read_text() == "False"
            print("refused", flush=True)
        wait(lambda: not rec.web.peer)
        rec.replay(values)
        wait(lambda: not rec.running)
        assert not rec.journal and "Stopped" in rec.result and output.read_text() == "False"
        print("invalidated", flush=True)
    finally:
        rec.clear()
        player.terminate()
        player.wait()
