#!/usr/bin/python3
"""Drive Shadow and two real GTK processes with synthetic demonstrations."""
import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk

if sys.argv[1] == "fixture":
    GLib.set_prgname(sys.argv[2])
    window = Gtk.Window(title=sys.argv[2])
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    window.add(box)
    toggle = (Gtk.CheckButton if sys.argv[2] == "Canvas" else Gtk.ToggleButton)(label=sys.argv[3])
    box.add(toggle)
    entry = Gtk.Entry()
    box.add(entry)
    action = Gtk.Button(label="Preview")
    box.add(action)
    private = Gtk.Entry(visibility=False)
    private.get_accessible().set_name("Password")
    box.add(private)
    window.show_all()
    action.connect("clicked", lambda *_: Path(sys.argv[4]+".preview").write_text(entry.get_text()))
    output = Path(sys.argv[4])
    toggle.connect("toggled", lambda button: output.write_text(str(button.get_active())))
    def command(*_):
        line = sys.stdin.readline().strip()
        if line == "edit":
            entry.get_accessible().set_name("Title")
            private.set_text("synthetic-password")
            entry.set_text("example-title")
            action.grab_focus()
            from gi.repository import Atk
            action.get_accessible().notify_state_change(Atk.StateType.FOCUSED, True)
        elif line == "change":
            entry.set_text("unrecorded test text")
            toggle.clicked()
        else:
            Gtk.main_quit()
        return True
    GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, command)
    Gtk.main()
    sys.exit()

path = Path(sys.argv[1]).resolve()
spec = importlib.util.spec_from_file_location("host", path)
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)
with tempfile.TemporaryDirectory() as tmp:
    players = [subprocess.Popen([sys.executable, __file__, "fixture", name, label, str(Path(tmp)/name)],
               stdin=subprocess.PIPE, text=True) for name,label in [("Canvas","Show grid"),("Editor","Snap to grid")]]
    app = host.Shadow(str(path.with_name("shadow-backend")), str(Path(tmp)/"state"),
                      application_id="org.shadow.WatchAcceptance")
    capture = app.recorder.changed
    # Restrict observation and replay to the synthetic test processes.
    app.recorder.changed = lambda event,*args: capture(event) if event.source.get_process_id() in [p.pid for p in players] else None
    def change(index, command="change"):
        players[index].stdin.write(command+"\n")
        players[index].stdin.flush()
    def matches(value):
        return all((Path(tmp)/name).read_text()==str(value) for name in ["Canvas","Editor"])
    steps = [
        ("start", "!q('#watch').disabled", "watch", None),
        ("first", "q('#watch').textContent.includes('Stop recording')", None, lambda:change(0)),
        ("second", "q('#watch-steps').children.length===1", None, lambda:change(1)),
        ("stop", "q('#watch-steps').children.length===2", "watch", None),
        ("summary", "q('#watch-summary').textContent.includes('Show grid') && q('#watch-summary').textContent.includes('Snap to grid') && !document.body.textContent.includes('unrecorded test text')", None, lambda:(change(0),change(1))),
        ("reset", "q('#watch').textContent.includes('Approve')", None, None),
        ("replay", "true", "watch", None),
        ("verify", "q('#watch-status').textContent.includes('Changed 2')", "watch", None),
        ("repeat", "q('#watch-status').textContent.includes('already matched 2')", None, lambda:players[1].terminate()),
        ("stale", "true", "watch", None),
        ("halt", "q('#watch-status').textContent.includes('Stopped')", "discard", None),
        ("empty start", "q('#watch-steps').children.length===0", "watch", None),
        ("empty stop", "q('#watch').textContent.includes('Stop recording')", "watch", None),
        ("empty", "q('#watch-status').textContent.includes('Nothing will replay')", "watch", None),
        ("edit", "q('#watch').textContent.includes('Stop recording')", None, lambda:change(0,"edit")),
        ("review edits", "q('#watch-steps').textContent.includes('Title')", "watch", None),
        ("save task", "q('[data-fill]') && !q('#save-task').hidden", None, None),
        ("saved", "q('#store-task').textContent==='Saved'", "discard", None),
        ("open saved", "q('#task-list button') && !q('#saved-tasks').hidden", None, None),
        ("fill", "q('[data-fill]') && !document.body.textContent.includes('example-title') && !document.body.textContent.includes('synthetic-password')", None, None),
        ("verify edit", "q('#watch-status').textContent.includes('Changed 1')", None, None),
        ("batch", "q('[data-fill]') && !q('#batch').hidden", None, None),
        ("verify batch", "q('#watch-status').textContent.includes('Completed 2 of 2') && !q('#rows').value", None, None)]
    if os.getenv("SHADOW_TEST_AI"):
        steps[4] = ("summary", "q('#watch-summary').textContent.includes('Likely goal') && !document.body.textContent.includes('unrecorded test text')", None, lambda:(change(0),change(1)))
    index = 0
    pending = False
    deadline = time.monotonic()+48
    def done(view,result,_data):
        global pending,index
        try:
            if view.evaluate_javascript_finish(result).to_boolean():
                label,_,_,effect=steps[index]
                if label=="reset":
                    assert matches(False)
                if label=="verify edit":
                    assert (Path(tmp)/"Canvas.preview").read_text()=="replacement"
                if label=="verify batch":
                    assert (Path(tmp)/"Canvas.preview").read_text()=="Final"
                    assert not app.recorder.rows and not app.recorder.inputs
                if label=="verify":
                    assert matches(True)
                if effect:
                    effect()
                print("Passed",label,flush=True)
                index+=1
                if index==len(steps):
                    app.quit()
            pending=False
        except Exception:
            app.quit()
            raise
    def tick():
        global pending
        if time.monotonic()>deadline:
            print("Timeout",steps[index][0],app.recorder.snapshot())
            app.quit()
            return False
        if not pending and app.view and not app.view.is_loading():
            _,check,button,_=steps[index]
            if steps[index][0]=="reset" and not matches(False):
                return True
            action=f"q('#{button}').click();" if button else ""
            if steps[index][0] == "start" and os.getenv("SHADOW_TEST_AI"):
                action = "q('#local-ai').click();" + action
            if steps[index][0] == "save task":
                action = "q('#task-name').value='Canvas practice';q('#store-task').click();"
            if steps[index][0] == "open saved":
                action = "q('#task-list button').click();"
            if steps[index][0] == "fill":
                action = "q('[data-fill]').value='replacement';if(q('[data-click]'))q('[data-click]').click();q('#watch').click();"
            if steps[index][0] == "batch":
                action = r"""q('#repeat').click();q('#rows').value='First\nFinal';
                q('#rows').dispatchEvent(new Event('input'));q('[data-click]').click();
                q('#allow-repeat').click();q('#watch').click();"""
            script="(()=>{const q=s=>document.querySelector(s);if(!q('#watch')||q('#watch').disabled||!("+check+"))return false;"+action+"return true})()"
            pending=True
            app.view.evaluate_javascript(script,-1,None,None,None,done,None)
        return True
    try:
        GLib.timeout_add(350,tick)
        app.run(["watch-test"])
        assert index==len(steps)
    finally:
        for p in players:
            if p.poll() is None:
                p.terminate()
            p.wait()
