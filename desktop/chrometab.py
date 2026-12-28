"""Up to four explicitly paired Chrome documents per recording. No persistent listener."""
import hmac
import json
import re
import secrets
import weakref
from urllib.parse import urlsplit

import gi
gi.require_version("Soup", "3.0")
from gi.repository import GLib, Soup
from websession import approved_url, observation


class ChromeTab:
    def __init__(self, capture, update, expected=None, bindings=None):
        self.capture = capture
        self.update = update
        self.peer = None
        self.origins = []
        self.pages = []
        self.keys = []
        self.automatic = False
        self.arrived = False
        self.launch_error = ""
        self.navigation_key = None
        self.expected = expected
        self.bindings = bindings
        self.deadline = None
        self.pending = None
        self.serial = 0
        self.server = Soup.Server()
        self.server.add_websocket_handler("/pair", None, None, self.accept)
        self.server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY)
        self.port = port = self.server.get_uris()[0].get_port()
        self.client = secrets.token_urlsafe(16)
        self.proof = secrets.token_urlsafe(16)
        self.code = f"{port}.{self.client}.{self.proof}"

        if expected:
            self.deadline = GLib.timeout_add_seconds(120,self.expire_pairing)

    def invitation(self, key):
        # The browser command line and history only see a public, per-run nonce.
        nonce = secrets.token_hex(16)
        def sign(role):
            return hmac.digest(key.encode(), f"{role}:{self.port}:{nonce}".encode(), "sha256").hex()
        self.automatic = True
        self.navigation_key = key
        self.client, self.proof = sign("client"), sign("server")
        self.code = "automatic"
        path = "/shadow-launch/" + nonce
        def welcome(server, message, request_path, *_):
            if request_path != path:
                message.set_status(404,None)
                return
            if not self.arrived:
                self.arrived = True
                self.update()
            message.get_response_headers().replace("Cache-Control","no-store")
            message.get_response_headers().replace("Referrer-Policy","no-referrer")
            message.set_status(200,None)
            message.set_response("text/plain",Soup.MemoryUse.COPY,
                                 b"Opening your Shadow task. If nothing opens, check the extension and site access in this Chrome profile.")
        self.server.add_handler(path,welcome)
        GLib.source_remove(self.deadline)
        self.deadline = GLib.timeout_add_seconds(40,self.expire_pairing)
        return f"http://127.0.0.1:{self.port}{path}"

    def monitor(self, process):
        # Chrome may exit successfully after handing off to an existing browser.
        # A long-lived child must not retain the recipe or recorder.
        session = weakref.ref(self)

        def finished(child, result):
            try:
                child.wait_check_finish(result)
            except GLib.Error:
                tab = session()
                if tab and tab.code and not tab.arrived:
                    tab.launch_error = "Chrome could not start. Check the desktop session and reopen the task."
                    tab.close()
                    tab.update()

        process.wait_check_async(None, finished)

    def progress(self):
        if self.launch_error:
            return self.launch_error
        if not self.code and not self.peer:
            if self.pages == self.expected:
                return "Chrome disconnected. Discard and reopen the task."
            if not self.arrived:
                return "Chrome did not open the launch page. Finish browser setup and reopen the task."
            return "Connection failed. Check the Chrome profile, extension and site access, or connect manually."
        if not self.arrived:
            return "Starting Chrome…"
        if not self.peer:
            return "Waiting for the Shadow extension in Chrome…"
        return f"Opening Chrome tabs · {len(self.pages)} of {len(self.expected)} connected"

    @property
    def waiting(self):
        return bool(self.expected and (not self.peer or self.pages != self.expected))

    def expire_pairing(self):
        self.deadline = None
        if self.waiting:
            self.close()
            self.update()
        return False

    @property
    def host(self):
        return ", ".join(f"Tab {i+1} · {origin}" for i, origin in enumerate(self.origins))

    def accept(self, server, request, path, peer, *_):
        if (path != "/pair" or not self.code or
                not re.fullmatch(r"chrome-extension://[a-p]{32}", peer.get_origin() or "")):
            peer.close(1008, "Unavailable")
            return
        peer.set_max_incoming_payload_size(2048)
        peer.connect("message", self.message)
        peer.connect("closed", self.disconnected)
        GLib.timeout_add_seconds(4, self.expire, peer)

    def expire(self, peer):
        if peer != self.peer and peer.get_state() == Soup.WebsocketState.OPEN:
            peer.close(1008, "Expired")
        return False

    def message(self, peer, kind, payload):
        if peer.get_state() != Soup.WebsocketState.OPEN:
            return
        try:
            data = json.loads(payload.get_data())
            if not isinstance(data, dict) or kind != Soup.WebsocketDataType.TEXT:
                raise ValueError()
            if peer != self.peer:
                if data.get("protocol") != 3 or not self.code or not secrets.compare_digest(self.client, data["client"]):
                    raise ValueError()
                self.peer = peer
                self.code = self.client = ""
                peer.send_text(json.dumps({"proof": self.proof, "protocol": 3, "expected": self.expected}))
                self.proof = ""
                self.server.disconnect()
                return
            slot = data.get("slot")
            if "origin" in data and (self.capture or self.expected):
                if type(slot) is not int or slot != len(self.origins) or slot >= 4:
                    raise ValueError()
                origin = data["origin"]
                if not approved_url(origin) or urlsplit(origin).path:
                    raise ValueError()
                digest = data.get("digest")
                if not isinstance(digest,str) or not re.fullmatch("[0-9a-f]{64}",digest):
                    raise ValueError()
                page = dict(origin=origin,digest=digest)
                if self.expected and (slot >= len(self.expected) or page != self.expected[slot]):
                    raise ValueError()
                key = data.get("navigationKey")
                if key is not None and (not isinstance(key,str) or not re.fullmatch("[a-f0-9]{64}",key)):
                    raise ValueError()
                self.keys.append(self.navigation_key or key)
                self.pages.append(page)
                self.origins.append(origin)
                self.update()
            elif "step" in data and self.capture:
                if type(slot) is not int or not 0 <= slot < len(self.origins):
                    raise ValueError()
                step = observation(data["step"], f"Chrome {slot+1} · {self.origins[slot]}")
                if step:
                    step.node = (slot, step.node)
                    self.capture(step)
            elif self.pending and data.get("serial") == self.serial:
                callback, self.pending = self.pending, None
                callback(data.get("status"))
        except (ValueError, KeyError, TypeError, RecursionError):
            if peer.get_state() == Soup.WebsocketState.OPEN:
                peer.close(1008, "Rejected")

    def disconnected(self, peer):
        if peer != self.peer:
            return
        self.peer = None
        if self.pending:
            callback, self.pending = self.pending, None
            callback("failed")
        elif self.capture or self.expected:
            self.update()

    def request(self, operation, args, callback):
        if self.waiting or not self.peer or not self.host or self.peer.get_state() != Soup.WebsocketState.OPEN:
            callback("failed")
            return
        if self.bindings and operation == "preflight":
            args = [*args,self.bindings]
        self.serial += 1
        self.pending = callback
        self.peer.send_text(json.dumps(dict(serial=self.serial, operation=operation, args=args)))

    def stop(self):
        self.capture = None
        if self.host:
            self.request("stopCapture", [], lambda _: None)
        else:
            self.close()

    def close(self):
        if self.deadline:
            GLib.source_remove(self.deadline)
            self.deadline = None
        self.capture = self.pending = None
        self.code = self.client = self.proof = ""
        self.server.disconnect()
        if self.peer and self.peer.get_state() == Soup.WebsocketState.OPEN:
            self.peer.close(1000, "Discarded")
        self.peer = None
