# Postseason persistence and UI integration contract

Status: authoritative save, NAPI, Electron, and renderer read integration is
implemented, including season rollover, archived selection/bracket reads, a
season index, and controlled-program season detail. Milestone 11 remains `In
progress` until the complete packaged-career and long-run gates pass.

## Authority and version boundary

- Rust is the only authority for team rankings, conference tournament seeding,
  selection, national and secondary brackets, tournament advancement, awards,
  records, archive reconciliation, and season rollover.
- Current payloads use `POSTSEASON_SCHEMA_VERSION = 2` and
  `POSTSEASON_ENGINE_VERSION = postseason-authority-v2`.
- Stable program, conference, season, game, player, coach, and ruleset IDs cross
  the boundary. Display names, logos, and colors never identify authority.
- Digests detect corruption and incomplete writes. They are integrity checks,
  not authorization tokens.
- A future save migration must persist the payload schema and engine version
  explicitly. It must not silently deserialize schema-v1 payloads as schema v2.

## Required command order

1. Read reconciled regular-season standings and immutable completed games.
2. Publish separate Media Poll, Coaches Poll, Analytics, and Tournament Resume
   snapshots from their explicit source profiles.
3. Build each conference's configured single-elimination field. The standings
   service supplies unique contiguous seeds and fact-grounded tiebreak
   explanations. The format supplies participant limit, hosted/neutral site,
   and automatic-bid behavior.
4. Apply immutable game results to dependency-ready conference games. On
   completion, persist the conference champion fact and optional automatic bid.
5. Run national/secondary selection from eligible team resumes and the completed
   conference auto bids.
6. Build and advance the verified national and secondary brackets.
7. Select awards from fact-linked ballots, update records, and archive the
   season only after games, fields, seeded entrants, champions, aggregates,
   awards, records, and facts reconcile.
8. Begin the next season from the verified history digest.

Skipping or reordering these stages is a domain error, not a UI warning.

## Persistence shape and remaining normalization

The current save schema persists and verifies the authoritative postseason
history record atomically with rollover. Longer-term normalization should add
independently addressable rows rather than relying on one growing history
payload:

- one ranking snapshot row per season, publication date, and ranking kind;
- one conference bracket row per season and conference;
- one selection snapshot row per season, including the canonical source resumes
  required to re-derive ranks, cut lines, statuses, ratings, and explanations;
- one national and one secondary bracket row per season;
- immutable postseason game-result and stored-fact rows keyed by stable IDs;
- one canonical season archive row plus separately indexed record, award, news,
  and program-history projections;
- compact command-journal and replay-receipt rows for user-visible mutations.

Every mutable row needs `revision`, `authoritative_digest`, payload schema,
engine version, and updated-at metadata. Large archive payloads may be
compressed, but indexed identity/provenance columns remain queryable.

## Atomicity, replay, and recovery

- Commands carry `request_id`, `expected_revision`, operation, canonical request
  hash, and cancellation token.
- Exact request replay returns the stored receipt. Reusing a request ID with a
  different payload fails. Stale compare-and-swap fails without mutation.
- One transaction persists the updated authority payload, immutable facts and
  game results, compact journal entry, replay receipt, and exactly one
  orchestration checkpoint.
- Tournament result batches are all-or-nothing. A descendant result may share a
  batch with its predecessors, but unresolved or conflicting ancestry rolls the
  batch back.
- Cancellation is checked before the transaction and at bounded work stages;
  cancellation after commit returns the committed receipt rather than claiming
  rollback.
- Backup/restore validation reruns every domain validator, verifies all digests,
  checks stable-ID references, and reconciles bracket results against archived
  games and facts before the restored save becomes current.
- Conference, national, and secondary game source IDs and fact IDs are globally
  unique within a season.

## Native boundary

The production desktop currently exposes one strict read projection,
`load-postseason-history`, and calendar advancement performs the authoritative
terminal-season workflow atomically. Further granular operations remain useful:

- `publish_team_rankings`
- `initialize_conference_tournaments`
- `apply_conference_tournament_results`
- `run_tournament_selection`
- `initialize_postseason_brackets`
- `apply_postseason_results`
- `finalize_season_archive`
- `search_history`

The utility process invokes these at publication, tournament wave, or archive
granularity. The renderer never calculates scores, cut lines, seeds, winners,
awards, records, or authoritative explanations.

## Existing UI integration

Do not change navigation or routes. Existing League Rankings, Schedule,
Standings, National Tournament, History, Leaderboards, Scores, and news surfaces
consume read projections from these authorities.

- Rankings label the model and expose its stored factors.
- Bracketology shows automatic qualifiers, projected seeds, last four in, first
  four out, and resume factors.
- Conference/national bracket views use stable game and slot IDs.
- Required decisions remain in the existing task/advance flow.
- Explanations and stored facts are rendered verbatim or faithfully summarized;
  TypeScript does not invent motives.
- Empty/loading/error states must distinguish "not initialized", "in progress",
  and "corrupt or unreconciled".

## Evidence and remaining gates

Crate-local tests now cover 68- and 76-team national fields, 16/32/64-team
secondary fields, every 2-32 team conference field with deterministic
highest-seed byes, tied-record ordering, exact replay, ranking-source
independence, wrong winner/round/site and result-provenance rejection,
re-signed explanation/selection/archive/award/record tamper cases, and a
generated 364-program/28-conference season fixture. Tournament, automatic-bid,
award, record, and archived-game facts are one-to-one where the current model
can express that relationship and bind the expected entity, category, score,
or margin payload.

Still required before M11 can advance beyond `In progress`: configurable
tournament calendars/sites and explicit double-bye formats beyond the current
hosted-or-neutral single-elimination flag, independently derived award ballots,
broader archive search and leaderboards, packaged two-career restart/backup
evidence, long-run simulation evidence, and cross-platform release runs.
