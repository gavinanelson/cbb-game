"""Open phone exports in isolated desktop profiles and return portable copies."""

import argparse
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
from contextlib import closing
from datetime import datetime


def snapshot(source: Path, destination: Path):
    """Include committed WAL pages and never replace a destination."""
    with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        with tempfile.TemporaryDirectory(dir=destination.parent) as folder:
            temp = Path(folder) / "copy.sqlite"
            with closing(sqlite3.connect(temp)) as copy:
                db.backup(copy)
                copy.execute("PRAGMA journal_mode=DELETE")
                if copy.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                    raise ValueError("This save failed its SQLite integrity check.")
                if not copy.execute("SELECT 1 FROM world_state").fetchone():
                    raise ValueError("Create a dynasty before exporting.")
                if copy.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='live_game_session_checkpoint'").fetchone():
                    if copy.execute("SELECT 1 FROM live_game_session_checkpoint").fetchone():
                        raise ValueError("Finish or cancel your current game before transferring.")
            temp.chmod(0o600)
            os.link(temp, destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="A CBB Dynasty SQLite save")
    parser.add_argument("--play", type=Path, help="Mac cbb-dynasty executable")
    parser.add_argument("--out", type=Path, default=Path.home() / "Downloads")
    args = parser.parse_args()
    source = args.source
    if args.play:
        profiles = Path.home() / "Library/Application Support/CBB Dynasty Transfers"
        profiles.mkdir(mode=0o700, parents=True, exist_ok=True)
        profile = Path(tempfile.mkdtemp(prefix="phone-", dir=profiles))
        save = profile / "save-data/cbb-dynasty.sqlite"
        save.parent.mkdir()
        snapshot(source, save)
        print("Laptop copy:", save, flush=True)
        subprocess.run(["mac-queue", "game", "--", str(args.play.resolve()),
                        "--user-data-dir=" + str(profile)], check=True)
        source = save
    output = args.out / datetime.now().strftime("CBB-Dynasty-%Y%m%d-%H%M%S.sqlite")
    snapshot(source, output)
    print("Transfer copy:", output)


if __name__ == "__main__":
    main()
