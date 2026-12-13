import sqlite3
import tempfile
import unittest
from pathlib import Path

from transfer import snapshot


class TransferTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.source = Path(folder.name) / "laptop.sqlite"
        self.target = self.source.with_name("phone.sqlite")
        self.db = sqlite3.connect(self.source)
        self.addCleanup(self.db.close)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("CREATE TABLE world_state (day INTEGER)")
        self.db.execute("INSERT INTO world_state VALUES (160)")
        self.db.commit()

    def test_copies_committed_wal_without_overwriting(self):
        self.db.execute("UPDATE world_state SET day = 165")
        snapshot(self.source, self.target)
        result = sqlite3.connect(self.target)
        self.addCleanup(result.close)
        self.assertEqual(result.execute("SELECT day FROM world_state").fetchone(), (160,))
        self.assertEqual(result.execute("PRAGMA journal_mode").fetchone(), ("delete",))
        self.db.commit()
        with self.assertRaises(FileExistsError):
            snapshot(self.source, self.target)
        self.assertEqual(result.execute("SELECT day FROM world_state").fetchone(), (160,))

    def test_checkpoint_cannot_be_exported(self):
        self.db.execute("CREATE TABLE live_game_session_checkpoint (singleton INTEGER)")
        self.db.execute("INSERT INTO live_game_session_checkpoint VALUES (1)")
        self.db.commit()
        with self.assertRaisesRegex(ValueError, "current game"):
            snapshot(self.source, self.target)
        self.assertFalse(self.target.exists())


if __name__ == "__main__":
    unittest.main()
