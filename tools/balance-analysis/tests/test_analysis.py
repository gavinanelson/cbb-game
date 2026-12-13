from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from balance_analysis import ValidationError, analyze, load_analysis_input, render_markdown


ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "fixtures" / "sample-results.ndjson"


class AnalysisTests(unittest.TestCase):
    def test_ndjson_and_json_envelopes_produce_the_same_report(self) -> None:
        ndjson_envelope = load_analysis_input(SAMPLE)
        expected = analyze(ndjson_envelope)

        with tempfile.TemporaryDirectory() as directory:
            json_path = Path(directory) / "sample.json"
            json_path.write_text(
                json.dumps(ndjson_envelope, sort_keys=True),
                encoding="utf-8",
            )
            actual = analyze(load_analysis_input(json_path))

        self.assertEqual(actual, expected)
        self.assertEqual(expected["recordCounts"]["games"], 2)
        self.assertEqual(expected["recordCounts"]["benchmarkSamples"], 5)
        score = expected["summaries"]["score"]["teamPoints"]
        self.assertEqual(score["mean"], 78)
        self.assertEqual(score["p50"], 78)
        self.assertEqual(score["p95"], 83)
        duration = expected["summaries"]["performance"][
            "durationMillisecondsByOperation"
        ]["simulate_game"]
        self.assertEqual(duration["mean"], 2.5)
        self.assertEqual(duration["p95"], 2.6)

    def test_markdown_contains_units_and_concise_sections(self) -> None:
        report = analyze(load_analysis_input(SAMPLE))
        markdown = render_markdown(report)

        self.assertIn("## Simulation summaries", markdown)
        self.assertIn("## Performance duration", markdown)
        self.assertIn("ratio-0-to-1", markdown)
        self.assertIn("| simulate_day | 2 | 680 |", markdown)

    def test_rejects_unsupported_schema_version(self) -> None:
        lines = SAMPLE.read_text(encoding="utf-8").splitlines()
        header = json.loads(lines[0])
        header["schemaVersion"] = "cbb.balance-analysis.input.v2"
        lines[0] = json.dumps(header)

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "unsupported.ndjson"
            path.write_text("\n".join(lines) + "\n", encoding="utf-8")
            with self.assertRaisesRegex(ValidationError, "unsupported"):
                load_analysis_input(path)

    def test_rejects_impossible_shooting_totals(self) -> None:
        envelope = load_analysis_input(SAMPLE)
        envelope["records"][0]["home"]["fieldGoalsMade"] = 99

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "invalid.json"
            path.write_text(json.dumps(envelope), encoding="utf-8")
            with self.assertRaisesRegex(
                ValidationError, "more field goals made than attempted"
            ):
                load_analysis_input(path)

    def test_rejects_duplicate_json_keys(self) -> None:
        duplicate = (
            '{"recordType":"analysis-envelope",'
            '"recordType":"analysis-envelope",'
            '"schemaVersion":"cbb.balance-analysis.input.v1",'
            '"units":{},'
            '"records":[]}'
        )
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "duplicate.json"
            path.write_text(duplicate, encoding="utf-8")
            with self.assertRaisesRegex(ValidationError, "duplicate JSON key"):
                load_analysis_input(path)


if __name__ == "__main__":
    unittest.main()
