"""One explicitly paired Chrome document per recording. No persistent listener."""
import json
import re
import secrets
from urllib.parse import urlsplit

import gi
gi.require_version("Soup", "3.0")
from gi.repository import GLib, Soup
from websession import approved_url, observation


class ChromeTab:
    def __init__(self, capture, update):
        self.capture = capture
        self.update = update
        self.peer = None
        self.host = ""
        self.pending = None
        self.serial = 0
        self.server = Soup.Server()
        self.server.add_websocket_handler("/pair", None, None, self.accept)
        self.server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY)
        port = self.server.get_uris()[0].get_port()
        self.client = secrets.token_urlsafe(16)
        self.proof = secrets.token_urlsafe(16)
        self.code = f"{port}.{self.client}.{self.proof}"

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
        try:
            data = json.loads(payload.get_data())
            if not isinstance(data, dict) or kind != Soup.WebsocketDataType.TEXT:
                raise ValueError()
            if peer != self.peer:
                if not self.code or not secrets.compare_digest(self.client, data["client"]):
                    raise ValueError()
                self.peer = peer
                self.code = self.client = ""
                peer.send_text(json.dumps({"proof": self.proof}))
                self.proof = ""
                self.server.disconnect()
                return
            if not self.host:
                origin = data["origin"]
                if not approved_url(origin) or urlsplit(origin).path:
                    raise ValueError()
                self.host = origin
                self.update()
            elif "step" in data and self.capture:
                step = observation(data["step"], "Chrome · " + self.host)
                if step:
                    self.capture(step)
            elif self.pending and data.get("serial") == self.serial:
                callback, self.pending = self.pending, None
                callback(data.get("status"))
        except (ValueError, KeyError, TypeError, RecursionError):
            peer.close(1008, "Rejected")

    def disconnected(self, peer):
        if peer != self.peer:
            return
        self.peer = None
        if self.pending:
            callback, self.pending = self.pending, None
            callback("failed")
        elif self.capture:
            self.update()

    def request(self, operation, args, callback):
        if not self.peer or not self.host or self.peer.get_state() != Soup.WebsocketState.OPEN:
            callback("failed")
            return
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
        self.capture = self.pending = None
        self.code = self.client = self.proof = ""
        self.server.disconnect()
        if self.peer and self.peer.get_state() == Soup.WebsocketState.OPEN:
            self.peer.close(1000, "Discarded")
        self.peer = None
