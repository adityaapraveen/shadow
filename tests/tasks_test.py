import copy
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"desktop"))
from tasks import Library, TaskError, validate, fingerprint, system_launcher, open_task, MissingControls
from unittest.mock import Mock, patch
from recorder import Atspi

plan = dict(version=1,name="Sample",pages=[dict(origin="https://example.org",digest=fingerprint("https://example.org/test"))],
            steps=[dict(kind="fill",label="Title",checked=False,page=0)])


class TestLibrary(unittest.TestCase):
    def test_closed_schema(self):
        for patch in [{"value":"private"},{"kind":"run"},{"checked":1},{"page":False},{"label":""}]:
            bad = copy.deepcopy(plan)
            bad["steps"][0].update(patch)
            with self.assertRaises(TaskError):
                validate(bad)
        for bad in [dict(plan,rows=[]),dict(plan,version=99),dict(plan,steps=[])]:
            with self.assertRaises(TaskError):
                validate(bad)

    def test_navigation_key_is_private_and_versioned(self):
        automatic = dict(plan,version=3,navigationKey="a"*64)
        for bad in [dict(plan,version=3),dict(automatic,version=2),dict(automatic,navigationKey="short")]:
            with self.assertRaises(TaskError):
                validate(bad)
        with tempfile.TemporaryDirectory() as directory:
            library = Library(directory)
            key = library.save(automatic)
            self.assertEqual(library.load(key),automatic)
            self.assertTrue(library.items()[0]["automatic"])
            self.assertNotIn("a"*64,str(library.items()))

    def test_no_arbitrary_task_commands(self):
        with self.assertRaises(TaskError):
            system_launcher("/tmp/untrusted --flag")

    def test_launch_once_per_missing_app(self):
        step = dict(kind="toggle",label="Grid",checked=True,app="Canvas",
                    role=int(Atspi.Role.CHECK_BOX),exe="/usr/bin/canvas")
        native = dict(plan,pages=[],steps=[step,step,dict(step,exe="/usr/bin/editor",app="Editor")])
        rec = Mock(listener=None,running=False,steps=[])
        with patch("tasks.resolve_native",side_effect=[MissingControls(),MissingControls(),{}]), \
                patch("tasks.system_launcher") as launcher, patch("tasks.GLib.timeout_add") as timer, \
                patch("tasks.restore") as restore:
            done = Mock()
            open_task(rec,native,"",True,done)
            check = timer.call_args.args[1]
            self.assertTrue(check())
            self.assertFalse(check())
            self.assertEqual(launcher.return_value.launch.call_count,2)
            restore.assert_called_once()
            done.assert_called_once_with(None)

    def test_private_files(self):
        with tempfile.TemporaryDirectory() as directory:
            library = Library(directory)
            ident = library.save(plan)
            path = library.path(ident)
            self.assertEqual(path.stat().st_mode & 0o777,0o600)
            self.assertEqual(Library(directory).load(ident),plan)
            with self.assertRaises(TaskError):
                library.forget("../other")
            link = library.path("a"*32)
            link.symlink_to(path)
            with self.assertRaises(OSError):
                library.load(link.stem)
            self.assertEqual(len(library.items()),1)
            library.forget(ident)
            self.assertFalse(path.exists())
            self.assertEqual(library.items(),[])


if __name__ == "__main__":
    unittest.main()
