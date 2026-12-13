use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use sim_models::{
    BasketballSnapshot, CONTRACT_VERSION, DETAILED_GAME_SCHEMA_VERSION, DetailedGameInput,
    GameInput, GamePlayerInput, GameResult, GameStatus, GameStrategy, GameTeamInput, ProgramId,
    Scale100, SeasonSnapshot, SimulateGameRequest, SimulateGameResult, StandingEntry, TeamInput,
    WorldSnapshot,
};
use sim_postseason::{
    HistoryQuery, HistoryStore, archive_season, begin_next_season, search_history,
    verify_history_digest, verify_season_archive_digest,
};
use sim_storage::{BackupOptions, SchemaSupport, StorageCoordinator};
use thiserror::Error;

use crate::postseason::{
    aggregate_games, archive_input, build_completed_postseason, regular_archive_evidence,
};
use crate::report::{
    ArtifactMeasurement, CheckOutcome, CheckRecord, RequirementAssessment, SoakReport,
    YearMeasurement,
};
use crate::verifier::{SAVE_SCHEMA_VERSION, SaveCheckpointVerifier};
use crate::{HistoryDeltaManifest, reconstruct_history_chain};

const REPORT_SCHEMA_VERSION: u16 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SoakConfig {
    pub schema_version: u16,
    pub seed: u64,
    pub start_season: u16,
    pub years: u16,
    pub expected_programs: usize,
    pub result_batch_size: usize,
    pub detailed_games_per_year: usize,
}

impl SoakConfig {
    pub fn smoke() -> Self {
        Self {
            schema_version: REPORT_SCHEMA_VERSION,
            seed: 99_001,
            start_season: 2026,
            years: 2,
            expected_programs: sim_world::DEFAULT_PROGRAM_COUNT,
            result_batch_size: 256,
            detailed_games_per_year: 1,
        }
    }

    pub fn nightly() -> Self {
        Self {
            years: 30,
            ..Self::smoke()
        }
    }

    fn validate(&self) -> Result<(), SoakError> {
        if self.schema_version != REPORT_SCHEMA_VERSION {
            return Err(SoakError::InvalidConfig(
                "unsupported soak configuration schema".to_owned(),
            ));
        }
        if !(1..=30).contains(&self.years)
            || self.start_season < 1900
            || self.result_batch_size == 0
            || self.detailed_games_per_year == 0
            || self.expected_programs == 0
        {
            return Err(SoakError::InvalidConfig(
                "years, season, program count, batch size, and detailed sample must be positive and bounded"
                    .to_owned(),
            ));
        }
        self.start_season
            .checked_add(self.years - 1)
            .ok_or_else(|| SoakError::InvalidConfig("season year overflow".to_owned()))?;
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SoakStage {
    Generate,
    Simulate,
    Postseason,
    Persist,
    Verify,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SoakProgress {
    pub completed_years: u16,
    pub total_years: u16,
    pub season_year: u16,
    pub stage: SoakStage,
}

#[derive(Debug, Error)]
pub enum SoakError {
    #[error("invalid soak configuration: {0}")]
    InvalidConfig(String),
    #[error("soak invariant failed: {0}")]
    Invariant(String),
    #[error("I/O operation failed for {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    StableId(#[from] sim_models::StableIdError),
    #[error(transparent)]
    WorldModel(#[from] sim_models::WorldModelError),
    #[error(transparent)]
    SeasonModel(#[from] sim_models::SeasonModelError),
    #[error(transparent)]
    World(#[from] sim_world::WorldStateError),
    #[error(transparent)]
    Basketball(#[from] sim_world::BasketballGenerationError),
    #[error(transparent)]
    SeasonGeneration(#[from] sim_world::SeasonGenerationError),
    #[error(transparent)]
    SeasonState(#[from] sim_world::SeasonStateError),
    #[error(transparent)]
    Persistence(#[from] sim_world::PersistenceError),
    #[error(transparent)]
    Simulation(#[from] sim_core::SimulationError),
    #[error(transparent)]
    DetailedSimulation(#[from] sim_core::DetailedSimulationError),
    #[error(transparent)]
    Postseason(#[from] sim_postseason::PostseasonError),
    #[error(transparent)]
    Orchestration(#[from] sim_orchestrator::OrchestrationError),
    #[error(transparent)]
    Storage(#[from] sim_storage::StorageError),
}

pub fn run_soak(
    config: SoakConfig,
    artifact_root: &Path,
    mut progress: impl FnMut(SoakProgress),
) -> Result<SoakReport, SoakError> {
    config.validate()?;
    fs::create_dir_all(artifact_root).map_err(|source| SoakError::Io {
        path: artifact_root.to_path_buf(),
        source,
    })?;
    // StorageCoordinator first rejects a final-component symlink and then
    // exposes the canonical trusted root. Derive every artifact path from that
    // root so macOS aliases such as /var and /private/var never mix.
    let storage = StorageCoordinator::new(artifact_root, "backups")?;
    let artifact_root = storage.application_root();
    let checkpoint_directory = artifact_root.join("checkpoints");
    let history_directory = artifact_root.join("history");
    let recovery_directory = artifact_root.join("recovery");
    for directory in [
        &checkpoint_directory,
        &history_directory,
        &recovery_directory,
    ] {
        fs::create_dir_all(directory).map_err(|source| SoakError::Io {
            path: directory.to_path_buf(),
            source,
        })?;
    }
    let schema_support = SchemaSupport::new(SAVE_SCHEMA_VERSION, SAVE_SCHEMA_VERSION)?;
    let verifier = SaveCheckpointVerifier;
    let mut report = SoakReport::new(config.clone());
    let mut history = HistoryStore::default();
    let mut history_delta_paths = Vec::<PathBuf>::new();
    let mut previous_delta_digest = None::<String>;
    let mut previous_history_digest = None::<String>;
    let mut all_full_scale = true;
    let mut all_rosters_valid = true;
    let mut all_schedules_valid = true;
    let mut all_game_digests_valid = true;
    let mut all_detailed_valid = true;
    let mut all_aggregates_valid = true;
    let mut all_archives_valid = true;
    let mut all_history_searches_valid = true;
    let mut all_checkpoints_valid = true;
    let mut all_backups_valid = true;
    let mut all_orchestrator_adapters_valid = true;
    let mut all_history_continuous = true;

    for year_index in 0..config.years {
        let season_year = config
            .start_season
            .checked_add(year_index)
            .ok_or_else(|| SoakError::Invariant("season year overflow".to_owned()))?;
        emit_progress(
            &mut progress,
            &config,
            year_index,
            season_year,
            SoakStage::Generate,
        );
        let mut world = sim_world::create_generated_world(config.seed, season_year)?;
        let basketball =
            sim_world::generate_basketball_snapshot(&world.universe, &world.ruleset, config.seed)?;
        let season = sim_world::generate_season_snapshot(&world)?;
        let programs_ok = world.universe.programs.len() == config.expected_programs;
        all_full_scale &= programs_ok;
        let rosters_ok = audit_rosters(&world, &basketball);
        all_rosters_valid &= rosters_ok;
        let schedule_ok = audit_schedule(&world, &season);
        all_schedules_valid &= schedule_ok;

        emit_progress(
            &mut progress,
            &config,
            year_index,
            season_year,
            SoakStage::Simulate,
        );
        let simulation_started = Instant::now();
        let detailed_results = simulate_detailed_samples(
            &world,
            &basketball,
            &season,
            config.detailed_games_per_year,
        )?;
        let detailed_valid = detailed_results.iter().all(|result| {
            sim_core::verify_detailed_game_digest(result)
                && sim_orchestrator::detailed_game_effect_digest(result).is_ok()
        });
        all_detailed_valid &= detailed_valid;
        let simple_results =
            simulate_regular_season(&world, &basketball, &season, config.result_batch_size)?;
        let game_digests_valid = simple_results
            .iter()
            .all(sim_core::verify_authoritative_digest);
        all_game_digests_valid &= game_digests_valid;
        let final_season = apply_regular_results(&mut world, season, &simple_results)?;
        let aggregate_valid = audit_season_aggregates(&final_season);
        all_aggregates_valid &= aggregate_valid;
        let simulation_millis = simulation_started.elapsed().as_millis();

        emit_progress(
            &mut progress,
            &config,
            year_index,
            season_year,
            SoakStage::Postseason,
        );
        let postseason_started = Instant::now();
        let postseason = build_completed_postseason(&world, &final_season, year_index)?;
        let postseason_game_count =
            postseason.national.games.len() + postseason.secondary.games.len();
        let world_reference =
            sim_orchestrator::world_state_reference(&world, &final_season).is_ok();
        let selection_reference = sim_orchestrator::selection_state_reference(
            &postseason.selection,
            u64::from(year_index),
        )
        .is_ok();
        let bracket_reference =
            sim_orchestrator::bracket_state_reference(&postseason.national, u64::from(year_index))
                .is_ok();
        let (regular_games, regular_facts) = regular_archive_evidence(&final_season);
        let input = archive_input(
            &world,
            &final_season,
            postseason,
            regular_games,
            regular_facts,
        );
        let expected_archive_aggregates = aggregate_games(&input.game_results);
        let updated_history = archive_season(&history, &input)?;
        let delta = HistoryDeltaManifest::create(
            year_index + 1,
            previous_delta_digest.clone(),
            &history,
            input,
            &updated_history,
        )?;
        history = updated_history;
        let archive = history
            .archives
            .last()
            .ok_or_else(|| SoakError::Invariant("archive was not appended".to_owned()))?;
        let archive_valid = verify_season_archive_digest(archive)
            && archive.aggregates == expected_archive_aggregates
            && verify_history_digest(&history);
        all_archives_valid &= archive_valid;
        let history_reference = sim_orchestrator::history_state_reference(&history).is_ok();
        all_orchestrator_adapters_valid &=
            world_reference && selection_reference && bracket_reference && history_reference;
        if let Some(previous) = &previous_history_digest {
            all_history_continuous &=
                previous != &history.authoritative_digest && history.archives.len() > 1;
        }
        previous_history_digest = Some(history.authoritative_digest.clone());
        let history_delta_path =
            history_directory.join(format!("history-delta-{season_year}.json"));
        delta.write_to(&history_delta_path)?;
        previous_delta_digest = Some(delta.authoritative_digest);
        history_delta_paths.push(history_delta_path.clone());
        if year_index + 1 < config.years {
            let next_calendar = sim_models::CalendarState::new(season_year + 1, &world.ruleset)?;
            let rollover =
                begin_next_season(&history, next_calendar.season_id, next_calendar.season_year)?;
            all_history_continuous &= sim_postseason::verify_rollover_digest(&rollover)
                && rollover.history_digest == history.authoritative_digest;
        }
        let postseason_millis = postseason_started.elapsed().as_millis();

        emit_progress(
            &mut progress,
            &config,
            year_index,
            season_year,
            SoakStage::Persist,
        );
        let persistence_started = Instant::now();
        let checkpoint_relative = PathBuf::from(format!("checkpoints/season-{season_year}.sqlite"));
        let checkpoint_path = artifact_root.join(&checkpoint_relative);
        persist_checkpoint(
            &checkpoint_path,
            &simple_results,
            config.seed,
            season_year,
            config.result_batch_size,
        )?;
        let managed = storage.open_database(&checkpoint_relative)?;
        let backup_result = storage.create_backup(
            &managed,
            &BackupOptions::new(
                format!("{season_year:04}-12-31T23:59:59Z"),
                usize::from(config.years),
            ),
            schema_support,
            &verifier,
            None,
        )?;
        drop(managed);
        let persistence_millis = persistence_started.elapsed().as_millis();

        emit_progress(
            &mut progress,
            &config,
            year_index,
            season_year,
            SoakStage::Verify,
        );
        let reopen_started = Instant::now();
        let checkpoint_valid =
            reopen_checkpoint(&checkpoint_path, &simple_results, config.expected_programs)?;
        all_checkpoints_valid &= checkpoint_valid;
        let selected = storage.select_newest_valid_backup(schema_support, &verifier)?;
        let backup_valid = selected.selected.as_ref() == Some(&backup_result.record)
            && selected.rejected.is_empty();
        all_backups_valid &= backup_valid;
        let reopen_millis = reopen_started.elapsed().as_millis();

        let checkpoint_artifact = measure_artifact(artifact_root, &checkpoint_path)?;
        let backup_path = storage
            .backup_directory()
            .join(&backup_result.record.file_name);
        let backup_artifact = measure_artifact(artifact_root, &backup_path)?;
        let history_artifact = measure_artifact(artifact_root, &history_delta_path)?;
        let memory_proxy_bytes = serialized_size(&(
            &world,
            &basketball,
            &final_season,
            &simple_results,
            &history,
        ))?;
        let season_digest = sim_world::season_snapshot_digest(&final_season, &world)?;
        report.years.push(YearMeasurement {
            season_year,
            programs: world.universe.programs.len(),
            players: basketball.players.len(),
            scheduled_games: final_season.schedule.games.len(),
            regular_season_games_simulated: simple_results.len(),
            detailed_games_simulated: detailed_results.len(),
            postseason_games_simulated: postseason_game_count,
            simulation_millis,
            postseason_millis,
            persistence_millis,
            reopen_millis,
            memory_proxy_bytes,
            checkpoint_bytes: checkpoint_artifact.byte_length,
            backup_bytes: backup_artifact.byte_length,
            history_bytes: history_artifact.byte_length,
            season_digest,
            archive_digest: archive.authoritative_digest.clone(),
            checkpoint_digest: backup_result.record.authoritative_digest.clone(),
        });
        report
            .artifacts
            .extend([checkpoint_artifact, backup_artifact, history_artifact]);
        // Ensure no accidental mutation remains concealed behind a local
        // mutable binding before the next independent year.
        final_season.validate(&world.universe, &world.ruleset)?;
    }

    let reconstructed_history = reconstruct_history_chain(&history_delta_paths, config.years)?;
    let all_history_deltas_valid = reconstructed_history == history;
    let final_history_path = history_directory.join("history-final.json");
    write_json(&final_history_path, &history)?;
    let reopened_history: HistoryStore = read_json(&final_history_path)?;
    all_history_searches_valid &= reopened_history == history && verify_history_digest(&history);
    for archive in representative_archives(&reopened_history) {
        let hits = search_history(
            &reopened_history,
            &HistoryQuery {
                entity: None,
                season_id: Some(archive.season_id.clone()),
                award_kind: None,
                record_scope: None,
                text: None,
            },
        )?;
        all_history_searches_valid &= !hits.is_empty();
    }
    report
        .artifacts
        .push(measure_artifact(artifact_root, &final_history_path)?);

    let recovery_valid = verify_newest_recovery(
        &storage,
        artifact_root,
        schema_support,
        &verifier,
        config.start_season + config.years - 1,
    )?;
    push_check(
        &mut report,
        "world.full-scale-program-count",
        passed(all_full_scale),
        format!(
            "Every configured year generated exactly {} programs.",
            config.expected_programs
        ),
    );
    push_check(
        &mut report,
        "world.roster-ownership-and-orphans",
        passed(all_rosters_valid),
        "Every generated player and coach has exactly one valid program roster owner.".to_owned(),
    );
    push_check(
        &mut report,
        "world.schedule-reference-audit",
        passed(all_schedules_valid),
        "Schedules have unique games, valid programs, distinct opponents, and complete program workloads."
            .to_owned(),
    );
    push_check(
        &mut report,
        "core.regular-game-digests",
        passed(all_game_digests_valid),
        "All batched regular-season simulation results verify their authoritative digests."
            .to_owned(),
    );
    push_check(
        &mut report,
        "core.detailed-engine-samples",
        passed(all_detailed_valid),
        "Configured detailed-engine samples reconcile and pass the orchestrator effect adapter."
            .to_owned(),
    );
    push_check(
        &mut report,
        "season.aggregate-reconciliation",
        passed(all_aggregates_valid),
        "Final schedules reconcile global and per-program W/L/PF/PA with no ties.".to_owned(),
    );
    push_check(
        &mut report,
        "postseason.archive-and-game-reconciliation",
        passed(all_archives_valid),
        "Completed selection, brackets, immutable games, program aggregates, facts, archives, and history digests reconcile."
            .to_owned(),
    );
    push_check(
        &mut report,
        "postseason.history-delta-chain",
        passed(all_history_deltas_valid),
        "Annual archive-input deltas replay in strict sequence to the exact final history and reject predecessor digest drift."
            .to_owned(),
    );
    push_check(
        &mut report,
        "postseason.history-close-reopen-search",
        passed(all_history_searches_valid),
        "The one final full history snapshot survives JSON close/reopen and returns representative early, middle, and latest season search hits."
            .to_owned(),
    );
    push_check(
        &mut report,
        "persistence.checkpoint-wal-schema-integrity",
        passed(all_checkpoints_valid),
        "Each yearly SQLite checkpoint uses WAL while open and reloads exact representative results, world, roster, and schedule state."
            .to_owned(),
    );
    push_check(
        &mut report,
        "storage.verified-rotating-backups",
        passed(all_backups_valid),
        "Every yearly checkpoint produced a schema-, metadata-, integrity-, domain-digest-, and file-digest-verified catalog backup."
            .to_owned(),
    );
    push_check(
        &mut report,
        "storage.newest-backup-restore",
        passed(recovery_valid),
        "The newest valid backup restores to a closed app-owned path and reopens through SaveStore."
            .to_owned(),
    );
    push_check(
        &mut report,
        "orchestrator.available-public-adapters",
        passed(all_orchestrator_adapters_valid),
        "World/season, detailed-game, selection, bracket, and history references pass public orchestrator adapters."
            .to_owned(),
    );
    push_check(
        &mut report,
        "history.digest-continuity",
        passed(all_history_continuous),
        "History digests change monotonically with each archive and public rollover receipts point to the prior digest."
            .to_owned(),
    );
    push_check(
        &mut report,
        "performance.observed-runtime",
        CheckOutcome::Measured,
        "Wall-clock phase timings are observations only; no documented pass budget exists."
            .to_owned(),
    );
    push_check(
        &mut report,
        "performance.serialized-memory-proxy",
        CheckOutcome::Measured,
        "Serialized live world/roster/season/result/history bytes are reported as a deterministic memory proxy, not process RSS."
            .to_owned(),
    );
    push_check(
        &mut report,
        "gap.integrated-year-rollover",
        CheckOutcome::Skipped,
        "No public coordinator API applies every domain and persists one authoritative aggregate into the next season; years are isolated full-scale checkpoints sharing a deterministic universe seed."
            .to_owned(),
    );
    push_check(
        &mut report,
        "gap.persisted-bulk-season-standings",
        CheckOutcome::Skipped,
        "SaveStore exposes detailed-game standing updates but no public bulk result/season replacement API; the harness validates final standings in memory and persists simple results separately."
            .to_owned(),
    );
    push_check(
        &mut report,
        "gap.complete-domain-orchestration",
        CheckOutcome::Skipped,
        "Recruiting, economy, careers, development, programs, AI, and editor states are not constructed by a full-scale public universe adapter, so a nine-domain DynastyAggregate is not fabricated."
            .to_owned(),
    );
    push_check(
        &mut report,
        "gap.as20-financial-invariants",
        CheckOutcome::Skipped,
        "No full-universe economy constructor or yearly finance adapter is available here; double spending, guarantees, crises, buyouts, endorsements, and tier inflation are not evaluated."
            .to_owned(),
    );
    push_check(
        &mut report,
        "gap.player-and-coach-longitudinal-change",
        CheckOutcome::Skipped,
        "Public generated rosters are validated at full scale, but development, eligibility, portal, draft, hiring, and replacement are not integrated across these isolated years."
            .to_owned(),
    );
    push_check(
        &mut report,
        "gap.packaged-ui-and-platform-soak",
        CheckOutcome::Skipped,
        "This Rust dev harness does not prove renderer responsiveness, packaged UI recovery, OS installers, signing, accessibility, or platform memory behavior."
            .to_owned(),
    );

    report.requirements = vec![
        RequirementAssessment {
            requirement_id: "AS20".to_owned(),
            status: "In progress".to_owned(),
            supported_evidence: vec![
                format!(
                    "{} configured full-364-program years establish the program, schedule, game-result, and history envelope needed by a future financial soak",
                    config.years
                ),
            ],
            incomplete_checks: vec![
                "no full-scale sim-economy state is constructed or advanced by this harness".to_owned(),
                "double spending, unfunded guarantees/crisis handling, buyouts, endorsement treatment, and financial-tier inflation are not evaluated".to_owned(),
                "one authoritative cross-domain multiseason aggregate with economy transactions and roster/program consequences".to_owned(),
            ],
        },
        RequirementAssessment {
            requirement_id: "AS25".to_owned(),
            status: "In progress".to_owned(),
            supported_evidence: vec![
                "versioned yearly SQLite checkpoints, verified rotating backups, newest-valid recovery, and close/reopen checks".to_owned(),
                "deterministic simulation digest plus JSON/Markdown evidence manifests".to_owned(),
            ],
            incomplete_checks: vec![
                "packaged Windows/macOS/Linux journey, crash fixture, installer/update, signing, and notarization".to_owned(),
                "renderer responsiveness, keyboard/accessibility, real RSS/long-horizon memory, and recovery UI".to_owned(),
                "complete requirement-to-integrated-test traceability with committed release artifacts".to_owned(),
            ],
        },
    ];
    report.finalize()?;
    Ok(report)
}

fn emit_progress(
    progress: &mut impl FnMut(SoakProgress),
    config: &SoakConfig,
    year_index: u16,
    season_year: u16,
    stage: SoakStage,
) {
    progress(SoakProgress {
        completed_years: year_index,
        total_years: config.years,
        season_year,
        stage,
    });
}

fn representative_archives(
    history: &HistoryStore,
) -> impl Iterator<Item = &sim_postseason::SeasonArchive> {
    let mut indexes = vec![0, history.archives.len() / 2, history.archives.len() - 1];
    indexes.sort_unstable();
    indexes.dedup();
    indexes
        .into_iter()
        .filter_map(|index| history.archives.get(index))
}

fn audit_rosters(world: &WorldSnapshot, basketball: &BasketballSnapshot) -> bool {
    let programs = world
        .universe
        .programs
        .iter()
        .map(|program| &program.id)
        .collect::<BTreeSet<_>>();
    let player_ids = basketball
        .players
        .iter()
        .map(|player| &player.id)
        .collect::<BTreeSet<_>>();
    let coach_ids = basketball
        .coaches
        .iter()
        .map(|coach| &coach.id)
        .collect::<BTreeSet<_>>();
    let roster_programs = basketball
        .rosters
        .iter()
        .map(|roster| &roster.program_id)
        .collect::<BTreeSet<_>>();
    let roster_players = basketball
        .rosters
        .iter()
        .flat_map(|roster| roster.player_ids.iter())
        .collect::<Vec<_>>();
    let roster_coaches = basketball
        .rosters
        .iter()
        .map(|roster| &roster.head_coach_id)
        .collect::<Vec<_>>();
    programs == roster_programs
        && roster_players.len() == player_ids.len()
        && roster_players.iter().copied().collect::<BTreeSet<_>>() == player_ids
        && roster_coaches.len() == coach_ids.len()
        && roster_coaches.iter().copied().collect::<BTreeSet<_>>() == coach_ids
}

fn audit_schedule(world: &WorldSnapshot, season: &SeasonSnapshot) -> bool {
    let programs = world
        .universe
        .programs
        .iter()
        .map(|program| &program.id)
        .collect::<BTreeSet<_>>();
    let game_ids = season
        .schedule
        .games
        .iter()
        .map(|game| &game.id)
        .collect::<BTreeSet<_>>();
    let mut workloads = BTreeMap::<&ProgramId, usize>::new();
    let references_valid = season.schedule.games.iter().all(|game| {
        *workloads.entry(&game.home_program_id).or_default() += 1;
        *workloads.entry(&game.away_program_id).or_default() += 1;
        programs.contains(&game.home_program_id)
            && programs.contains(&game.away_program_id)
            && game.home_program_id != game.away_program_id
            && game.season_id == season.season_id
    });
    references_valid
        && game_ids.len() == season.schedule.games.len()
        && workloads.len() == programs.len()
        && workloads
            .values()
            .all(|games| *games == usize::from(world.ruleset.scheduling.regular_season_games))
}

pub(crate) fn simulate_regular_season(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    season: &SeasonSnapshot,
    batch_size: usize,
) -> Result<Vec<SimulateGameResult>, SoakError> {
    let strengths = team_strengths(basketball);
    let names = world
        .universe
        .programs
        .iter()
        .map(|program| (program.id.clone(), program.display_name.clone()))
        .collect::<BTreeMap<_, _>>();
    let mut results = Vec::with_capacity(season.schedule.games.len());
    for batch in season.schedule.games.chunks(batch_size) {
        for game in batch {
            let request = SimulateGameRequest {
                contract_version: CONTRACT_VERSION,
                request_id: format!("soak-{}-{}", season.season_year, game.id.as_str()),
                save_seed: world.save_seed.clone(),
                game: GameInput {
                    game_id: game.id.to_string(),
                    season_id: season.season_id.to_string(),
                    scheduled_possessions: 72,
                    home: TeamInput {
                        id: game.home_program_id.to_string(),
                        name: names
                            .get(&game.home_program_id)
                            .expect("scheduled home program exists")
                            .clone(),
                        strength: *strengths
                            .get(&game.home_program_id)
                            .expect("home roster strength exists"),
                    },
                    away: TeamInput {
                        id: game.away_program_id.to_string(),
                        name: names
                            .get(&game.away_program_id)
                            .expect("scheduled away program exists")
                            .clone(),
                        strength: *strengths
                            .get(&game.away_program_id)
                            .expect("away roster strength exists"),
                    },
                },
            };
            results.push(sim_core::simulate_game(&request)?);
        }
    }
    Ok(results)
}

fn team_strengths(basketball: &BasketballSnapshot) -> BTreeMap<ProgramId, u8> {
    let players = basketball
        .players
        .iter()
        .map(|player| (player.id.clone(), player.attributes.average()))
        .collect::<BTreeMap<_, _>>();
    basketball
        .rosters
        .iter()
        .map(|roster| {
            let total = roster
                .player_ids
                .iter()
                .map(|player_id| u32::from(players[player_id]))
                .sum::<u32>();
            (
                roster.program_id.clone(),
                u8::try_from(total / roster.player_ids.len() as u32).unwrap_or(50),
            )
        })
        .collect()
}

pub(crate) fn apply_regular_results(
    world: &mut WorldSnapshot,
    season: SeasonSnapshot,
    results: &[SimulateGameResult],
) -> Result<SeasonSnapshot, SoakError> {
    let maximum_game_day = season
        .schedule
        .games
        .iter()
        .map(|game| game.day)
        .max()
        .ok_or_else(|| SoakError::Invariant("generated schedule is empty".to_owned()))?;
    let advance = sim_world::plan_season_advance(
        world,
        &season,
        maximum_game_day - season.current_day,
        |_| false,
    )?;
    *world = advance.world;
    let mut final_season = advance.season;
    let results = results
        .iter()
        .map(|result| (result.game_id.as_str(), result))
        .collect::<BTreeMap<_, _>>();
    for game in &mut final_season.schedule.games {
        let result = results
            .get(game.id.as_str())
            .ok_or_else(|| SoakError::Invariant(format!("missing result for {}", game.id)))?;
        game.status = GameStatus::Final;
        game.result = Some(GameResult {
            home_score: result.home.points,
            away_score: result.away.points,
        });
    }
    final_season.standings.entries = standings_from_schedule(&final_season);
    final_season.revision = final_season
        .revision
        .checked_add(results.len() as u64)
        .ok_or_else(|| SoakError::Invariant("season revision overflow".to_owned()))?;
    final_season = final_season.canonicalize();
    final_season.validate(&world.universe, &world.ruleset)?;
    Ok(final_season)
}

fn standings_from_schedule(season: &SeasonSnapshot) -> Vec<StandingEntry> {
    let mut standings = season
        .standings
        .entries
        .iter()
        .map(|entry| {
            (
                entry.program_id.clone(),
                StandingEntry::empty(entry.program_id.clone()),
            )
        })
        .collect::<BTreeMap<_, _>>();
    for game in &season.schedule.games {
        let result = game
            .result
            .as_ref()
            .expect("final harness schedule contains results");
        let conference = u16::from(game.is_conference_game());
        let home_won = result.home_score > result.away_score;
        let home = standings
            .get_mut(&game.home_program_id)
            .expect("home program standing");
        home.points_for += u32::from(result.home_score);
        home.points_against += u32::from(result.away_score);
        home.wins += u16::from(home_won);
        home.losses += u16::from(!home_won);
        home.conference_wins += conference * u16::from(home_won);
        home.conference_losses += conference * u16::from(!home_won);
        let away = standings
            .get_mut(&game.away_program_id)
            .expect("away program standing");
        away.points_for += u32::from(result.away_score);
        away.points_against += u32::from(result.home_score);
        away.wins += u16::from(!home_won);
        away.losses += u16::from(home_won);
        away.conference_wins += conference * u16::from(!home_won);
        away.conference_losses += conference * u16::from(home_won);
    }
    standings.into_values().collect()
}

fn audit_season_aggregates(season: &SeasonSnapshot) -> bool {
    let games = season.schedule.games.len() as u64;
    let wins = season
        .standings
        .entries
        .iter()
        .map(|entry| u64::from(entry.wins))
        .sum::<u64>();
    let losses = season
        .standings
        .entries
        .iter()
        .map(|entry| u64::from(entry.losses))
        .sum::<u64>();
    let points_for = season
        .standings
        .entries
        .iter()
        .map(|entry| u64::from(entry.points_for))
        .sum::<u64>();
    let points_against = season
        .standings
        .entries
        .iter()
        .map(|entry| u64::from(entry.points_against))
        .sum::<u64>();
    wins == games
        && losses == games
        && points_for == points_against
        && season
            .schedule
            .games
            .iter()
            .all(|game| game.status == GameStatus::Final && game.result.is_some())
}

fn simulate_detailed_samples(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    season: &SeasonSnapshot,
    count: usize,
) -> Result<Vec<sim_models::DetailedGameResult>, SoakError> {
    let players = basketball
        .players
        .iter()
        .map(|player| (player.id.clone(), player))
        .collect::<BTreeMap<_, _>>();
    let rosters = basketball
        .rosters
        .iter()
        .map(|roster| (roster.program_id.clone(), roster))
        .collect::<BTreeMap<_, _>>();
    let coaches = basketball
        .coaches
        .iter()
        .map(|coach| (coach.id.clone(), coach))
        .collect::<BTreeMap<_, _>>();
    season
        .schedule
        .games
        .iter()
        .take(count)
        .map(|game| {
            let input = DetailedGameInput {
                schema_version: DETAILED_GAME_SCHEMA_VERSION,
                game_id: game.id.clone(),
                save_seed: world.save_seed.clone(),
                regulation_periods: world.ruleset.game.regulation_periods,
                period_seconds: u16::from(world.ruleset.game.period_minutes) * 60,
                overtime_seconds: u16::from(world.ruleset.game.overtime_minutes) * 60,
                shot_clock_seconds: world.ruleset.game.shot_clock_seconds,
                home: detailed_team(&game.home_program_id, &rosters, &players, &coaches)?,
                away: detailed_team(&game.away_program_id, &rosters, &players, &coaches)?,
            };
            Ok(sim_core::simulate_detailed_game(&input)?)
        })
        .collect()
}

fn detailed_team(
    program_id: &ProgramId,
    rosters: &BTreeMap<ProgramId, &sim_models::ProgramRoster>,
    players: &BTreeMap<sim_models::PlayerId, &sim_models::Player>,
    coaches: &BTreeMap<sim_models::CoachId, &sim_models::Coach>,
) -> Result<GameTeamInput, SoakError> {
    let roster = rosters
        .get(program_id)
        .ok_or_else(|| SoakError::Invariant(format!("missing roster for {program_id}")))?;
    let coach = coaches
        .get(&roster.head_coach_id)
        .ok_or_else(|| SoakError::Invariant(format!("missing coach for {program_id}")))?;
    let game_players = roster
        .player_ids
        .iter()
        .map(|player_id| {
            let player = players
                .get(player_id)
                .ok_or_else(|| SoakError::Invariant(format!("missing player {player_id}")))?;
            Ok(GamePlayerInput {
                id: player.id.clone(),
                positions: player.positions.clone(),
                attributes: player.attributes.clone(),
                tendencies: player.tendencies.clone(),
                initial_fatigue: Scale100::new(0).map_err(|error| {
                    SoakError::Invariant(format!("invalid fatigue constant: {error}"))
                })?,
            })
        })
        .collect::<Result<Vec<_>, SoakError>>()?;
    let starters = std::array::from_fn(|index| game_players[index].id.clone());
    Ok(GameTeamInput {
        rotation: None,
        program_id: program_id.clone(),
        players: game_players,
        starters,
        strategy: GameStrategy {
            pace: coach.pace_preference,
            offense: coach.preferred_offense,
            defense: coach.preferred_defense,
            three_point_emphasis: Scale100::new(50)
                .map_err(|error| SoakError::Invariant(error.to_string()))?,
            rim_pressure: Scale100::new(50)
                .map_err(|error| SoakError::Invariant(error.to_string()))?,
            defensive_pressure: Scale100::new(50)
                .map_err(|error| SoakError::Invariant(error.to_string()))?,
        },
    })
}

fn persist_checkpoint(
    path: &Path,
    results: &[SimulateGameResult],
    seed: u64,
    season_year: u16,
    batch_size: usize,
) -> Result<(), SoakError> {
    let mut store = sim_world::SaveStore::open(path)?;
    store.create_generated_world(seed, season_year)?;
    for batch in results.chunks(batch_size) {
        store.persist_game_results(batch)?;
    }
    if !store.journal_mode()?.eq_ignore_ascii_case("wal") {
        return Err(SoakError::Invariant(
            "checkpoint did not use WAL while open".to_owned(),
        ));
    }
    drop(store);
    Ok(())
}

fn reopen_checkpoint(
    path: &Path,
    results: &[SimulateGameResult],
    expected_programs: usize,
) -> Result<bool, SoakError> {
    let store = sim_world::SaveStore::open(path)?;
    let world = store
        .load_world_snapshot()?
        .ok_or_else(|| SoakError::Invariant("checkpoint world snapshot is missing".to_owned()))?;
    let basketball = store.load_basketball_snapshot()?.ok_or_else(|| {
        SoakError::Invariant("checkpoint basketball snapshot is missing".to_owned())
    })?;
    let season = store
        .load_season_snapshot()?
        .ok_or_else(|| SoakError::Invariant("checkpoint season snapshot is missing".to_owned()))?;
    let representative_results =
        [results.first(), results.last()]
            .into_iter()
            .flatten()
            .all(|expected| {
                store
                    .load_game_result(&expected.game_id)
                    .is_ok_and(|loaded| loaded.as_ref() == Some(expected))
            });
    Ok(world.universe.programs.len() == expected_programs
        && basketball.rosters.len() == expected_programs
        && season.schedule.games.len() == results.len()
        && representative_results)
}

fn verify_newest_recovery(
    storage: &StorageCoordinator,
    artifact_root: &Path,
    support: SchemaSupport,
    verifier: &SaveCheckpointVerifier,
    expected_year: u16,
) -> Result<bool, SoakError> {
    let selection = storage.select_newest_valid_backup(support, verifier)?;
    let Some(record) = selection.selected else {
        return Ok(false);
    };
    let relative_target = PathBuf::from("recovery/latest.sqlite");
    let plan = storage.preview_restore(&record, &relative_target, support, verifier)?;
    storage.execute_restore(&plan, support, verifier)?;
    let restored = sim_world::SaveStore::open(&artifact_root.join(relative_target))?;
    let world = restored.load_world_snapshot()?;
    Ok(selection.rejected.is_empty()
        && world.is_some_and(|world| world.calendar.season_year == expected_year))
}

fn write_json(path: &Path, value: &impl Serialize) -> Result<(), SoakError> {
    let bytes = serde_json::to_vec(value)?;
    fs::write(path, bytes).map_err(|source| SoakError::Io {
        path: path.to_path_buf(),
        source,
    })
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Result<T, SoakError> {
    let bytes = fs::read(path).map_err(|source| SoakError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    Ok(serde_json::from_slice(&bytes)?)
}

fn measure_artifact(root: &Path, path: &Path) -> Result<ArtifactMeasurement, SoakError> {
    let relative = path
        .strip_prefix(root)
        .map_err(|_| SoakError::Invariant("artifact escaped declared root".to_owned()))?;
    let byte_length = path
        .metadata()
        .map_err(|source| SoakError::Io {
            path: path.to_path_buf(),
            source,
        })?
        .len();
    let mut file = File::open(path).map_err(|source| SoakError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    let mut hasher = blake3::Hasher::new();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|source| SoakError::Io {
            path: path.to_path_buf(),
            source,
        })?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(ArtifactMeasurement {
        relative_path: relative.to_string_lossy().replace('\\', "/"),
        byte_length,
        blake3: hasher.finalize().to_hex().to_string(),
    })
}

fn serialized_size(value: &impl Serialize) -> Result<u64, SoakError> {
    Ok(u64::try_from(serde_json::to_vec(value)?.len()).unwrap_or(u64::MAX))
}

fn push_check(report: &mut SoakReport, id: &str, outcome: CheckOutcome, detail: String) {
    report.checks.push(CheckRecord {
        id: id.to_owned(),
        outcome,
        evidence: Vec::new(),
        detail,
    });
}

const fn passed(value: bool) -> CheckOutcome {
    if value {
        CheckOutcome::Passed
    } else {
        CheckOutcome::Failed
    }
}
