"""Private, versioned demonstration recipes. No live references or input values."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import time
import tempfile
from urllib.parse import urlsplit

from recorder import Atspi, Step, FIELDS, ROLES, LIMIT, Unavailable, inspect
from chrometab import ChromeTab
from gi.repository import Gio, GLib
from websession import WebStep, WebSession, approved_url


class TaskError(Exception):
    pass


def fingerprint(url):
    return hashlib.sha256(url.encode()).hexdigest()


def executable(pid):
    return os.readlink(f"/proc/{pid}/exe")


def valid_label(value, limit=100):
    return isinstance(value, str) and value.isprintable() and value.strip() and len(value) <= limit


def validate(plan):
    bad = TaskError("This task is invalid or requires a newer Shadow version.")
    fields = {"version","name","pages","steps"}
    if isinstance(plan,dict) and plan.get("version") == 3:
        fields.add("navigationKey")
        if not isinstance(plan.get("navigationKey"),str) or not re.fullmatch("[a-f0-9]{64}",plan["navigationKey"]):
            raise bad
    if (not isinstance(plan, dict) or set(plan) != fields
            or type(plan["version"]) is not int or plan["version"] not in (1,2,3) or not valid_label(plan["name"], 64)
            or not isinstance(plan["steps"], list) or not 1 <= len(plan["steps"]) <= LIMIT
            or not isinstance(plan["pages"], list) or len(plan["pages"]) > (4 if plan["version"] >= 2 else 1)):
        raise bad
    for page in plan["pages"]:
        if (not isinstance(page, dict) or set(page) != {"origin","digest"}
                or not approved_url(page["origin"]) or urlsplit(page["origin"]).path
                or not isinstance(page["digest"], str) or not re.fullmatch("[a-f0-9]{64}",page["digest"])):
            raise bad
    roles = {"fill":FIELDS,"toggle":ROLES,"candidate":(Atspi.Role.PUSH_BUTTON,)}
    for s in plan["steps"]:
        if (not isinstance(s, dict) or not valid_label(s.get("label"))
                or type(s.get("checked")) is not bool or not isinstance(s.get("kind"), str)):
            raise bad
        base = {"kind","checked","label"}
        if "page" in s:
            if (set(s) != base | {"page"} or s["kind"] not in ("press","toggle","fill")
                    or type(s["page"]) is not int or not 0 <= s["page"] < len(plan["pages"])):
                raise bad
        elif (set(s) != base | {"app","exe","role"} or not valid_label(s["app"])
              or not valid_label(s["exe"],4096) or not s["exe"].startswith("/")
              or type(s["role"]) is not int or s["role"] not in roles.get(s["kind"],())):
            raise bad
    if plan["version"] >= 2 and (not plan["pages"] or
            {s["page"] for s in plan["steps"] if "page" in s} != set(range(len(plan["pages"])))):
        raise bad
    return plan


def describe(rec, name):
    if rec.listener or rec.running or not rec.steps:
        raise TaskError("Stop a demonstration before saving.")
    pages, steps = [], []
    chrome = isinstance(rec.web,ChromeTab)
    slots = sorted({s.node[0] for s in rec.steps if isinstance(s,WebStep) and chrome})
    if slots:
        if rec.web.waiting:
            raise TaskError("Reconnect all saved tabs first.")
        pages = [rec.web.pages[i] for i in slots]
    for step in rec.steps:
        data = step.public()
        item = {key:data[key] for key in ("kind","label","checked")}
        if isinstance(step, WebStep):
            if chrome:
                item["page"] = slots.index(step.node[0])
                steps.append(item)
                continue
            if not pages:
                url = rec.web.url
                parsed = urlsplit(url)
                pages.append(dict(origin=f"{parsed.scheme}://{parsed.netloc}",digest=fingerprint(url)))
            item["page"] = 0
        else:
            step.read()
            item.update(app=data["app"],role=int(step.identity[2]),exe=executable(step.identity[0]))
        steps.append(item)
    if slots:
        keys = {rec.web.keys[i] for i in slots}
        if len(keys) == 1 and None not in keys:
            return validate(dict(version=3,navigationKey=keys.pop(),name=name,pages=pages,steps=steps))
    return validate(dict(version=2 if slots else 1,name=name,pages=pages,steps=steps))


class Library:
    def __init__(self, workspace):
        self.directory = Path(workspace) / "demonstrations"

    def path(self, key):
        if not isinstance(key, str) or not re.fullmatch("[0-9a-f]{32}",key):
            raise TaskError("Unknown task.")
        for path in (self.directory.parent,self.directory):
            path.mkdir(mode=0o700, parents=True, exist_ok=True)
            info = path.lstat()
            if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
                raise TaskError("Shadow needs a private workspace with mode 0700.")
        return self.directory / (key + ".json")

    def load(self, key):
        fd = os.open(self.path(key), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as file:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                    or info.st_mode & 0o077 or info.st_size > 262144):
                raise TaskError("Cannot open this task safely.")
            return validate(json.load(file))

    def items(self):
        if not self.directory.exists():
            return []
        result = []
        for file in self.directory.glob("*.json"):
            try:
                task = self.load(file.stem)
                result.append(dict(id=file.stem,chrome=task["version"] >= 2,
                                   automatic=task["version"] == 3,
                                   apps=sorted({s["app"] for s in task["steps"] if "app" in s}),name=task["name"],count=len(task["steps"]),
                                   origins=[page["origin"] for page in task["pages"]]))
            except (ValueError, OSError, TaskError, RecursionError):
                continue
        return sorted(result,key=lambda item:item["name"].casefold())

    def save(self, task):
        data = json.dumps(validate(task),ensure_ascii=False).encode()
        if len(data) > 262144:
            raise TaskError("This task exceeds the local size limit.")
        path = self.path(secrets.token_hex(16))
        with tempfile.NamedTemporaryFile(dir=self.directory) as file:
            file.write(data)
            file.flush()
            os.fsync(file.fileno())
            os.link(file.name,path)
        return path.stem

    def forget(self, key):
        self.path(key).unlink()


class MissingControls(TaskError):
    pass


def resolve_native(steps, running=None):
    wanted = {(s["exe"],s["app"],s["role"],s["label"]) for s in steps if "page" not in s}
    if not wanted:
        return {}
    Atspi.init()
    Atspi.set_timeout(450,1000)
    desktop = Atspi.get_desktop(0)
    matches = {}
    budget = 2500
    for index in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(index)
        if not app or app.get_process_id() == os.getpid():
            continue
        name = app.get_name()
        if not any(k[1] == name for k in wanted):
            continue
        exe = executable(app.get_process_id())
        if not any(k[:2] == (exe,name) for k in wanted):
            continue
        if running is not None:
            running.add(exe)
        stack = [app]
        while stack:
            node = stack.pop()
            budget -= 1
            if not node or budget < 0:
                raise Unavailable()
            role = node.get_role()
            if role in (Atspi.Role.DOCUMENT_WEB, Atspi.Role.DOCUMENT_FRAME,
                        Atspi.Role.PASSWORD_TEXT, Atspi.Role.EMBEDDED):
                continue
            if role in FIELDS + ROLES + (Atspi.Role.PUSH_BUTTON,):
                key = (exe,name,int(role),node.get_name())
                if key in wanted:
                    if key in matches:
                        raise TaskError("Multiple matching controls. Close duplicate windows and try again.")
                    identity, _ = inspect(node)
                    if identity[0] != app.get_process_id() or identity[3:5] != (name,key[3]):
                        raise Unavailable()
                    matches[key] = (node,identity)
            count = node.get_child_count()
            if count < 0 or count > budget - len(stack):
                raise Unavailable()
            stack.extend(node.get_child_at_index(i) for i in range(count))
    if matches.keys() != wanted:
        raise MissingControls("Open the original native apps with their controls visible, then try again.")
    return matches


def launch_chrome(address):
    return Gio.Subprocess.new(["/usr/bin/google-chrome",address], Gio.SubprocessFlags.NONE)


def checked_address(plan, url):
    if plan["pages"] and plan["version"] == 1:
        if not approved_url(url):
            raise TaskError("Enter the original trusted page URL before opening this task.")
        if not urlsplit(url).path:
            url += "/"
        if fingerprint(url) != plan["pages"][0]["digest"]:
            raise TaskError("The page does not match the saved task.")
    return url


def restore(rec, plan, url, matches=None, automatic=False):
    if rec.steps or rec.running or rec.listener:
        raise Unavailable()
    validate(plan)
    chrome = plan["version"] >= 2
    url = checked_address(plan,url)
    if matches is None:
        matches = resolve_native(plan["steps"])
    steps, bindings = [], [[] for _ in plan["pages"]]
    for item in plan["steps"]:
        if "page" in item:
            slot = item["page"]
            index = len(bindings[slot])
            target = (slot,index) if chrome else index
            app = f"Chrome {slot+1} · " + plan["pages"][slot]["origin"] if chrome else "Web · "+urlsplit(url).netloc
            steps.append(WebStep(target, app, item["kind"],item["label"],item["checked"]))
            bindings[slot].append({key:item[key] for key in ("kind","label","checked")})
        else:
            key = (item["exe"],item["app"],item["role"],item["label"])
            steps.append(Step(*matches[key],item["checked"],item["kind"]))
    rec.clear()
    if chrome:
        rec.web = ChromeTab(None,lambda:rec.update(rec.snapshot()),plan["pages"],bindings)
        if automatic and plan["version"] == 3:
            try:
                address = rec.web.invitation(plan["navigationKey"])
                process = launch_chrome(address)
                if process is not None:
                    rec.web.monitor(process)
            except GLib.Error:
                rec.clear()
                raise TaskError("Cannot start Google Chrome. Use manual connection.")
    elif bindings:
        rec.web = WebSession(url,None)
        rec.web.bindings = bindings[0]
        rec.web.window.set_title("Review · " + urlsplit(url).netloc)
    rec.steps = steps
    rec.result = "Loaded " + plan["name"] + ". Check the destinations and supply fresh inputs."


def system_launcher(exe):
    # The task never supplies a command, arguments, or desktop file.
    candidates = []
    for path in Path("/usr/share/applications").glob("*.desktop"):
        if path.is_symlink() or not path.is_file():
            continue
        try:
            app = Gio.DesktopAppInfo.new_from_filename(str(path))
        except (TypeError, GLib.Error):
            continue
        if not app or not app.should_show() or app.get_boolean("Terminal"):
            continue
        binary = app.get_executable()
        if not binary or "/" in binary and not binary.startswith("/"):
            continue
        installed = Path("/usr/bin") / binary
        if installed.is_file() and str(installed.resolve()) == exe:
            candidates.append(app)
    if len(candidates) != 1:
        raise TaskError("No unique system launcher. Open the original app and try again.")
    return candidates[0]


def open_task(rec, plan, url, automatic, done):
    """Launch once, then poll only for accessibility. No replay effects here."""
    if rec.listener or rec.running or rec.steps:
        raise TaskError("Discard the current demonstration first.")
    validate(plan)
    if not automatic:
        restore(rec,plan,url)
        done(None)
        return
    checked_address(plan,url)
    running = set()
    try:
        matches = resolve_native(plan["steps"],running)
    except MissingControls:
        missing = sorted({s["exe"] for s in plan["steps"] if "exe" in s} - running)
        launchers = [system_launcher(exe) for exe in missing]
        for app in launchers:
            if not app.launch([],None):
                raise TaskError("Could not launch the original application.")
    else:
        restore(rec,plan,url,matches,True)
        done(None)
        return

    deadline = time.monotonic() + 15
    def check():
        try:
            try:
                matches = resolve_native(plan["steps"])
            except (MissingControls, Unavailable, GLib.Error):
                if time.monotonic() < deadline:
                    return True
                raise TaskError("The apps opened but their controls are not ready. Check the windows and try again.")
            restore(rec,plan,url,matches,True)
        except TaskError as error:
            done(str(error))
        except (GLib.Error, Unavailable, OSError, ValueError, AttributeError, TypeError):
            done("Cannot identify the original controls. Check the opened apps.")
        else:
            done(None)
        return False
    GLib.timeout_add(350,check)
