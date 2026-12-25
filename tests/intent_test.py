import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "desktop"))
import intent

STEPS = [
    dict(app="Canvas", kind="toggle", label="Show grid", checked=True),
    dict(app="Canvas", kind="toggle", label="Snap to grid", checked=True),
    dict(app="Canvas", kind="fill", label="Grid spacing", text="secret", value="private"),
    dict(app="Canvas", kind="candidate", label="Preview"),
]


class TestIntent(unittest.TestCase):
    def test_metadata_only(self):
        data = intent.payload(STEPS)
        encoded = data["messages"][1]["content"]
        self.assertNotIn("secret", encoded)
        self.assertNotIn("private", encoded)
        self.assertEqual(json.loads(encoded)[-1], ["Canvas","focus only","Preview"])
        self.assertEqual(len(json.loads(encoded)), len(STEPS))

    def test_output_contract(self):
        def answer(obj):
            return intent.parse_goal(json.dumps({"done":True, "message":{"content":json.dumps(obj)}}))
        self.assertEqual(answer({"goal":"Configure grid"}), "Configure grid")
        for invalid in ({"goal":"Unclear"}, {"goal":"hello", "action":"click"},
                        {"goal":"<b>go</b>"}, {"goal":"a"*150}, {"goal":"a\nb"}):
            self.assertIsNone(answer(invalid))

    @patch("intent.http.client.HTTPConnection")
    def test_offline(self, connection):
        self.assertIsNone(intent.infer(STEPS[-1:]))
        connection.assert_not_called()
        connection.return_value.request.side_effect = TimeoutError()
        self.assertIsNone(intent.infer(STEPS))
        connection.return_value.close.assert_called_once()


if __name__ == "__main__":
    if "--live" in sys.argv:
        result = intent.infer(STEPS)
        assert result, "No task goal from local Ollama"
        print(result)
    else:
        unittest.main()
