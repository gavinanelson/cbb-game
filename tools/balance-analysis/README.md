# Balance Analysis

Development-only Python tooling for summarizing simulation and benchmark output.
It is not imported by, bundled with, or shipped in the Electron application.
The initial implementation uses only the Python standard library.

## Run

From `tools/balance-analysis`:

```text
python -m balance_analysis --help
python -m balance_analysis fixtures/sample-results.ndjson \
  --json-output /tmp/cbb-balance-report.json \
  --markdown-output /tmp/cbb-balance-report.md
python -m unittest discover -s tests -v
```

The command validates the complete input before writing either output. JSON is
written with sorted keys and stable numeric normalization. The Markdown report
is a compact human-readable view of the same summaries.

## Input envelope

The supported input schema is `cbb.balance-analysis.input.v1`. Units are part of
the versioned envelope and must match exactly:

```json
{
  "recordType": "analysis-envelope",
  "schemaVersion": "cbb.balance-analysis.input.v1",
  "units": {
    "duration": "milliseconds",
    "overtime": "periods",
    "possessions": "team-possessions",
    "score": "points",
    "shooting": "ratio-0-to-1",
    "turnovers": "team-turnovers"
  },
  "records": []
}
```

A normal JSON file uses that object and places game and benchmark records in
`records`. An NDJSON file uses the same object without `records` as the first
nonblank line, followed by one record object per line. Duplicate JSON keys,
unknown fields, unsupported versions, missing units, non-finite numbers, and
invalid basketball invariants are rejected.

Game records contain fictional team identity, box-score fields, and overtime.
Benchmark records contain an operation name and one duration sample in
milliseconds. See `fixtures/sample-results.ndjson` for both record forms.

## Output

The output schema is `cbb.balance-analysis.report.v1`. It records:

- source and report schema versions;
- the exact units;
- game and benchmark sample counts;
- score, possessions, shooting, turnover, and overtime summaries;
- duration summaries grouped by benchmark operation;
- minimum, maximum, mean, and nearest-rank p50, p90, p95, and p99.

Means are rounded half-up to at most six decimal places. Percentiles use the
nearest-rank definition: sorted value `ceil(percentile / 100 * count)`. This
avoids interpolation differences between analysis environments.

Fixtures in this directory must use fictional identities only.
