"""Real application cold replay. Run only via tests/cold-start.sh."""
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
from unittest.mock import patch

sys.path.insert(0, str(Path("dist/desktop").resolve()))
from recorder import Atspi, GLib, Recorder, Step
from tasks import Gio, Library, describe, open_task, resolve_native, MissingControls


def wait(predicate, seconds=20):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        GLib.MainContext.default().iteration(False)
        if predicate():
            return
        time.sleep(.01)
    raise TimeoutError("Cold start condition failed")


def controls():
    try:
        return resolve_native(steps)
    except MissingControls:
        return None


def results(nodes):
    stack = list(nodes)
    seven = False
    tabs = 0
    while stack:
        node = stack.pop()
        node.clear_cache()
        if node.get_role() == Atspi.Role.PAGE_TAB:
            tabs += 1
        if node.get_role() == Atspi.Role.LABEL and node.get_name() == "7":
            seven = True
        stack.extend(node.get_child_at_index(i) for i in range(node.get_child_count()))
    return tabs, seven


def teach():
    rec = Recorder(lambda _: None)
    players = [subprocess.Popen([s["exe"]]) for s in steps]
    try:
        wait(controls)
        found = controls()
        # Qt toolbar clicks can omit focus events. Seed the two native candidates
        # from real AT-SPI controls and test their effects independently of capture.
        rec.changed = lambda *_: None
        rec.start(chrome=True)
        for step in steps:
            node, identity = found[(step["exe"], step["app"], step["role"], step["label"])]
            assert identity[0] in {p.pid for p in players}
            assert node.do_action(identity[-1])
            rec.steps.append(Step(node, identity, False, "candidate"))
        with subprocess.Popen(["node", "tests/cold_start.mjs"], stdin=subprocess.PIPE, text=True) as chrome:
            chrome.stdin.write(rec.web.code)
            chrome.stdin.close()
            try:
                wait(lambda: chrome.poll() is not None, 60)
            finally:
                if chrome.poll() is None:
                    chrome.terminate()
            assert chrome.wait() == 0
        wait(lambda: len(rec.steps) == 5)
        rec.stop()
        return library.save(describe(rec, "Real apps"))
    finally:
        rec.clear()
        for player in players:
            player.terminate()
            player.wait(timeout=5)


def test_browser(address):
    global test_process
    test_process = Gio.Subprocess.new([
        "/usr/bin/google-chrome", "--no-first-run", "--password-store=basic",
        "--user-data-dir=" + str(profile), "--remote-debugging-port=0",
        "--ozone-platform=x11", address
    ], Gio.SubprocessFlags.NONE)
    return test_process


def cold_replay(key):
    plan = library.load(key)
    assert plan["version"] == 3
    assert not (profile / "SingletonLock").is_symlink()
    wait(lambda: not controls())
    print("Closed teaching apps and Chrome", flush=True)
    rec = Recorder(lambda _: None)
    opened = []
    with patch("tasks.launch_chrome", test_browser):
        open_task(rec, plan, "", True, opened.append)
        wait(lambda: opened)
    assert opened == [None], opened
    apps = [s.node.get_application() for s in rec.steps[:2]]
    try:
        assert results(apps) == (1, False)
        wait(lambda: not rec.web.waiting or not (rec.web.peer or rec.web.code), 45)
        assert not rec.web.waiting, rec.snapshot()["pairing"]
        assert not rec.journal and not rec.running
        rec.replay({"2": "Cold replay"}, [0, 1])
        wait(lambda: not rec.running)
        assert rec.journal == ["sent", "sent", "changed", "sent", "changed"], rec.result
        assert results(apps) == (2, True)
        subprocess.run(["node", "tests/cold_start.mjs", "verify"], check=True, timeout=15)
        exited = []
        test_process.wait_check_async(None, lambda child, result: exited.append(child.wait_check_finish(result)))
        wait(lambda: exited, 10)
        print("Verified KCalc, FeatherPad and both live websites")
    finally:
        rec.clear()
        for app in apps:
            pid = app.get_process_id()
            if os.stat(f"/proc/{pid}").st_uid == os.getuid() and f"HOME={home}".encode() in Path(
                    f"/proc/{pid}/environ").read_bytes().split(b"\0"):
                os.kill(pid, signal.SIGTERM)


if __name__ == "__main__":
    assert "xvfb" in os.environ["XAUTHORITY"] and os.environ["SHADOW_TEST_COLD"] == "1"
    home = Path(os.environ["HOME"])
    profile = Path(os.environ["SHADOW_TEACH_PROFILE"])
    assert profile == home / "teacher"
    steps = [dict(app=name, exe="/usr/bin/" + name.lower(),
                  role=int(Atspi.Role.PUSH_BUTTON), label=label)
             for name, label in [("kcalc", "7"), ("FeatherPad", "New")]]
    library = Library(home / "workspace")
    Atspi.init()
    Atspi.get_desktop(0)
    cold_replay(teach())
