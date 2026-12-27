"""Exercise one GTK → WebKit → GTK session using an isolated loopback page."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

sys.path.insert(0, str(Path(sys.argv[1]).resolve().parent))
from recorder import Recorder, Unavailable, Atspi
from websession import approved_url
from intent import infer
from tasks import Library, TaskError, describe, restore


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"""<input id="title" aria-label="Title" autofocus>
        <button type="button" onclick="document.title=document.querySelector('input').value">Preview</button>
        <input type="checkbox" aria-label="Grid"><input type="password" aria-label="Password">""")


def wait(check, timeout=6):
    deadline = time.monotonic() + timeout
    while not check():
        if time.monotonic() > deadline:
            raise TimeoutError(rec.snapshot())
        GLib.MainContext.default().iteration(False)
        time.sleep(.003)


def key(name):
    view = rec.web.view
    for kind in (Gdk.EventType.KEY_PRESS, Gdk.EventType.KEY_RELEASE):
        event = Gdk.Event.new(kind)
        event.window = view.get_window()
        event.send_event = True
        event.time = Gdk.CURRENT_TIME
        event.keyval = Gdk.keyval_from_name(name)
        event.hardware_keycode = Gdk.Keymap.get_for_display(view.get_display()).get_entries_for_keyval(event.keyval)[1][0].keycode
        event.set_device(view.get_display().get_default_seat().get_keyboard())
        view.event(event)


def native(i):
    players[i].stdin.write("change\n")
    players[i].stdin.flush()


for bad in ("file:///tmp/a", "https://u:p@test/", "https://a/?q", "https://a/#h",
            "http://example.org", "https://a:99999", "https://a/../b"):
    assert not approved_url(bad)
assert approved_url("https://example.org/draw")

with tempfile.TemporaryDirectory() as tmp, HTTPServer(("127.0.0.1", 0), Fixture) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    players = [subprocess.Popen([sys.executable, str(Path(__file__).with_name("watch_wayland.py")),
               "fixture", name, label, str(Path(tmp)/name)], stdin=subprocess.PIPE, text=True)
               for name, label in [("UnifiedCanvas", "Show grid"), ("UnifiedEditor", "Snap to grid")]]
    rec = Recorder(lambda _: None)
    capture = rec.changed
    rec.changed = lambda event,*_: capture(event) if event.source.get_process_id() in [p.pid for p in players] else None
    try:
        rec.start(f"http://127.0.0.1:{server.server_port}/")
        wait(lambda: rec.web.committed and not rec.web.view.is_loading())
        native(0)
        wait(lambda: len(rec.steps) == 1)
        rec.web.view.grab_focus()
        key("a")
        key("b")
        wait(lambda: len(rec.steps) == 2)
        key("Tab")
        key("Return")
        wait(lambda: len(rec.steps) == 3)
        key("Tab")
        key("space")
        wait(lambda: len(rec.steps) == 4)
        key("Tab")
        key("x")
        native(1)
        wait(lambda: len(rec.steps) == 5)
        rec.stop()
        steps = rec.snapshot()["steps"]
        assert [s["label"] for s in steps] == ["Show grid","Title","Preview","Grid","Snap to grid"]
        assert rec.web.view.get_title() == "ab"
        assert '"ab"' not in json.dumps(steps)
        if "--live" in sys.argv:
            goal = infer(steps)
            assert goal
            print("Local goal", goal)
        native(0)
        native(1)
        def both(value):
            return all((Path(tmp)/name).read_text() == str(value) for name in ("UnifiedCanvas","UnifiedEditor"))
        wait(lambda: both(False))
        library = Library(tmp)
        address = rec.web.url
        key_id = library.save(describe(rec,"Drawing"))
        saved = library.path(key_id).read_text()
        assert '"ab"' not in saved and address not in saved
        rec.clear()
        rec = Recorder(lambda _:None)
        plan = Library(tmp).load(key_id)
        try:
            restore(rec,plan,address+"other")
            raise AssertionError("wrong address accepted")
        except TaskError:
            assert not rec.steps and not rec.web
        restore(rec,plan,address)
        wait(lambda: rec.web.committed and not rec.web.view.is_loading())
        assert both(False) and not rec.journal and rec.snapshot()["steps"] == steps
        duplicate = subprocess.Popen([sys.executable, str(Path(__file__).with_name("watch_wayland.py")),
                                      "fixture","UnifiedCanvas","Show grid",str(Path(tmp)/"duplicate")],
                                     stdin=subprocess.PIPE,text=True)
        try:
            desktop = Atspi.get_desktop(0)
            wait(lambda: any(desktop.get_child_at_index(i).get_process_id() == duplicate.pid
                             for i in range(desktop.get_child_count())))
            try:
                restore(Recorder(lambda _:None),plan,address)
                raise AssertionError("duplicate native control was accepted")
            except TaskError as error:
                assert "Multiple" in str(error)
        finally:
            duplicate.terminate()
            duplicate.wait()
        library.forget(key_id)
        assert library.items() == []
        print("Reopened a saved native and WebKit task without effects",flush=True)
        for invalid in ([{"1":"valid"},{}], [{"1":"a"}]*101, [{"1":"x"},{"1":" "}]):
            try:
                rec.replay(rows=invalid)
                raise AssertionError("accepted invalid batch")
            except Unavailable:
                assert not rec.running and not rec.rows and both(False)
        def page_change(script):
            done = []
            rec.web.view.evaluate_javascript(script+";true", -1, None, None, None,
                lambda view, result, *_: done.append(view.evaluate_javascript_finish(result).to_boolean()), None)
            wait(lambda: done)
            assert done == [True]

        page_change("document.querySelector('#title').after(document.querySelector('#title').cloneNode())")
        rec.replay({"1":"unused"})
        wait(lambda: not rec.running)
        assert not rec.journal and both(False)
        page_change("document.querySelectorAll('#title')[1].remove()")
        page_change("""document.addEventListener('input',event=>{
            if(event.target.id==='title' && !event.isTrusted) event.target.replaceWith(event.target.cloneNode())
        })""")
        rec.replay(rows=[{"1":"first"},{"1":"second"},{"1":"third"}])
        wait(lambda: not rec.running)
        assert rec.completed == 3 and rec.sent == 3 and rec.web.view.get_title() == "third"
        assert not rec.rows and not rec.inputs and "third" not in json.dumps(rec.snapshot())
        rec.replay(rows=[{"1":"cancelled"},{"1":"unused"}])
        rec.cancel()
        assert not rec.running and not rec.inputs and not rec.rows
        native(0)
        native(1)
        wait(lambda: both(False))
        rec.replay({"1":"replacement"})
        wait(lambda: not rec.running)
        assert rec.journal == ["changed","changed","sent","matched","changed"], rec.journal
        assert both(True) and rec.web.view.get_title() == "replacement" and not rec.inputs
        native(0)
        native(1)
        wait(lambda: both(False))
        rec.replay({"1":"cancelled"})
        rec.cancel()
        assert not rec.running and not rec.inputs
        page_change("document.querySelector('#title').type='password'")
        rec.replay({"1":"unused"})
        wait(lambda: not rec.running)
        assert not rec.journal and both(False)
        page_change("document.querySelector('#title').type='text'")
        done = []
        rec.web.view.evaluate_javascript(
            """document.querySelector('button').textContent='Changed';
            typeof window.webkit?.messageHandlers?.observed === 'undefined'""",
            -1, None, None, None, lambda view, result, *_: done.append(
                view.evaluate_javascript_finish(result).to_boolean()), None)
        wait(lambda: done)
        assert done == [True] and both(False)
        rec.replay({"1":"unused"})
        wait(lambda: not rec.running)
        assert not rec.journal and both(False) and "Stopped" in rec.result
        rec.web.close()
        rec.replay({"1":"unused"})
        wait(lambda: not rec.running)
        assert not rec.journal and both(False) and "Stopped" in rec.result
        print("Unified capture, review, replay and stale-page rejection passed")
    finally:
        rec.clear()
        for player in players:
            player.terminate()
            player.wait()
        server.shutdown()
