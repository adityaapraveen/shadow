#!/usr/bin/python3
"""Kubuntu desktop host. Application data flows through a bounded stdio bridge."""
import argparse
import concurrent.futures
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit

if os.environ.get("XDG_SESSION_TYPE") == "wayland" and "KDE" in os.environ.get("XDG_CURRENT_DESKTOP", "").upper().split(":"):
    os.environ.setdefault("GTK_USE_PORTAL", "1")

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gio, GLib, Gtk, WebKit2

ORIGIN = "shadow://app/"
ASSETS = {"index.html": "text/html", "home.js": "text/javascript", "home.css": "text/css", "app.js": "text/javascript", "app.css": "text/css"}
DIR = Path(__file__).resolve().parent


# Tests also load the installed shell by absolute path.
sys.path.insert(0, str(DIR))
from recorder import Recorder, Unavailable
from intent import infer
from tasks import Library, TaskError, describe, open_task
from websession import approved_url


class Shadow(Gtk.Application):
    def __init__(self, backend, data_dir=None, application_id="org.shadow.Desktop"):
        super().__init__(application_id=application_id)
        self.opening = False
        self.inference = None
        self.recorder = Recorder(self.update_recording)
        self.backend = backend
        self.data_dir = data_dir
        self.library = Library(data_dir or Path(GLib.get_user_data_dir()) / "shadow")
        self.window = None
        self.view = None
        self.dialog = None
        self.process = None
        self.process_op = None
        self.executor = concurrent.futures.ThreadPoolExecutor(max_workers=2)

    def do_activate(self):
        if self.window:
            self.window.present()
            return
        self.window = Gtk.ApplicationWindow(application=self, title="Shadow")
        self.window.set_default_size(1120, 780)
        self.window.set_size_request(550, 540)

        context = WebKit2.WebContext.new_ephemeral()
        context.register_uri_scheme("shadow", self.serve)
        security = context.get_security_manager()
        security.register_uri_scheme_as_secure("shadow")
        manager = WebKit2.UserContentManager()
        manager.register_script_message_handler("shadow")
        manager.connect("script-message-received::shadow", self.on_message)
        self.view = WebKit2.WebView(web_context=context, user_content_manager=manager)
        settings = self.view.get_settings()
        settings.set_enable_developer_extras(False)
        settings.set_javascript_can_open_windows_automatically(False)
        settings.set_enable_html5_local_storage(False)
        settings.set_enable_html5_database(False)
        self.view.connect("decide-policy", self.navigation)
        self.view.connect("context-menu", lambda *_: True)
        self.view.connect("run-file-chooser", self.block_web_file_chooser)
        self.window.add(self.view)
        self.window.show_all()
        self.view.load_uri(ORIGIN + "index.html")

    @staticmethod
    def block_web_file_chooser(_view, request):
        request.cancel()
        return True

    def serve(self, request, *_):
        url = urlsplit(request.get_uri())
        asset = url.path.removeprefix("/")
        if url.netloc != "app" or url.query or url.fragment or asset not in ASSETS:
            request.finish_error(GLib.Error.new_literal(Gio.io_error_quark(), "Unknown app resource", Gio.IOErrorEnum.NOT_FOUND))
            return
        contents = (DIR / "ui" / asset).read_bytes()
        request.finish(Gio.MemoryInputStream.new_from_bytes(GLib.Bytes.new(contents)), len(contents), ASSETS[asset])

    def navigation(self, _view, decision, kind):
        if kind == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
            if decision.get_navigation_action().get_request().get_uri() == ORIGIN + "index.html":
                return False
            decision.ignore()
            return True
        if kind == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION:
            decision.ignore()
            return True
        return False

    def reply(self, key, response):
        if self.view:
            args = json.dumps([key, response], ensure_ascii=True)
            self.view.evaluate_javascript("window.shadowReply(..." + args + ")", -1, None, None)

    def update_recording(self, state):
        if self.view:
            self.window.set_title("Recording · Shadow" if state["recording"] else "Shadow")
            self.view.evaluate_javascript("window.recordingChanged(" + json.dumps(state) + ")", -1, None, None)

    def on_message(self, _manager, result):
        if self.view.get_uri() != ORIGIN + "index.html":
            return
        try:
            raw = result.get_js_value().to_string()
            if len(raw) > 131_072:
                return
            message = json.loads(raw)
            key, operation = message["id"], message["op"]
            if type(key) is not int or not isinstance(operation, str):
                return
        except (TypeError, ValueError, KeyError):
            return

        if self.opening:
            self.reply(key, {"error":"Waiting for the original apps to open."})
            return
        if operation in {"taskList", "taskSave", "taskOpen", "taskForget"}:
            try:
                rec = self.recorder
                if rec.listener or rec.running or self.process or self.dialog:
                    raise TaskError("Finish the current operation first.")
                if operation == "taskSave":
                    self.library.save(describe(rec,message.get("name")))
                elif operation == "taskForget":
                    self.library.forget(message.get("key"))
                elif operation == "taskOpen":
                    def opened(error):
                        self.opening = False
                        self.reply(key, {"error":error} if error else {"value":rec.snapshot()})
                    self.opening = True
                    open_task(rec,self.library.load(message.get("key")),message.get("url",""),
                              message.get("automatic") is True,opened)
                    return
                self.reply(key, {"value":self.library.items()})
            except TaskError as error:
                self.opening = False
                self.reply(key, {"error":str(error)})
            except (GLib.Error, Unavailable, OSError, ValueError, RecursionError, AttributeError, TypeError):
                self.opening = False
                self.reply(key, {"error":"Could not access the private task or match its controls. Check the original apps."})
            return

        if operation == "explain":
            state = self.recorder.snapshot()
            if state["recording"] or state["running"] or not state["steps"] or self.inference:
                self.reply(key, {"value": None})
                return
            self.inference = self.executor.submit(infer, state["steps"])
            self.inference.add_done_callback(lambda task: GLib.idle_add(self.finish_inference, key, task))
            return
        url = message.get("url", "")
        if operation == "watch" and url != "" and not approved_url(url):
            self.reply(key, {"error": "Use an HTTPS page without credentials, query or fragment, or a local 127.0.0.1 page."})
            return
        controls = {"watch": lambda: self.recorder.start(url, message.get("chrome", False)), "watchStop": self.recorder.stop,
                    "watchDiscard": self.recorder.clear, "watchReplay": lambda: self.recorder.replay(message.get("inputs"), message.get("clicks"), message.get("rows")),
                    "watchCancel": self.recorder.cancel}
        if operation in controls:
            if self.dialog or self.process:
                self.reply(key, {"error": "Finish the current operation first."})
                return
            try:
                controls[operation]()
                state = self.recorder.snapshot()
                self.window.set_title("Recording · Shadow" if state["recording"] else "Shadow")
                self.reply(key, {"value": state})
            except (Unavailable, GLib.Error):
                self.reply(key, {"error": "Desktop accessibility is unavailable or the session is busy."})
            return
        if self.recorder.listener or self.recorder.running:
            self.reply(key, {"error": "Stop recording or replay first."})
            return
        if operation in {"chooseSource", "chooseDestination"}:
            self.choose_path(key, message.get("folder"), directory=operation == "chooseDestination")
        elif operation == "cancel":
            stopping = self.process_op == "run" and self.terminate_process()
            self.reply(key, {"value": stopping})
        elif operation in {"mediaObserve", "mediaSave", "mediaRun", "mediaForget", "sample", "list", "preview", "save", "run"}:
            self.start_backend(key, message)
        else:
            self.reply(key, {"error": "Unknown desktop operation."})

    def finish_inference(self, key, task):
        self.inference = None
        self.reply(key, {"value": None if task.exception() else task.result()})
        return GLib.SOURCE_REMOVE

    def choose_path(self, key, folder, directory=False):
        if self.dialog or self.process:
            self.reply(key, {"error": "Finish the current operation first."})
            return
        title = "Choose a destination folder" if directory else "Choose a source file"
        action = Gtk.FileChooserAction.SELECT_FOLDER if directory else Gtk.FileChooserAction.OPEN
        label = "Choose folder" if directory else "Choose file"
        dialog = Gtk.FileChooserNative.new(title, self.window, action, label, "Cancel")
        self.dialog = dialog
        dialog.set_local_only(True)
        dialog.set_create_folders(False)
        if isinstance(folder, str) and Path(folder).is_absolute():
            dialog.set_current_folder(folder)

        def selected(_dialog, response):
            path = dialog.get_filename() if response == Gtk.ResponseType.ACCEPT else None
            self.dialog = None
            dialog.destroy()
            self.reply(key, {"value": path if directory else file_selection(path)})
        dialog.connect("response", selected)
        dialog.show()

    def start_backend(self, key, message):
        if self.process or self.dialog:
            self.reply(key, {"error": "Finish the current operation first."})
            return
        arguments = [self.backend]
        if self.data_dir:
            arguments += ["-data-dir", self.data_dir]
        payload = dict(message)
        del payload["id"]
        try:
            process = subprocess.Popen(
                arguments, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
            )
        except OSError:
            self.reply(key, {"error": "Shadow could not start its local runtime."})
            return
        self.process = process
        self.process_op = payload["op"]

        def collect():
            response, _ = process.communicate(json.dumps(payload).encode("utf-8"))
            if process.returncode != 0 or not response:
                return {"error": "The local runtime stopped. Inspect the folder before retrying."}
            return json.loads(response)
        task = self.executor.submit(collect)
        task.add_done_callback(lambda result: GLib.idle_add(self.finish_backend, key, result))

    def finish_backend(self, key, task):
        self.process = self.process_op = None
        try:
            response = task.result()
        except (OSError, ValueError):
            response = {"error": "Shadow could not read the local runtime response."}
        self.reply(key, response)
        return GLib.SOURCE_REMOVE

    def terminate_process(self):
        if not self.process or self.process.poll() is not None:
            return False
        self.process.terminate()
        return True

    def do_shutdown(self):
        self.view = None
        self.recorder.clear()
        if self.terminate_process():
            try:
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
        self.executor.shutdown(wait=True)
        Gtk.Application.do_shutdown(self)


def file_selection(path):
    if not path:
        return None
    chosen = Path(path)
    return {"folder": str(chosen.parent), "source": chosen.name}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--backend", default=str(DIR / "shadow-backend"))
    parser.add_argument("--data-dir")
    args = parser.parse_args()
    sys.exit(Shadow(args.backend, args.data_dir).run([sys.argv[0]]))
