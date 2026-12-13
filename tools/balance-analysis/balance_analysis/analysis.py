"""Validation, aggregation, and deterministic report rendering."""

from __future__ import annotations

import json
import math
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

INPUT_SCHEMA_VERSION = "cbb.balance-analysis.input.v1"
REPORT_SCHEMA_VERSION = "cbb.balance-analysis.report.v1"
PERCENTILE_METHOD = "nearest-rank"
PERCENTILES = (50, 90, 95, 99)

EXPECTED_UNITS = {
    "duration": "milliseconds",
    "overtime": "periods",
    "possessions": "team-possessions",
    "score": "points",
    "shooting": "ratio-0-to-1",
    "turnovers": "team-turnovers",
}

_ENVELOPE_FIELDS = {"recordType", "schemaVersion", "units"}
_JSON_ENVELOPE_FIELDS = _ENVELOPE_FIELDS | {"records"}
_GAME_FIELDS = {
    "recordType",
    "gameId",
    "home",
    "away",
    "overtimePeriods",
}
_TEAM_FIELDS = {
    "teamId",
    "teamName",
    "points",
    "possessions",
    "fieldGoalsMade",
    "fieldGoalsAttempted",
    "threePointersMade",
    "turnovers",
}
_BENCHMARK_FIELDS = {"recordType", "operation", "durationMs"}


class ValidationError(ValueError):
    """Raised when analysis input does not match the versioned schema."""


def _reject_duplicate_pairs(pairs: Sequence[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValidationError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def _reject_non_finite(token: str) -> None:
    raise ValidationError(f"non-finite JSON number is not supported: {token}")


def _decode_json(text: str, context: str) -> Any:
    try:
        return json.loads(
            text,
            object_pairs_hook=_reject_duplicate_pairs,
            parse_constant=_reject_non_finite,
        )
    except ValidationError:
        raise
    except json.JSONDecodeError as error:
        raise ValidationError(
            f"{context}: invalid JSON at line {error.lineno}, column {error.colno}"
        ) from error


def _require_object(value: Any, context: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValidationError(f"{context} must be a JSON object")
    return value


def _require_exact_fields(
    value: Mapping[str, Any], expected: set[str], context: str
) -> None:
    actual = set(value)
    missing = sorted(expected - actual)
    unknown = sorted(actual - expected)
    if missing:
        raise ValidationError(f"{context} is missing fields: {', '.join(missing)}")
    if unknown:
        raise ValidationError(f"{context} has unknown fields: {', '.join(unknown)}")


def _require_text(
    value: Any, context: str, *, maximum: int, identifier: bool = False
) -> str:
    if not isinstance(value, str):
        raise ValidationError(f"{context} must be a string")
    if not value or value != value.strip():
        raise ValidationError(f"{context} must be nonempty without outer whitespace")
    if len(value) > maximum:
        raise ValidationError(f"{context} exceeds {maximum} characters")
    if any(ord(character) < 32 or ord(character) == 127 for character in value):
        raise ValidationError(f"{context} contains a control character")
    if identifier and any(
        not (character.isascii() and (character.isalnum() or character in "._:-"))
        for character in value
    ):
        raise ValidationError(
            f"{context} may contain only ASCII letters, digits, '.', '_', ':', or '-'"
        )
    return value


def _require_int(
    value: Any, context: str, *, minimum: int, maximum: int
) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValidationError(f"{context} must be an integer")
    if not minimum <= value <= maximum:
        raise ValidationError(
            f"{context} must be between {minimum} and {maximum}, inclusive"
        )
    return value


def _require_duration(value: Any, context: str) -> int | float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValidationError(f"{context} must be a JSON number")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValidationError(f"{context} must be finite")
    duration = Decimal(str(value))
    if duration <= 0:
        raise ValidationError(f"{context} must be greater than zero")
    if duration > Decimal("86400000"):
        raise ValidationError(f"{context} exceeds the supported 24-hour sample limit")
    if duration == duration.to_integral_value():
        return int(duration)
    return float(duration)


def _validate_envelope(
    envelope: Mapping[str, Any], *, json_document: bool
) -> None:
    expected = _JSON_ENVELOPE_FIELDS if json_document else _ENVELOPE_FIELDS
    _require_exact_fields(envelope, expected, "analysis envelope")
    if envelope["recordType"] != "analysis-envelope":
        raise ValidationError(
            "analysis envelope recordType must be 'analysis-envelope'"
        )
    if envelope["schemaVersion"] != INPUT_SCHEMA_VERSION:
        raise ValidationError(
            "unsupported analysis schemaVersion "
            f"{envelope['schemaVersion']!r}; expected {INPUT_SCHEMA_VERSION!r}"
        )
    if envelope["units"] != EXPECTED_UNITS:
        raise ValidationError(
            "analysis envelope units must exactly match the v1 unit contract"
        )


def _validate_team(value: Any, context: str) -> dict[str, Any]:
    team = _require_object(value, context)
    _require_exact_fields(team, _TEAM_FIELDS, context)
    normalized = {
        "teamId": _require_text(
            team["teamId"], f"{context}.teamId", maximum=64, identifier=True
        ),
        "teamName": _require_text(
            team["teamName"], f"{context}.teamName", maximum=120
        ),
        "points": _require_int(
            team["points"], f"{context}.points", minimum=0, maximum=500
        ),
        "possessions": _require_int(
            team["possessions"],
            f"{context}.possessions",
            minimum=1,
            maximum=400,
        ),
        "fieldGoalsMade": _require_int(
            team["fieldGoalsMade"],
            f"{context}.fieldGoalsMade",
            minimum=0,
            maximum=400,
        ),
        "fieldGoalsAttempted": _require_int(
            team["fieldGoalsAttempted"],
            f"{context}.fieldGoalsAttempted",
            minimum=0,
            maximum=400,
        ),
        "threePointersMade": _require_int(
            team["threePointersMade"],
            f"{context}.threePointersMade",
            minimum=0,
            maximum=400,
        ),
        "turnovers": _require_int(
            team["turnovers"], f"{context}.turnovers", minimum=0, maximum=400
        ),
    }
    if normalized["fieldGoalsMade"] > normalized["fieldGoalsAttempted"]:
        raise ValidationError(f"{context} has more field goals made than attempted")
    if normalized["threePointersMade"] > normalized["fieldGoalsMade"]:
        raise ValidationError(
            f"{context} has more three-pointers made than field goals made"
        )
    if normalized["turnovers"] > normalized["possessions"]:
        raise ValidationError(f"{context} has more turnovers than possessions")
    return normalized


def _validate_game(value: Mapping[str, Any], index: int) -> dict[str, Any]:
    context = f"records[{index}]"
    _require_exact_fields(value, _GAME_FIELDS, context)
    game = {
        "recordType": "game",
        "gameId": _require_text(
            value["gameId"], f"{context}.gameId", maximum=128, identifier=True
        ),
        "home": _validate_team(value["home"], f"{context}.home"),
        "away": _validate_team(value["away"], f"{context}.away"),
        "overtimePeriods": _require_int(
            value["overtimePeriods"],
            f"{context}.overtimePeriods",
            minimum=0,
            maximum=20,
        ),
    }
    if game["home"]["teamId"] == game["away"]["teamId"]:
        raise ValidationError(f"{context} home and away teamId must differ")
    return game


def _validate_benchmark(value: Mapping[str, Any], index: int) -> dict[str, Any]:
    context = f"records[{index}]"
    _require_exact_fields(value, _BENCHMARK_FIELDS, context)
    return {
        "recordType": "benchmark",
        "operation": _require_text(
            value["operation"],
            f"{context}.operation",
            maximum=64,
            identifier=True,
        ),
        "durationMs": _require_duration(
            value["durationMs"], f"{context}.durationMs"
        ),
    }


def _validate_records(values: Any) -> list[dict[str, Any]]:
    if not isinstance(values, list):
        raise ValidationError("analysis records must be an array")
    if not values:
        raise ValidationError("analysis input must contain at least one record")

    normalized: list[dict[str, Any]] = []
    seen_game_ids: set[str] = set()
    for index, raw in enumerate(values):
        record = _require_object(raw, f"records[{index}]")
        record_type = record.get("recordType")
        if record_type == "game":
            validated = _validate_game(record, index)
            game_id = validated["gameId"]
            if game_id in seen_game_ids:
                raise ValidationError(f"duplicate gameId: {game_id}")
            seen_game_ids.add(game_id)
        elif record_type == "benchmark":
            validated = _validate_benchmark(record, index)
        else:
            raise ValidationError(
                f"records[{index}].recordType must be 'game' or 'benchmark'"
            )
        normalized.append(validated)
    return normalized


def load_analysis_input(path: Path) -> dict[str, Any]:
    """Load and validate a JSON or NDJSON analysis input file."""

    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        raise ValidationError(f"could not read {path}: {error}") from error
    if not text.strip():
        raise ValidationError("analysis input is empty")

    try:
        document = _decode_json(text, str(path))
    except ValidationError as full_error:
        lines = [
            (line_number, line)
            for line_number, line in enumerate(text.splitlines(), start=1)
            if line.strip()
        ]
        if len(lines) <= 1:
            raise full_error
        decoded: list[Any] = []
        for line_number, line in lines:
            decoded.append(_decode_json(line, f"{path}:{line_number}"))
        envelope = _require_object(decoded[0], "NDJSON analysis envelope")
        _validate_envelope(envelope, json_document=False)
        records = _validate_records(decoded[1:])
        return {
            "recordType": "analysis-envelope",
            "schemaVersion": INPUT_SCHEMA_VERSION,
            "units": dict(EXPECTED_UNITS),
            "records": records,
        }

    envelope = _require_object(document, "JSON analysis envelope")
    _validate_envelope(envelope, json_document=True)
    records = _validate_records(envelope["records"])
    return {
        "recordType": "analysis-envelope",
        "schemaVersion": INPUT_SCHEMA_VERSION,
        "units": dict(EXPECTED_UNITS),
        "records": records,
    }


def _nearest_rank(values: Sequence[Decimal], percentile: int) -> Decimal:
    ordered = sorted(values)
    rank = max(1, (percentile * len(ordered) + 99) // 100)
    return ordered[rank - 1]


def _stable_number(value: Decimal) -> int | float:
    rounded = value.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
    if rounded == rounded.to_integral_value():
        return int(rounded)
    number = float(rounded)
    return 0.0 if number == 0 else number


def _summary(values: Iterable[Decimal]) -> dict[str, Any]:
    samples = list(values)
    if not samples:
        return {
            "count": 0,
            "max": None,
            "mean": None,
            "min": None,
            "p50": None,
            "p90": None,
            "p95": None,
            "p99": None,
        }
    total = sum(samples, Decimal(0))
    output: dict[str, Any] = {
        "count": len(samples),
        "max": _stable_number(max(samples)),
        "mean": _stable_number(total / Decimal(len(samples))),
        "min": _stable_number(min(samples)),
    }
    for percentile in PERCENTILES:
        output[f"p{percentile}"] = _stable_number(
            _nearest_rank(samples, percentile)
        )
    return output


def analyze(envelope: Mapping[str, Any]) -> dict[str, Any]:
    """Compute deterministic summaries from a validated analysis envelope."""

    records = envelope["records"]
    games = [record for record in records if record["recordType"] == "game"]
    benchmarks = [
        record for record in records if record["recordType"] == "benchmark"
    ]
    teams = [
        team
        for game in games
        for team in (game["home"], game["away"])
    ]

    durations: dict[str, list[Decimal]] = {}
    for sample in benchmarks:
        durations.setdefault(sample["operation"], []).append(
            Decimal(str(sample["durationMs"]))
        )

    field_goal_percentages = [
        Decimal(team["fieldGoalsMade"]) / Decimal(team["fieldGoalsAttempted"])
        for team in teams
        if team["fieldGoalsAttempted"] > 0
    ]

    return {
        "percentileMethod": PERCENTILE_METHOD,
        "recordCounts": {
            "benchmarkSamples": len(benchmarks),
            "games": len(games),
            "teamObservations": len(teams),
        },
        "schemaVersion": REPORT_SCHEMA_VERSION,
        "sourceSchemaVersion": envelope["schemaVersion"],
        "summaries": {
            "overtime": {
                "gameOvertimePeriods": _summary(
                    Decimal(game["overtimePeriods"]) for game in games
                )
            },
            "performance": {
                "durationMillisecondsByOperation": {
                    operation: _summary(durations[operation])
                    for operation in sorted(durations)
                }
            },
            "possessions": {
                "teamPossessions": _summary(
                    Decimal(team["possessions"]) for team in teams
                )
            },
            "score": {
                "teamPoints": _summary(Decimal(team["points"]) for team in teams)
            },
            "shooting": {
                "teamFieldGoalPercentage": _summary(field_goal_percentages),
                "teamFieldGoalsAttempted": _summary(
                    Decimal(team["fieldGoalsAttempted"]) for team in teams
                ),
                "teamFieldGoalsMade": _summary(
                    Decimal(team["fieldGoalsMade"]) for team in teams
                ),
                "teamThreePointersMade": _summary(
                    Decimal(team["threePointersMade"]) for team in teams
                ),
            },
            "turnovers": {
                "teamTurnovers": _summary(
                    Decimal(team["turnovers"]) for team in teams
                )
            },
        },
        "units": dict(EXPECTED_UNITS),
    }


def _format_metric(value: Any) -> str:
    if value is None:
        return "n/a"
    if isinstance(value, float):
        return f"{value:.6f}".rstrip("0").rstrip(".")
    return str(value)


def _markdown_row(
    category: str, metric: str, summary: Mapping[str, Any], unit: str
) -> str:
    values = [
        category,
        metric,
        str(summary["count"]),
        _format_metric(summary["mean"]),
        _format_metric(summary["p50"]),
        _format_metric(summary["p90"]),
        _format_metric(summary["p95"]),
        _format_metric(summary["min"]),
        _format_metric(summary["max"]),
        unit,
    ]
    return "| " + " | ".join(values) + " |"


def render_markdown(report: Mapping[str, Any]) -> str:
    """Render a concise, deterministic Markdown view of a report."""

    counts = report["recordCounts"]
    summaries = report["summaries"]
    units = report["units"]
    rows = [
        "# CBB Dynasty Balance Analysis",
        "",
        f"- Report schema: `{report['schemaVersion']}`",
        f"- Source schema: `{report['sourceSchemaVersion']}`",
        f"- Percentiles: `{report['percentileMethod']}`",
        f"- Games: {counts['games']}",
        f"- Team observations: {counts['teamObservations']}",
        f"- Benchmark samples: {counts['benchmarkSamples']}",
        "",
        "## Simulation summaries",
        "",
        "| Category | Metric | Count | Mean | P50 | P90 | P95 | Min | Max | Unit |",
        "|---|---|---:|---:|---:|---:|---:|---:|---:|---|",
        _markdown_row(
            "Score",
            "Team points",
            summaries["score"]["teamPoints"],
            units["score"],
        ),
        _markdown_row(
            "Possessions",
            "Team possessions",
            summaries["possessions"]["teamPossessions"],
            units["possessions"],
        ),
        _markdown_row(
            "Shooting",
            "Field goals made",
            summaries["shooting"]["teamFieldGoalsMade"],
            "field-goals",
        ),
        _markdown_row(
            "Shooting",
            "Field goals attempted",
            summaries["shooting"]["teamFieldGoalsAttempted"],
            "field-goal-attempts",
        ),
        _markdown_row(
            "Shooting",
            "Field-goal percentage",
            summaries["shooting"]["teamFieldGoalPercentage"],
            units["shooting"],
        ),
        _markdown_row(
            "Shooting",
            "Three-pointers made",
            summaries["shooting"]["teamThreePointersMade"],
            "three-pointers",
        ),
        _markdown_row(
            "Turnovers",
            "Team turnovers",
            summaries["turnovers"]["teamTurnovers"],
            units["turnovers"],
        ),
        _markdown_row(
            "Overtime",
            "Game overtime periods",
            summaries["overtime"]["gameOvertimePeriods"],
            units["overtime"],
        ),
        "",
        "## Performance duration",
        "",
        "| Operation | Count | Mean | P50 | P90 | P95 | Min | Max | Unit |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---|",
    ]

    duration_summaries = summaries["performance"][
        "durationMillisecondsByOperation"
    ]
    if duration_summaries:
        for operation in sorted(duration_summaries):
            summary = duration_summaries[operation]
            values = [
                operation,
                str(summary["count"]),
                _format_metric(summary["mean"]),
                _format_metric(summary["p50"]),
                _format_metric(summary["p90"]),
                _format_metric(summary["p95"]),
                _format_metric(summary["min"]),
                _format_metric(summary["max"]),
                units["duration"],
            ]
            rows.append("| " + " | ".join(values) + " |")
    else:
        rows.append(
            f"| No benchmark samples | 0 | n/a | n/a | n/a | n/a | n/a | n/a | {units['duration']} |"
        )

    rows.append("")
    return "\n".join(rows)
