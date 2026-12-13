use std::collections::{BTreeMap, BTreeSet};

use sim_careers::{
    CAREERS_SCHEMA_VERSION, CareerHistoryRecord, CareersAction, CareersAuthorityMode,
    CareersPlayerShard, CareersProductionContext, CareersShardAction, CareersShardContext,
    CareersShardPlanRequest, CareersState, ProgramHistoryCursor, RetentionActionKind,
    RetentionProposal, at_risk_inputs, canonical_calendar, canonical_draft_inputs,
    canonical_player, player_career_digest,
};

fn full_state(seed: u64, day: u16) -> CareersState {
    let mut state =
        CareersState::new("shard-equivalence-v1", seed, day, canonical_calendar()).expect("state");
    state.production_context = Some(production_context());
    state.players.insert(
        "player-1".to_owned(),
        canonical_player("player-1", "program-1", at_risk_inputs()),
    );
    state.program_history.insert(
        "program-1".to_owned(),
        vec![
            program_event(0, 4, "baseline-role"),
            program_event(1, 7, "baseline-development"),
        ],
    );
    state.validate().expect("full state");
    state
}

fn production_context() -> CareersProductionContext {
    CareersProductionContext {
        source_save_id: "save-1".to_owned(),
        source_world_revision: 3,
        source_basketball_revision: 5,
        season_id: "season-2026".to_owned(),
        season_year: 2026,
        controlled_program_id: "program-1".to_owned(),
        controlled_coach_id: "coach-1".to_owned(),
        authority_mode: CareersAuthorityMode::Program,
    }
}

fn program_event(sequence: u32, day: u16, event: &str) -> CareerHistoryRecord {
    CareerHistoryRecord {
        sequence,
        day,
        player_id: "player-1".to_owned(),
        program_id: "program-1".to_owned(),
        counterparty_program_id: None,
        event: event.to_owned(),
        explanations: vec![format!("{event} explanation")],
    }
}

fn shard(state: &CareersState) -> CareersPlayerShard {
    let player = state.players["player-1"].clone();
    CareersPlayerShard {
        context: CareersShardContext {
            schema_version: CAREERS_SCHEMA_VERSION,
            simulation_version: state.simulation_version.clone(),
            seed: state.seed,
            day: state.day,
            calendar: state.calendar.clone(),
            production_context: state
                .production_context
                .clone()
                .expect("production context"),
            authority_revision: 7,
            program_ids: BTreeSet::from(["program-1".to_owned()]),
        },
        player_revision: 3,
        player_digest: player_career_digest(&player).expect("player digest"),
        player,
        program_cursors: BTreeMap::from([(
            "program-1".to_owned(),
            ProgramHistoryCursor {
                program_id: "program-1".to_owned(),
                program_revision: 11,
                next_sequence: u32::try_from(state.program_history["program-1"].len())
                    .expect("history sequence"),
                last_event_day: state.program_history["program-1"]
                    .last()
                    .map(|record| record.day),
                history_digest: "a".repeat(64),
            },
        )]),
    }
}

fn retention_action() -> CareersShardAction {
    CareersShardAction::ApplyRetention {
        player_id: "player-1".to_owned(),
        program_id: "program-1".to_owned(),
        proposal: RetentionProposal {
            kind: RetentionActionKind::DiscussRolePath,
            quality: 850,
            attention_cost: 20,
            quoted_terms: None,
            market_reference_guarantee: None,
        },
    }
}

fn request(shard: &CareersPlayerShard, action: CareersShardAction) -> CareersShardPlanRequest {
    CareersShardPlanRequest {
        schema_version: CAREERS_SCHEMA_VERSION,
        expected_authority_revision: shard.context.authority_revision,
        expected_player_revision: shard.player_revision,
        expected_player_digest: shard.player_digest.clone(),
        action,
    }
}

#[test]
fn retention_plan_is_byte_equal_to_full_engine_and_continues_program_sequence() {
    for seed in [1, 44, 8675309] {
        let mut full = full_state(seed, 10);
        let shard = shard(&full);
        let plan = shard
            .plan_transition(&request(&shard, retention_action()))
            .expect("retention shard plan");
        let previous_program_len = full.program_history["program-1"].len();
        let result = full
            .apply_action(CareersAction::ApplyRetention {
                action_id: format!("retention-{seed}"),
                player_id: "player-1".to_owned(),
                program_id: "program-1".to_owned(),
                proposal: match retention_action() {
                    CareersShardAction::ApplyRetention { proposal, .. } => proposal,
                    _ => unreachable!(),
                },
            })
            .expect("full retention");

        assert_eq!(
            serde_json::to_vec(&plan.result).expect("plan result bytes"),
            serde_json::to_vec(&result).expect("full result bytes")
        );
        assert_eq!(
            serde_json::to_vec(&plan.player).expect("plan player bytes"),
            serde_json::to_vec(&full.players["player-1"]).expect("full player bytes")
        );
        assert_eq!(plan.previous_player_revision, 3);
        assert_eq!(plan.player_revision, 4);
        assert_eq!(plan.authority_revision, 8);
        assert_eq!(
            plan.player_digest,
            player_career_digest(&full.players["player-1"]).expect("full player digest")
        );
        assert_eq!(plan.program_history_appends.len(), 1);
        let appended = &full.program_history["program-1"][previous_program_len];
        assert_eq!(
            serde_json::to_vec(&plan.program_history_appends[0]).expect("planned event bytes"),
            serde_json::to_vec(appended).expect("full event bytes")
        );
        assert_eq!(
            plan.program_history_appends[0].sequence,
            u32::try_from(previous_program_len).expect("sequence")
        );
        assert_eq!(plan.program_history_appends[0].day, 10);
    }
}

#[test]
fn mock_draft_plan_is_byte_equal_and_emits_no_program_history() {
    for seed in [5, 99, 8675309] {
        let mut full = full_state(seed, 80);
        let shard = shard(&full);
        let action = CareersShardAction::UpdateMockDraft {
            player_id: "player-1".to_owned(),
            evaluation_id: format!("mock-{seed}"),
            inputs: canonical_draft_inputs(),
        };
        let plan = shard
            .plan_transition(&request(&shard, action.clone()))
            .expect("mock shard plan");
        let result = full
            .apply_action(CareersAction::UpdateMockDraft {
                action_id: format!("mock-action-{seed}"),
                player_id: "player-1".to_owned(),
                evaluation_id: match action {
                    CareersShardAction::UpdateMockDraft { evaluation_id, .. } => evaluation_id,
                    _ => unreachable!(),
                },
                inputs: canonical_draft_inputs(),
            })
            .expect("full mock update");
        assert_eq!(
            serde_json::to_vec(&plan.result).expect("plan result bytes"),
            serde_json::to_vec(&result).expect("full result bytes")
        );
        assert_eq!(
            serde_json::to_vec(&plan.player).expect("plan player bytes"),
            serde_json::to_vec(&full.players["player-1"]).expect("full player bytes")
        );
        assert!(plan.program_history_appends.is_empty());
    }
}

#[test]
fn shard_cas_chronology_and_transition_failures_match_full_rules() {
    let full = full_state(44, 10);
    let base_shard = shard(&full);
    let mut stale = request(&base_shard, retention_action());
    stale.expected_player_digest = "b".repeat(64);
    assert!(matches!(
        base_shard.plan_transition(&stale),
        Err(sim_careers::CareersError::ShardConflict(_))
    ));

    let mut future_cursor = base_shard.clone();
    future_cursor
        .program_cursors
        .get_mut("program-1")
        .expect("cursor")
        .last_event_day = Some(11);
    assert!(matches!(
        future_cursor.plan_transition(&request(&future_cursor, retention_action())),
        Err(sim_careers::CareersError::InvalidModel(_))
    ));

    let mut missing_cursor = base_shard.clone();
    missing_cursor.program_cursors.clear();
    assert!(matches!(
        missing_cursor.plan_transition(&request(&missing_cursor, retention_action())),
        Err(sim_careers::CareersError::InvalidModel(_))
    ));

    let mut full_after_draft = full_state(44, 120);
    let shard_after_draft = shard(&full_after_draft);
    let shard_error = shard_after_draft
        .plan_transition(&request(
            &shard_after_draft,
            CareersShardAction::UpdateMockDraft {
                player_id: "player-1".to_owned(),
                evaluation_id: "too-late".to_owned(),
                inputs: canonical_draft_inputs(),
            },
        ))
        .expect_err("shard mock must reject draft day");
    let full_error = full_after_draft
        .apply_action(CareersAction::UpdateMockDraft {
            action_id: "too-late".to_owned(),
            player_id: "player-1".to_owned(),
            evaluation_id: "too-late".to_owned(),
            inputs: canonical_draft_inputs(),
        })
        .expect_err("full mock must reject draft day");
    assert_eq!(shard_error, full_error);

    let mut full_wrong_program = full_state(44, 10);
    let wrong_program_shard = shard(&full_wrong_program);
    let shard_error = wrong_program_shard
        .plan_transition(&request(
            &wrong_program_shard,
            CareersShardAction::ApplyRetention {
                player_id: "player-1".to_owned(),
                program_id: "other-program".to_owned(),
                proposal: match retention_action() {
                    CareersShardAction::ApplyRetention { proposal, .. } => proposal,
                    _ => unreachable!(),
                },
            },
        ))
        .expect_err("shard retention must reject wrong program");
    let full_error = full_wrong_program
        .apply_action(CareersAction::ApplyRetention {
            action_id: "wrong-program".to_owned(),
            player_id: "player-1".to_owned(),
            program_id: "other-program".to_owned(),
            proposal: match retention_action() {
                CareersShardAction::ApplyRetention { proposal, .. } => proposal,
                _ => unreachable!(),
            },
        })
        .expect_err("full retention must reject wrong program");
    assert_eq!(shard_error, full_error);
}
