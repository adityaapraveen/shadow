import copy
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"desktop"))
from tasks import Library, TaskError, validate, fingerprint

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
