"""Session-only desktop demonstrations. Observe control metadata, never key events or text payloads."""
import os
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from chrometab import ChromeTab
from websession import WebSession, WebStep, approved_url

import gi
gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib

CHECK = "object:state-changed:checked"
FOCUS = "object:state-changed:focused"
EDIT = "object:text-changed"
EVENTS = (CHECK, FOCUS, EDIT)
FIELDS = (Atspi.Role.ENTRY, Atspi.Role.TEXT)
PRIVATE = re.compile(r"password|passcode|secret|token|pin\b|otp|credential|verification code|card|account|private key|cvv|api key", re.I)
ROLES = (Atspi.Role.CHECK_BOX, Atspi.Role.TOGGLE_BUTTON)
LIMIT = 32


class Unavailable(Exception):
    pass


def frame_of(node):
    for _ in range(24):
        if not node:
            break
        role = node.get_role()
        if role in (Atspi.Role.DOCUMENT_WEB, Atspi.Role.DOCUMENT_FRAME,
                    Atspi.Role.PASSWORD_TEXT, Atspi.Role.EMBEDDED):
            break
        if role in (Atspi.Role.FRAME, Atspi.Role.DIALOG):
            return node
        node = node.get_parent()
    raise Unavailable()


def inspect(node):
    node.clear_cache()
    states = node.get_state_set()
    if not all(states.contains(s) for s in (Atspi.StateType.SHOWING, Atspi.StateType.ENABLED)):
        raise Unavailable()
    if states.contains(Atspi.StateType.INDETERMINATE) or states.contains(Atspi.StateType.DEFUNCT):
        raise Unavailable()
    window = frame_of(node)
    name = node.get_name()
    app = node.get_application().get_name()
    for label in (name, app):
        if not label or not label.strip() or len(label) > 100 or not label.isprintable():
            raise Unavailable()
    if node.get_role() in FIELDS:
        if (PRIVATE.search(name) or not states.contains(Atspi.StateType.EDITABLE)
                or not states.contains(Atspi.StateType.SINGLE_LINE) or not node.get_editable_text_iface()):
            raise Unavailable()
        return (node.get_process_id(), window, node.get_role(), app, name, None), None
    if not node.get_action_iface():
        raise Unavailable()
    actions = [i for i in range(node.get_n_actions())
               if node.get_action_name(i).lower() in ("click", "toggle", "press")]
    if len(actions) != 1:
        raise Unavailable()
    return (node.get_process_id(), window, node.get_role(), app, name, actions[0]), states.contains(Atspi.StateType.CHECKED)


@dataclass
class Step:
    node: object
    identity: tuple
    checked: bool
    kind: str = "toggle"

    def read(self):
        identity, value = inspect(self.node)
        if identity != self.identity:
            raise Unavailable()
        return value

    def public(self):
        return dict(kind=self.kind, app=self.identity[3], label=self.identity[4], checked=self.checked)


class Recorder:
    def __init__(self, update):
        self.web = None
        self.update = update
        self.listener = None
        self.timer = None
        self.steps = []
        self.journal = []
        self.inputs = {}
        self.rows = []
        self.completed = 0
        self.total = 0
        self.sent = 0
        self.skipped = 0
        self.running = False
        self.result = ""

    def snapshot(self):
        tab = self.web if isinstance(self.web, ChromeTab) else None
        pairing = ""
        if tab and tab.waiting:
            if not tab.code and not tab.peer:
                pairing = ("Automatic opening failed. Check the Chrome profile and site access, or discard and connect manually."
                           if tab.automatic else "Pairing ended. Discard and reopen the saved task.")
            elif tab.automatic:
                pairing = f"Opening Chrome tabs · {len(tab.pages)} of {len(tab.expected)} connected"
            elif len(tab.pages) < len(tab.expected):
                pairing = f"Reconnect tab {len(tab.pages)+1} of {len(tab.expected)} · " + tab.expected[len(tab.pages)]["origin"]
        return dict(pairing=pairing,pairCode=tab.code if tab and not tab.automatic else "", chromeHost=tab.host if tab and tab.peer else "",
                    completed=self.completed, total=self.total,
                    recording=bool(self.listener), running=self.running, skipped=self.skipped,
                    steps=[step.public() for step in self.steps], result=self.result)

    def start(self, url="", chrome=False):
        if self.listener or self.running or self.steps:
            raise Unavailable()
        if type(chrome) is not bool or (url and (chrome or not approved_url(url))):
            raise Unavailable()
        if self.web:
            self.web.close()
            self.web = None
        Atspi.init()
        Atspi.set_timeout(450, 1000)
        listener = Atspi.EventListener.new(self.changed)
        registered = []
        try:
            for key in EVENTS:
                if not listener.register(key):
                    raise Unavailable()
                registered.append(key)
        except (GLib.Error, Unavailable):
            for key in registered:
                listener.deregister(key)
            raise
        self.listener = listener
        self.result = ""
        self.skipped = 0
        self.timer = GLib.timeout_add_seconds(120, self.expire)

        try:
            if chrome:
                self.web = ChromeTab(self.web_changed, lambda: self.update(self.snapshot()))
            elif url:
                if not urlsplit(url).path:
                    url += "/"
                self.web = WebSession(url, self.web_changed)
        except GLib.Error:
            self.stop()
            raise

    def web_changed(self, step):
        if not self.listener:
            return
        if (self.steps and isinstance(self.steps[-1], WebStep)
                and step.kind == "fill" and self.steps[-1] == step):
            return
        self.steps.append(step)
        if len(self.steps) >= LIMIT:
            self.stop("Reached the 32-step limit.")
        self.update(self.snapshot())

    def changed(self, event, *_):
        if not self.listener:
            return
        node = event.source
        try:
            role = node.get_role()
            if node.get_process_id() == os.getpid():
                return
            if event.type.startswith(EDIT) and role in FIELDS:
                kind = "fill"
            elif event.type == FOCUS and event.detail1 and role == Atspi.Role.PUSH_BUTTON:
                # Focus can come from Tab, window activation or a click. Never assume it was clicked.
                kind = "candidate"
            elif event.type == CHECK and role in ROLES:
                kind = "toggle"
            else:
                return
            if kind != "toggle" and self.steps and self.steps[-1].node == node:
                return
            identity, _ = inspect(node)
            if not self.listener:
                return
            desired = kind == "toggle" and bool(event.detail1)
            if self.steps and self.steps[-1].node == node and self.steps[-1].checked == desired:
                return
            self.steps.append(Step(node, identity, desired, kind))
        except (GLib.Error, Unavailable, AttributeError, TypeError):
            self.skipped += 1
        if len(self.steps) >= LIMIT:
            self.stop("Reached the 32-step limit.")
        self.update(self.snapshot())

    def expire(self):
        self.timer = None
        self.stop("Recording stopped after two minutes.")
        self.update(self.snapshot())
        return False

    def stop(self, reason=""):
        listener, self.listener = self.listener, None
        if self.timer:
            GLib.source_remove(self.timer)
            self.timer = None
        if listener and self.web:
            if isinstance(self.web, ChromeTab) and not any(isinstance(s, WebStep) for s in self.steps):
                self.web.close()
                reason = reason or "No Chrome actions captured. Only listed native steps can replay."
            else:
                self.web.stop()
        if listener:
            for key in EVENTS:
                listener.deregister(key)
        self.result = reason or ("Review the captured changes." if self.steps else
                                 "No supported controls changed. Nothing will replay.")

    def clear(self):
        self.cancel()
        self.stop()
        if self.web:
            self.web.close()
            self.web = None
        self.running = False
        self.inputs.clear()
        self.rows.clear()
        self.completed = self.total = self.sent = 0
        self.steps.clear()
        self.journal.clear()
        self.result = ""
        self.skipped = 0

    def replay(self, inputs=None, clicks=None, rows=None):
        if self.listener or self.running or not self.steps:
            raise Unavailable()
        if inputs is None:
            inputs = {}
        if clicks is None:
            clicks = []
        required = {str(i) for i, step in enumerate(self.steps) if step.kind == "fill"}
        candidates = {i for i, step in enumerate(self.steps) if step.kind == "candidate"}
        if rows is None:
            rows = [inputs]
        elif (not required or inputs or not isinstance(rows, list) or not 2 <= len(rows) <= 100
              or len(rows) * len(self.steps) > 1000):
            raise Unavailable()
        # Validate the entire queue before dispatching even the first row.
        for row in rows:
            if (not isinstance(row, dict) or set(row) != required or
                    any(not isinstance(v, str) or not v.isprintable() or not v.strip()
                        or len(v) > 512 for v in row.values())):
                raise Unavailable()
        if (not isinstance(clicks, list) or any(type(i) is not int or i not in candidates for i in clicks)
                or (not clicks and len(candidates) == len(self.steps))):
            raise Unavailable()
        self.rows = [row.copy() for row in reversed(rows)]
        self.total = len(rows)
        self.completed = self.sent = 0
        self.clicks = set(clicks)
        self.running = True
        self.begin_row()

    def begin_row(self):
        self.inputs.clear()
        self.inputs = self.rows.pop()
        self.journal.clear()
        self.result = "Checking the original controls…"
        web_ids = [s.node for s in self.steps if isinstance(s, WebStep)]
        if web_ids:
            self.request_web("preflight", [web_ids])
        else:
            self.timer = GLib.idle_add(self.advance)

    def request_web(self, operation, args, index=None):
        # Late responses from cancelled runs must never advance a new run.
        ticket = self.ticket = object()

        def completed(status):
            if not self.running or ticket is not self.ticket:
                return
            self.ticket = None
            if self.timer:
                GLib.source_remove(self.timer)
                self.timer = None
            if index is None and status == "true":
                self.timer = GLib.idle_add(self.advance)
            elif index is not None and status in ("matched", "changed", "sent"):
                self.journal[index] = status
                self.timer = GLib.timeout_add(150, self.advance)
            else:
                self.finish("Stopped. Check the original web page before retrying.")

        def expired():
            self.timer = None
            completed("failed")
            return False

        self.timer = GLib.timeout_add_seconds(5, expired)
        self.web.request(operation, args, completed)

    def finish(self, message):
        self.ticket = None
        self.rows.clear()
        if self.total > 1 and self.completed < self.total:
            message = f"Completed {self.completed} of {self.total}. Row {self.completed+1} may be incomplete. " + message
        self.inputs.clear()
        self.running = False
        self.result = message
        self.update(self.snapshot())

    def cancel(self):
        if self.running:
            if self.timer:
                GLib.source_remove(self.timer)
                self.timer = None
            self.finish("Stopped. Previously applied changes may remain.")

    def selected(self, i):
        return self.steps[i].kind != "candidate" or i in self.clicks

    def advance(self):
        self.timer = None
        if not self.running:
            return False
        try:
            if (isinstance(self.web, ChromeTab) and not self.web.peer
                    and any(isinstance(s, WebStep) for s in self.steps)):
                raise Unavailable()
            if not self.journal:
                for n, step in enumerate(self.steps):
                    if self.selected(n) and not isinstance(step, WebStep):
                        step.read()
            i = len(self.journal)
            if i == len(self.steps):
                count = self.journal.count("changed")
                matched = self.journal.count("matched")
                sent = self.journal.count("sent")
                self.sent += sent
                self.completed += 1
                if self.rows:
                    self.begin_row()
                    self.update(self.snapshot())
                    return False
                skipped = self.journal.count("skipped")
                message = f"Changed {count}, already matched {matched}."
                if self.total > 1:
                    message = f"Completed {self.completed} of {self.total} rows."
                    skipped *= self.total
                if self.sent:
                    message += f" Sent {self.sent} button actions. Check their results in the app."
                if skipped:
                    message += f" Left out {skipped} unconfirmed buttons."
                self.finish(message)
                return False
            step = self.steps[i]
            if not self.selected(i):
                self.journal.append("skipped")
                self.timer = GLib.idle_add(self.advance)
                return False
            if isinstance(step, WebStep):
                self.journal.append("pending")
                self.result = f"Replaying web step {i+1} of {len(self.steps)}…"
                self.update(self.snapshot())
                self.request_web("applyStep", [step.node, self.inputs.get(str(i))], i)
                return False
            current = step.read()
            if step.kind == "candidate":
                self.journal.append("pending")
                if not step.node.do_action(step.identity[-1]):
                    raise Unavailable()
                self.journal[i] = "sent"
                self.timer = GLib.timeout_add(250, self.advance)
            elif step.kind == "fill":
                self.journal.append("pending")
                if not step.node.set_text_contents(self.inputs[str(i)]):
                    raise Unavailable()
                self.timer = GLib.timeout_add(100, self.verify, i, 10)
            elif current == step.checked:
                self.journal.append("matched")
                self.timer = GLib.timeout_add(100, self.advance)
            else:
                self.journal.append("pending")
                if not step.node.do_action(step.identity[-1]):
                    raise Unavailable()
                self.timer = GLib.timeout_add(100, self.verify, i, 10)
            self.result = f"Replaying step {i+1} of {len(self.steps)}…"
            self.update(self.snapshot())
        except (GLib.Error, Unavailable, AttributeError, TypeError):
            self.finish("Stopped. A control moved, closed or could not be operated. Inspect the app before retrying.")
        return False

    def verify(self, i, remaining):
        self.timer = None
        if not self.running:
            return False
        try:
            step = self.steps[i]
            current = step.read()
            if step.kind == "fill":
                value = self.inputs[str(i)]
                matched = step.node.get_character_count() == len(value) and Atspi.Text.get_text(step.node, 0, len(value)) == value
            else:
                matched = current == step.checked
            if matched:
                self.journal[i] = "changed"
                self.timer = GLib.timeout_add(100, self.advance)
                return False
            if remaining:
                self.timer = GLib.timeout_add(100, self.verify, i, remaining-1)
                return False
        except (GLib.Error, Unavailable, AttributeError, TypeError):
            pass
        self.finish(f"Step {i+1} could not be verified. Check the app before retrying.")
        return False
