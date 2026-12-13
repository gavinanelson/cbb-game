# Canonical fixture registry handoff

FND-003 stores the source fixture and recipe catalog in
`packages/test-fixtures/scenarios/v1/catalog.json`, with immutable compressed
save members and golden metadata under that package. This directory remains a
thin pointer so FND-005 can generate the machine-readable quality registry
without duplicating mutable fixture truth.

The binary sources are never used in place. A harness expands a named member to
a new, unique test-owned destination and records the source and copy digests.
