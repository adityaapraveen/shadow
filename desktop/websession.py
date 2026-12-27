"""Ephemeral, single-document web participant in a desktop demonstration."""
from dataclasses import dataclass
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2 as Web

WORLD = "shadow-recording"
SCRIPT = Path(__file__).with_name("page.js").read_text()


def approved_url(url):
    if not isinstance(url, str) or len(url) > 1024 or not re.fullmatch(
            r"https?://[a-zA-Z0-9.-]+(:[0-9]{1,5})?(/[a-zA-Z0-9._~/-]*)?", url):
        return False
    parts = urlsplit(url)
    try:
        return (parts.port != 0 and (parts.scheme == "https" or parts.hostname == "127.0.0.1")
                and ".." not in parts.path.split("/") and "." not in parts.path.split("/"))
    except ValueError:
        return False


@dataclass
class WebStep:
    node: int | tuple[int, int]
    app: str
    kind: str
    label: str
    checked: bool

    def public(self):
        return dict(app=self.app, kind=self.kind, label=self.label, checked=self.checked, web=True)


def observation(data, app):
    if not isinstance(data, dict):
        return None
    index, label, kind = data.get("id"), data.get("label"), data.get("kind")
    if (type(index) is int and 0 <= index < 32 and isinstance(label, str)
            and label.isprintable() and 0 < len(label) <= 100
            and kind in ("press", "fill", "toggle") and type(data.get("checked", False)) is bool):
        return WebStep(index, app, kind, label, data.get("checked", False))


class WebSession:
    def __init__(self, url, capture):
        self.bindings = None
        self.url = url
        self.capture = capture
        self.window = Gtk.Window(title="Recording · " + urlsplit(url).netloc)
        self.window.set_default_size(960, 700)
        self.window.connect("destroy", self.closed)
        manager = Web.UserContentManager()
        manager.register_script_message_handler_in_world("observed", WORLD)
        manager.connect("script-message-received::observed", self.observed)
        manager.add_script(Web.UserScript.new_for_world(
            SCRIPT + ("\nstopCapture();" if capture is None else ""), Web.UserContentInjectedFrames.TOP_FRAME, Web.UserScriptInjectionTime.START,
            WORLD, None, None))
        self.view = Web.WebView(web_context=Web.WebContext.new_ephemeral(), user_content_manager=manager)
        self.view.connect("decide-policy", self.policy)
        self.view.connect("load-changed", self.loaded)
        self.view.connect("run-file-chooser", self.block_file)
        self.view.connect("permission-request", self.deny)
        self.view.connect("context-menu", lambda *_: True)
        self.view.get_settings().set_javascript_can_open_windows_automatically(False)
        self.window.add(self.view)
        self.window.show_all()
        self.committed = False
        self.view.load_uri(url)

    def closed(self, *_):
        self.view = self.capture = self.window = None

    def close(self):
        if self.window:
            self.window.destroy()

    @staticmethod
    def block_file(_view, request):
        request.cancel()
        return True

    @staticmethod
    def deny(_view, request):
        request.deny()
        return True

    def policy(self, view, decision, kind):
        if kind == Web.PolicyDecisionType.RESPONSE:
            response = decision.get_response()
            headers = response.get_http_headers()
            if (response.get_uri() == self.url and decision.is_mime_type_supported()
                    and headers and not headers.get_one("Content-Disposition")):
                return False
        elif kind == Web.PolicyDecisionType.NAVIGATION_ACTION and not self.committed:
            if decision.get_navigation_action().get_request().get_uri() == self.url:
                return False
        decision.ignore()
        return True

    def loaded(self, view, event):
        if event == Web.LoadEvent.COMMITTED:
            if self.committed or view.get_uri() != self.url:
                self.close()
            self.committed = True

    def observed(self, manager, result):
        if not self.capture or not self.view or self.view.get_uri() != self.url:
            return
        raw = result.get_js_value().to_string()
        if len(raw) > 1024:
            return
        try:
            step = observation(json.loads(raw), "Web · " + urlsplit(self.url).netloc)
            if step:
                self.capture(step)
        except ValueError:
            return

    def request(self, operation, args, callback):
        if operation == "preflight" and self.bindings:
            args = [*args,self.bindings]
        arguments = ",".join(json.dumps(value) for value in args)
        self.evaluate(f"{operation}({arguments})", callback)

    def stop(self):
        self.capture = None
        if self.window:
            self.window.set_title("Review · " + urlsplit(self.url).netloc)
            self.evaluate("stopCapture()", lambda _: None)

    def evaluate(self, script, callback):
        if not self.view or self.view.get_uri() != self.url:
            callback("failed")
            return

        def done(view, result, *_):
            try:
                value = view.evaluate_javascript_finish(result).to_string()
            except GLib.Error:
                value = "failed"
            callback(value if view == self.view and view.get_uri() == self.url else "failed")

        self.view.evaluate_javascript(script, -1, WORLD, None, None, done, None)
