"""Exercise the queue without launching real apps or sending live actions."""
import json
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "desktop"))
from recorder import Recorder, WebStep


class Browser:
    def __init__(self, fail_at=None):
        self.checks = self.effects = 0
        self.fail_at = fail_at

    def request(self, op, args, callback):
        if op == "preflight":
            self.checks += 1
            callback("failed" if self.checks == self.fail_at else "true")
        else:
            self.effects += 1
            assert args == [0, f"sample-{self.effects}"]
            callback("changed")


def run(failure=None):
    pending = []
    rec = Recorder(lambda _: None)
    rec.steps = [WebStep(0, "Example", "fill", "Title", False)]
    rec.web = Browser(failure)
    def schedule(callback):
        pending.append(callback)
        return 1
    with patch("recorder.GLib.idle_add", schedule), patch("recorder.GLib.timeout_add", lambda ms, cb: schedule(cb)), \
            patch("recorder.GLib.timeout_add_seconds", return_value=2), patch("recorder.GLib.source_remove"):
        rec.replay(rows=[{"0":f"sample-{n}"} for n in range(1, 101)])
        while pending:
            pending.pop(0)()
        assert not rec.running and not rec.inputs and not rec.rows
        assert rec.completed == rec.web.effects == (failure-1 if failure else 100)
        assert rec.web.checks == (failure or 100)
        assert "sample-" not in json.dumps(rec.snapshot())
        if failure:
            assert f"Row {failure}" in rec.result
        print(rec.result)


run()
run(37)
