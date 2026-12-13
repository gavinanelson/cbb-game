# `@cbb/data-packs`

This package owns validation, deterministic resolution, and fictional content
fixtures for version 1 data packs.

## Production fictional starter

The production starter is generated from the canonical inputs in
`src/starter-generator.ts`. It contains 364 original fictional programs in 28
conferences, 364 arenas, 168 protected rivalry pairings, and 364 generated SVG
program marks. Seven deterministic collegiate geometry families provide
interlocking monograms, varsity shields, rim-and-net marks, split basketballs,
half-court diagrams, eight-point stars, and painted-key diamonds. The original four-program
`fixtures/fictional-base-pack.v1.json` remains the compact unit-test fixture.

Regenerate the production bundle from the repository root:

```sh
npm --workspace @cbb/data-packs run generate:starter
```

Check committed output for deterministic drift:

```sh
npm --workspace @cbb/data-packs run check:starter
```

The generated `hashes.v1.json` records SHA-256 values for both manifests,
resolved layers, resolved snapshots, the metadata sidecar, and the complete
program-mark asset set.

Production marks are original code-native SVGs. Each uses a transparent
128-by-128 construction grid, a dark primary silhouette, a light secondary
keyline, an accessible title and description, and geometry constrained for
legibility at 24px or larger. Validation rejects scripts, event handlers,
embedded raster data, external references, unknown elements, duplicate XML
IDs, undeclared colors, fine strokes, small lettering, unsafe paths, and
excessive geometry. These are deterministic system-generated identities, not
artist-reviewed school brands.

## Schema-v1 boundary

Data-pack schema v1 carries display names, colors, conference and arena
references, arena capacity, rivalry pairs, and safe relative asset references.
It does not currently carry slugs, stable two-letter codes, display monograms,
mark families, regions, time zones, market/prestige/facility ratings, explicit
arena ownership, or an explicit protected-rivalry flag. Those canonical inputs are retained in
`metadata.v1.json` as non-authoritative generator metadata; ownership and
protection are inferred from the one-to-one arena references and rivalry pairs.

The TypeScript starter uses the same stable ID formats, counts, 13-program
conference allocation, rivalry topology, location vocabulary, and conference
names as `crates/sim-world/src/generator.rs`. It intentionally does not claim an
exact identity mapping to Rust's `ChaCha8Rng`: the TypeScript projection uses a
portable SHA-256 ordering so generation is dependency-free and stable across
JavaScript runtimes.
