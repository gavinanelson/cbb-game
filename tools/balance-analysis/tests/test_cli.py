from __future__ import annotations

import contextlib
import io
import tempfile
import unittest
from pathlib import Path

from balance_analysis.cli import main


ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "fixtures" / "sample-results.ndjson"


class CliTests(unittest.TestCase):
    def test_help_describes_json_and_ndjson_inputs(self) -> None:
        output = io.StringIO()
        with contextlib.redirect_stdout(output), self.assertRaises(SystemExit) as exit:
            main(["--help"])

        self.assertEqual(exit.exception.code, 0)
        self.assertIn("JSON or NDJSON", output.getvalue())
        self.assertIn("--json-output", output.getvalue())
        self.assertIn("--markdown-output", output.getvalue())

    def test_cli_writes_byte_stable_json_and_markdown(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            first_json = root / "first.json"
            first_markdown = root / "first.md"
            second_json = root / "second.json"
            second_markdown = root / "second.md"

            self.assertEqual(
                main(
                    [
                        str(SAMPLE),
                        "--json-output",
                        str(first_json),
                        "--markdown-output",
                        str(first_markdown),
                    ]
                ),
                0,
            )
            self.assertEqual(
                main(
                    [
                        str(SAMPLE),
                        "--json-output",
                        str(second_json),
                        "--markdown-output",
                        str(second_markdown),
                    ]
                ),
                0,
            )

            self.assertEqual(first_json.read_bytes(), second_json.read_bytes())
            self.assertEqual(
                first_markdown.read_bytes(), second_markdown.read_bytes()
            )
            self.assertTrue(first_json.read_text(encoding="utf-8").endswith("\n"))
            self.assertTrue(
                first_markdown.read_text(encoding="utf-8").endswith("\n")
            )


if __name__ == "__main__":
    unittest.main()
