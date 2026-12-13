import contextlib
import io
import sqlite3
import tempfile
import unittest
from pathlib import Path

import archivio


class Backup(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d).resolve()
            for f in archivio.FILES[:-1]:
                (root / f).write_text("[]")
            with contextlib.closing(sqlite3.connect(":memory:")) as db:
                db.execute("create table journal (id integer primary key)")
                db.execute("insert into journal values(45)")
                db.commit()
                data = archivio.full(db, root)
            target = root / "nuovo"
            archivio.recover(io.BytesIO(data), target)
            with contextlib.closing(sqlite3.connect(target / "data/atlante.sqlite")) as db:
                self.assertEqual(db.execute("select * from journal").fetchall(), [(45,)])
            with self.assertRaises(ValueError):
                archivio.recover(io.BytesIO(data), target)
