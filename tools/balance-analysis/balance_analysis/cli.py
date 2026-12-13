"""Command-line interface for deterministic balance analysis."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Sequence

from .analysis import (
    INPUT_SCHEMA_VERSION,
    ValidationError,
    analyze,
    load_analysis_input,
    render_markdown,
)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m balance_analysis",
        description=(
            "Validate versioned CBB Dynasty JSON or NDJSON simulation output "
            "and emit deterministic JSON and Markdown balance summaries."
        ),
    )
    parser.add_argument(
        "input",
        type=Path,
        help=f"JSON or NDJSON input using {INPUT_SCHEMA_VERSION}",
    )
    parser.add_argument(
        "--json-output",
        required=True,
        type=Path,
        metavar="PATH",
        help="write the deterministic machine-readable report to PATH",
    )
    parser.add_argument(
        "--markdown-output",
        required=True,
        type=Path,
        metavar="PATH",
        help="write the concise Markdown report to PATH",
    )
    return parser


def _write_output(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    arguments = parser.parse_args(argv)
    if arguments.json_output.resolve() == arguments.markdown_output.resolve():
        parser.error("--json-output and --markdown-output must be different paths")

    try:
        envelope = load_analysis_input(arguments.input)
        report = analyze(envelope)
        json_report = json.dumps(
            report,
            ensure_ascii=True,
            indent=2,
            sort_keys=True,
            allow_nan=False,
        )
        markdown_report = render_markdown(report)
        _write_output(arguments.json_output, json_report + "\n")
        _write_output(arguments.markdown_output, markdown_report)
    except (ValidationError, OSError) as error:
        parser.exit(2, f"error: {error}\n")
    return 0
