"""Session-only desktop demonstrations. No key, text, pointer or screen listeners."""
import os
from dataclasses import dataclass

import gi
gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib

EVENT = "object:state-changed:checked"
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

    def read(self):
        identity, value = inspect(self.node)
        if identity != self.identity:
            raise Unavailable()
        return value

    def public(self):
        return dict(app=self.identity[3], label=self.identity[4], checked=self.checked)


class Recorder:
    def __init__(self, update):
        self.update = update
        self.listener = None
        self.timer = None
        self.steps = []
        self.journal = []
        self.skipped = 0
        self.running = False
        self.result = ""

    def snapshot(self):
        return dict(recording=bool(self.listener), running=self.running, skipped=self.skipped,
                    steps=[step.public() for step in self.steps], result=self.result)

    def start(self):
        if self.listener or self.running or self.steps:
            raise Unavailable()
        Atspi.init()
        Atspi.set_timeout(450, 1000)
        listener = Atspi.EventListener.new(self.changed)
        if not listener.register(EVENT):
            raise Unavailable()
        self.listener = listener
        self.result = ""
        self.skipped = 0
        self.timer = GLib.timeout_add_seconds(120, self.expire)

    def changed(self, event, *_):
        if not self.listener:
            return
        node = event.source
        try:
            if node.get_process_id() == os.getpid() or node.get_role() not in ROLES:
                return
            identity, _ = inspect(node)
            if not self.listener:
                return
            desired = bool(event.detail1)
            if self.steps and self.steps[-1].node == node and self.steps[-1].checked == desired:
                return
            self.steps.append(Step(node, identity, desired))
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
        if listener:
            listener.deregister(EVENT)
        self.result = reason or ("Review the captured changes." if self.steps else
                                 "No supported controls changed. Nothing will replay.")

    def clear(self):
        self.stop()
        self.running = False
        self.steps.clear()
        self.journal.clear()
        self.result = ""
        self.skipped = 0

    def replay(self):
        if self.listener or self.running or not self.steps:
            raise Unavailable()
        self.journal.clear()
        self.running = True
        self.result = "Checking the original controls…"
        self.timer = GLib.idle_add(self.advance)

    def finish(self, message):
        self.running = False
        self.result = message
        self.update(self.snapshot())

    def cancel(self):
        if self.running:
            if self.timer:
                GLib.source_remove(self.timer)
                self.timer = None
            self.finish("Stopped. Previously applied changes may remain.")

    def advance(self):
        self.timer = None
        if not self.running:
            return False
        try:
            if not self.journal:
                for step in self.steps:
                    step.read()
            i = len(self.journal)
            if i == len(self.steps):
                count = self.journal.count("changed")
                self.finish(f"Verified {i} steps. Changed {count}, already matched {i-count}.")
                return False
            step = self.steps[i]
            if step.read() == step.checked:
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
            if self.steps[i].read() == self.steps[i].checked:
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
