use std::collections::BTreeMap;

use sim_models::{PlayerId, ProgramId, SeasonId};
use sim_recruiting::{
    BoardPriority, CommitmentState, ExpectedRole, InterestDimension, PitchCoach, PriorityVector,
    RecruitingAction, RecruitingCycleContext, RecruitingError, RecruitingPool,
    RecruitingProspectIdentity, RecruitingState, ScoutingEvidence,
    advance_production_recruiting_week, canonical_offer, canonical_prospect, uniform_fit,
};

const SCHOOL: &str = "prg_00000001";
const PLAYER: &str = "ply_00000001";

fn cycle(anchor_day: u16) -> RecruitingState {
    let mut state = RecruitingState::new("recruiting-production-v2", "ssn_00000001", 905);
    let mut prospect = canonical_prospect(
        PLAYER,
        RecruitingPool::TransferPortal,
        "PG",
        750,
        PriorityVector {
            development: 100,
            academics: 10,
            ..PriorityVector::default()
        },
        50,
    );
    prospect.canonical_player_id = Some(PlayerId::new(PLAYER).unwrap());
    prospect.identity = Some(RecruitingProspectIdentity {
        first_name: "Bill".into(),
        last_name: "Davis".into(),
        height_inches: 73,
        weight_pounds: 190,
        class_label: "Transfer".into(),
        archetype: "Shooter".into(),
    });
    for action in [
        RecruitingAction::AddProspect { prospect },
        RecruitingAction::ConfigureProgram {
            program_id: SCHOOL.into(),
            weekly_attention_budget: 15,
            visit_budget: 1,
        },
        RecruitingAction::AddToBoard {
            program_id: SCHOOL.into(),
            prospect_id: PLAYER.into(),
            priority: BoardPriority::Priority,
        },
        RecruitingAction::SetProgramFit {
            program_id: SCHOOL.into(),
            prospect_id: PLAYER.into(),
            fit: uniform_fit(500),
        },
    ] {
        state.apply_action(action).unwrap();
    }
    state.production_context = Some(RecruitingCycleContext {
        season_id: SeasonId::new(state.cycle_id.clone()).unwrap(),
        season_year: 2026,
        user_program_id: ProgramId::new(SCHOOL).unwrap(),
        anchor_day,
        offseason_end_day: Some(119),
        legacy_resume_week: None,
        offenses: BTreeMap::new(),
        projected_vacancies: BTreeMap::from([(SCHOOL.into(), 1)]),
    });
    state.validate().unwrap();
    state
}

fn pitch(coach: PitchCoach, theme: InterestDimension) -> RecruitingAction {
    RecruitingAction::Pitch {
        program_id: SCHOOL.into(),
        prospect_id: PLAYER.into(),
        points: 10,
        coach,
        theme,
    }
}

fn scout() -> RecruitingAction {
    RecruitingAction::Scout {
        program_id: SCHOOL.into(),
        prospect_id: PLAYER.into(),
        evaluator_skill: 82,
        sample_quality: 78,
        competition_translation: 74,
        access: 76,
        evidence: vec![
            ScoutingEvidence::Film,
            ScoutingEvidence::Live,
            ScoutingEvidence::Data,
        ],
    }
}

fn offer() -> RecruitingAction {
    RecruitingAction::SubmitOffer {
        prospect_id: PLAYER.into(),
        offer: canonical_offer(SCHOOL, 20_000_000, ExpectedRole::Starter, vec![]),
    }
}

fn withdraw() -> RecruitingAction {
    RecruitingAction::WithdrawOffer {
        program_id: SCHOOL.into(),
        prospect_id: PLAYER.into(),
    }
}

#[test]
fn scouting_and_targeted_pitches_share_one_budget() {
    let mut state = cycle(0);
    let before = state.evaluate_interest(PLAYER, SCHOOL).unwrap().total;
    state.apply_action(scout()).unwrap();
    assert_eq!(
        before,
        state.evaluate_interest(PLAYER, SCHOOL).unwrap().total
    );
    assert_eq!(state.pending_interest(PLAYER, SCHOOL), 0);
    let after_scout = state.clone();
    assert!(state.apply_action(scout()).is_err());
    assert_eq!(state, after_scout);
    let test_pitch = |coach, theme| {
        let mut copy = after_scout.clone();
        copy.apply_action(pitch(coach, theme)).unwrap();
        let impact = copy.prospects[PLAYER].courtships[SCHOOL]
            .last_pitch
            .as_ref()
            .unwrap()
            .impact;
        assert_eq!(
            copy.evaluate_interest(PLAYER, SCHOOL).unwrap().total,
            before
        );
        assert_eq!(copy.pending_interest(PLAYER, SCHOOL), impact);
        impact
    };
    let aligned = test_pitch(PitchCoach::Assistant, InterestDimension::Development);
    assert!(aligned > test_pitch(PitchCoach::HeadCoach, InterestDimension::Development));
    assert!(aligned > test_pitch(PitchCoach::Assistant, InterestDimension::Academics));
    let action = pitch(PitchCoach::Assistant, InterestDimension::Development);
    state.apply_action(action.clone()).unwrap();
    assert_eq!(state.boards[SCHOOL].entries[PLAYER].attention_this_week, 15);
    let snapshot = state.clone();
    assert!(matches!(
        state.apply_action(action),
        Err(RecruitingError::AttentionBudgetExceeded { .. })
    ));
    assert_eq!(state, snapshot);
}

#[test]
fn mixed_attention_survives_reload_and_posts_once_at_the_weekly_checkpoint() {
    let mut state = cycle(0);
    advance_production_recruiting_week(&mut state, vec![]).unwrap();
    let before = state.evaluate_interest(PLAYER, SCHOOL).unwrap().total;
    state
        .apply_action(pitch(PitchCoach::Assistant, InterestDimension::Development))
        .unwrap();
    let pitch_gain = state.pending_interest(PLAYER, SCHOOL);
    state
        .apply_action(RecruitingAction::AllocateAttention {
            program_id: SCHOOL.into(),
            prospect_id: PLAYER.into(),
            points: 5,
        })
        .unwrap();
    // The next five points earn 5 × 15 momentum and 25 relationship.
    let gain = pitch_gain + 100;
    assert_eq!(state.pending_interest(PLAYER, SCHOOL), gain);
    assert_eq!(
        state.evaluate_interest(PLAYER, SCHOOL).unwrap().total,
        before
    );
    let mut restored: RecruitingState =
        serde_json::from_slice(&serde_json::to_vec(&state).unwrap()).unwrap();
    assert_eq!(
        restored.authoritative_digest().unwrap(),
        state.authoritative_digest().unwrap()
    );
    assert_eq!(restored.pending_interest(PLAYER, SCHOOL), gain);
    // A failed resolution must leave the entire week's work intact.
    assert!(
        advance_production_recruiting_week(
            &mut restored,
            vec![RecruitingAction::AllocateAttention {
                program_id: "prg_missing".into(),
                prospect_id: PLAYER.into(),
                points: 1,
            }]
        )
        .is_err()
    );
    assert_eq!(restored, state);
    advance_production_recruiting_week(&mut restored, vec![]).unwrap();
    assert_eq!(restored.pending_interest(PLAYER, SCHOOL), 0);
    let entry = &restored.boards[SCHOOL].entries[PLAYER];
    assert_eq!(entry.attention_this_week, 0);
    assert_eq!(entry.total_attention, 15);
    let resolved = &restored.prospects[PLAYER].courtships[SCHOOL];
    let recap = resolved.last_week.as_ref().unwrap();
    assert_eq!(recap.previous_score, before);
    assert_eq!(recap.score, before + gain);
    let retained = resolved.momentum * 60 / 100 + resolved.relationship * 97 / 100;
    advance_production_recruiting_week(&mut restored, vec![]).unwrap();
    assert_eq!(
        restored.evaluate_interest(PLAYER, SCHOOL).unwrap().total,
        before + retained
    );
}

#[test]
fn previously_applied_midweek_points_are_not_replayed_and_new_ones_respect_caps() {
    let mut state = cycle(0);
    let before = state.evaluate_interest(PLAYER, SCHOOL).unwrap().total;
    // A pre-change save can contain both a pitch and spent attention without
    // a queue. Non-production actions still follow that immediate path.
    let context = state.production_context.take();
    state
        .apply_action(pitch(PitchCoach::Assistant, InterestDimension::Development))
        .unwrap();
    state.production_context = context;
    let json = serde_json::to_string(&state).unwrap();
    assert!(!json.contains("pending_attention"));
    let mut restored: RecruitingState = serde_json::from_str(&json).unwrap();
    let previous = &restored.prospects[PLAYER].courtships[SCHOOL];
    let retained = previous.momentum * 60 / 100 + previous.relationship * 97 / 100;
    assert_eq!(restored.pending_interest(PLAYER, SCHOOL), 0);
    advance_production_recruiting_week(&mut restored, vec![]).unwrap();
    assert_eq!(
        restored.evaluate_interest(PLAYER, SCHOOL).unwrap().total,
        before + retained
    );

    let current = restored
        .prospects
        .get_mut(PLAYER)
        .unwrap()
        .courtships
        .get_mut(SCHOOL)
        .unwrap();
    current.momentum = 1000;
    current.relationship = 1000;
    restored
        .apply_action(pitch(PitchCoach::Assistant, InterestDimension::Development))
        .unwrap();
    // Prior work decays to 600 and 970, leaving room for exactly 430.
    assert_eq!(restored.pending_interest(PLAYER, SCHOOL), 430);
    advance_production_recruiting_week(&mut restored, vec![]).unwrap();
    assert_eq!(
        restored.evaluate_interest(PLAYER, SCHOOL).unwrap().total,
        before + 2000
    );
}

#[test]
fn dropping_a_target_clears_only_the_replacement_assignment() {
    let mut state = cycle(0);
    let incumbent = "ply_00000099";
    state
        .boards
        .get_mut(SCHOOL)
        .unwrap()
        .entries
        .get_mut(PLAYER)
        .unwrap()
        .replacement_for = Some(incumbent.into());
    state
        .apply_action(pitch(PitchCoach::Assistant, InterestDimension::Development))
        .unwrap();
    let mut restored: RecruitingState =
        serde_json::from_slice(&serde_json::to_vec(&state).unwrap()).unwrap();
    assert_eq!(
        restored.boards[SCHOOL].entries[PLAYER]
            .replacement_for
            .as_deref(),
        Some(incumbent)
    );
    restored
        .apply_action(RecruitingAction::RemoveFromBoard {
            program_id: SCHOOL.into(),
            prospect_id: PLAYER.into(),
        })
        .unwrap();
    let entry = &restored.boards[SCHOOL].entries[PLAYER];
    assert!(entry.replacement_for.is_none());
    assert!(!entry.active);
    assert_eq!(entry.attention_this_week, 10);
    assert!(restored.pending_interest(PLAYER, SCHOOL) > 0);
}

#[test]
fn withdraw_preserves_visit_gains_and_only_scheduled_visits_can_be_refunded_once() {
    let mut state = cycle(0);
    let schedule = RecruitingAction::ScheduleVisit {
        program_id: SCHOOL.into(),
        prospect_id: PLAYER.into(),
        visit_id: "early".into(),
        scheduled_week: 1,
        themes: vec![
            InterestDimension::PlayingTime,
            InterestDimension::Development,
        ],
    };
    let cancel = RecruitingAction::CancelVisit {
        program_id: SCHOOL.into(),
        prospect_id: PLAYER.into(),
        visit_id: "early".into(),
    };
    state.apply_action(schedule.clone()).unwrap();
    assert_eq!(state.boards[SCHOOL].visits_remaining, 0);
    state.apply_action(cancel.clone()).unwrap();
    assert!(state.apply_action(cancel.clone()).is_err());
    assert_eq!(state.boards[SCHOOL].visits_remaining, 1);
    state.apply_action(schedule).unwrap();
    state.apply_action(offer()).unwrap();
    assert_eq!(
        state.prospects[PLAYER].courtships[SCHOOL].fit.compensation,
        1000
    );
    assert!(state.apply_action(offer()).is_err());
    advance_production_recruiting_week(&mut state, vec![]).unwrap();
    state
        .apply_action(RecruitingAction::CompleteScheduledVisit {
            program_id: SCHOOL.into(),
            prospect_id: PLAYER.into(),
            visit_id: "early".into(),
            presentation_quality: 84,
            coach_involvement: 88,
        })
        .unwrap();
    assert!(state.apply_action(cancel).is_err());
    state.apply_action(withdraw()).unwrap();
    let courtship = &state.prospects[PLAYER].courtships[SCHOOL];
    assert!(courtship.offer.is_none());
    assert_eq!(courtship.fit.compensation, 500);
    assert!(courtship.fit.playing_time > 500 && courtship.fit.playing_time < 600);
    assert!(courtship.fit.development > 500);
    assert!(state.apply_action(withdraw()).is_err());
}

#[test]
fn week_recap_includes_user_actions_and_stops_at_enrollment() {
    let mut state = cycle(0);
    advance_production_recruiting_week(&mut state, vec![]).unwrap();
    let initial = state.evaluate_interest(PLAYER, SCHOOL).unwrap().total;
    state
        .apply_action(pitch(PitchCoach::Assistant, InterestDimension::Development))
        .unwrap();
    state.apply_action(offer()).unwrap();
    advance_production_recruiting_week(&mut state, vec![]).unwrap();
    let mut state: RecruitingState =
        serde_json::from_slice(&serde_json::to_vec(&state).unwrap()).unwrap();
    let change = state.prospects[PLAYER].courtships[SCHOOL]
        .last_week
        .as_ref()
        .unwrap();
    assert_eq!(change.previous_score, initial);
    assert!(change.score > initial);
    assert_eq!(
        change.score,
        state.evaluate_interest(PLAYER, SCHOOL).unwrap().total
    );
    assert!(matches!(
        state.prospects[PLAYER].commitment,
        CommitmentState::SoftVerbal { .. }
    ));
    assert!(state.apply_action(withdraw()).is_err());
    for _ in 3..=4 {
        advance_production_recruiting_week(&mut state, vec![]).unwrap();
    }
    assert!(matches!(
        state.prospects[PLAYER].commitment,
        CommitmentState::Signed { .. }
    ));
    let signed = state.clone();
    assert!(state.apply_action(scout()).is_err());
    assert!(
        state
            .apply_action(pitch(PitchCoach::HeadCoach, InterestDimension::Prestige))
            .is_err()
    );
    assert_eq!(state, signed);
    advance_production_recruiting_week(&mut state, vec![]).unwrap();
    assert!(matches!(
        state.prospects[PLAYER].commitment,
        CommitmentState::Enrolled { .. }
    ));
    advance_production_recruiting_week(&mut state, vec![]).unwrap();
    assert!(
        state.prospects[PLAYER].courtships[SCHOOL]
            .last_week
            .is_none()
    );
}

#[test]
fn transfer_window_closes_in_the_offseason_and_existing_saves_keep_their_deadlines() {
    let mut state = cycle(0);
    assert_eq!(state.signing_week(RecruitingPool::TransferPortal), 4);
    assert_eq!(state.signing_week(RecruitingPool::JuniorCollege), 5);
    assert_eq!(state.signing_week(RecruitingPool::International), 5);
    assert_eq!(state.signing_week(RecruitingPool::HighSchool), 6);
    assert_eq!(cycle(105).signing_week(RecruitingPool::TransferPortal), 2);
    assert_eq!(cycle(105).signing_week(RecruitingPool::HighSchool), 2);
    assert_eq!(cycle(113).signing_week(RecruitingPool::TransferPortal), 0);
    assert_eq!(cycle(113).signing_week(RecruitingPool::HighSchool), 0);
    let mut late = cycle(160);
    assert!(
        RecruitingPool::ALL
            .iter()
            .all(|pool| late.signing_week(*pool) == 0)
    );
    let closed = cycle(287);
    assert!(
        RecruitingPool::ALL
            .iter()
            .all(|pool| closed.signing_week(*pool) == 0)
    );
    assert!(late.apply_action(offer()).is_err());
    assert!(late.apply_action(scout()).is_err());
    state.simulation_version = "recruiting-production-v1".into();
    state.production_context.as_mut().unwrap().offseason_end_day = None;
    let legacy = serde_json::to_string(&state).unwrap();
    for field in [
        "pending_attention",
        "replacement_for",
        "last_pitch",
        "last_week",
        "pre_offer_fit",
        "offseason_end_day",
        "legacy_resume_week",
    ] {
        assert!(!legacy.contains(field));
    }
    let restored: RecruitingState = serde_json::from_str(&legacy).unwrap();
    assert_eq!(restored.signing_week(RecruitingPool::HighSchool), 15);
    assert_eq!(
        restored.authoritative_digest().unwrap(),
        state.authoritative_digest().unwrap()
    );
}

#[test]
fn android_v1_resumes_missed_juco_race_and_visit_without_moving_future_deadlines() {
    let mut state = cycle(0);
    state.simulation_version = "recruiting-production-v1".into();
    state.production_context.as_mut().unwrap().offseason_end_day = None;
    state.prospects.get_mut(PLAYER).unwrap().prospect.pool = RecruitingPool::JuniorCollege;
    state.week = 7;
    let mut early = state.clone();
    early.apply_action(RecruitingAction::AdvanceWeek).unwrap();
    assert_eq!(early.signing_week(RecruitingPool::JuniorCollege), 8);
    state.week = 25;
    let before = state.evaluate_interest(PLAYER, SCHOOL).unwrap().total;
    assert_eq!(state.signing_week(RecruitingPool::JuniorCollege), 41);
    state.apply_action(offer()).unwrap();
    state
        .apply_action(RecruitingAction::ScheduleVisit {
            program_id: SCHOOL.into(),
            prospect_id: PLAYER.into(),
            visit_id: "legacy".into(),
            scheduled_week: 26,
            themes: vec![InterestDimension::Development],
        })
        .unwrap();
    state
        .apply_action(pitch(PitchCoach::Assistant, InterestDimension::Development))
        .unwrap();
    advance_production_recruiting_week(&mut state, vec![]).unwrap();
    let mut restored: RecruitingState =
        serde_json::from_str(&serde_json::to_string(&state).unwrap()).unwrap();
    assert_eq!(restored.signing_week(RecruitingPool::JuniorCollege), 41);
    restored
        .apply_action(RecruitingAction::CompleteScheduledVisit {
            program_id: SCHOOL.into(),
            prospect_id: PLAYER.into(),
            visit_id: "legacy".into(),
            presentation_quality: 84,
            coach_involvement: 88,
        })
        .unwrap();
    let movement = restored.prospects[PLAYER].courtships[SCHOOL]
        .last_week
        .as_ref()
        .unwrap();
    assert_eq!(movement.previous_score, before);
    assert_ne!(movement.score, before);
    assert!(
        restored.prospects[PLAYER].courtships[SCHOOL]
            .offer
            .is_some()
    );
}

#[test]
fn market_floor_counts_guarantees_only_and_role_and_nil_move_the_race() {
    use sim_recruiting::CourtRole;
    let mut state = cycle(0);
    let prospect = &state.prospects[PLAYER].prospect;
    assert_eq!(
        (prospect.market_cents(), prospect.minimum_cents()),
        (20_000_000, 10_000_000)
    );
    state
        .production_context
        .as_mut()
        .unwrap()
        .offenses
        .insert(SCHOOL.into(), sim_models::OffensiveSystem::PickAndRollHeavy);
    let bid = |amount, role| {
        let mut terms = canonical_offer(SCHOOL, amount, ExpectedRole::Rotation, vec![]);
        terms.court_role = Some(role);
        if amount < 10_000_000 {
            terms.compensation.estimated_independent_endorsement = 20_000_000;
        }
        RecruitingAction::SubmitOffer {
            prospect_id: PLAYER.into(),
            offer: terms,
        }
    };
    let before = state.clone();
    assert!(
        state
            .apply_action(bid(9_999_999, CourtRole::LeadGuard))
            .is_err()
    );
    assert_eq!(state, before);
    let score = |amount, role| {
        let mut candidate = state.clone();
        candidate.apply_action(bid(amount, role)).unwrap();
        let loaded: RecruitingState =
            serde_json::from_slice(&serde_json::to_vec(&candidate).unwrap()).unwrap();
        assert_eq!(candidate, loaded);
        loaded.evaluate_interest(PLAYER, SCHOOL).unwrap().total
    };
    let floor = score(10_000_000, CourtRole::LeadGuard);
    assert_eq!(
        score(25_000_000, CourtRole::LeadGuard),
        score(30_000_000, CourtRole::LeadGuard)
    );
    assert!(score(20_000_000, CourtRole::LeadGuard) >= floor + 500);
    assert_eq!(score(10_000_000, CourtRole::PaintAnchor), floor - 400);
    state
        .apply_action(bid(10_000_000, CourtRole::LeadGuard))
        .unwrap();
    for _ in 0..4 {
        advance_production_recruiting_week(&mut state, vec![]).unwrap();
    }
    assert!(matches!(
        state.prospects[PLAYER].commitment,
        CommitmentState::Signed { .. }
    ));
}

#[test]
fn legacy_low_verbal_cannot_lock_a_slot_or_sign() {
    let mut state = cycle(0);
    state.apply_action(offer()).unwrap();
    for _ in 0..2 {
        advance_production_recruiting_week(&mut state, vec![]).unwrap();
    }
    assert!(matches!(
        state.prospects[PLAYER].commitment,
        CommitmentState::SoftVerbal { .. }
    ));
    state
        .prospects
        .get_mut(PLAYER)
        .unwrap()
        .courtships
        .get_mut(SCHOOL)
        .unwrap()
        .offer = Some(canonical_offer(SCHOOL, 100, ExpectedRole::Starter, vec![]));
    let mut repaired = state.clone();
    repaired.apply_action(withdraw()).unwrap();
    assert!(matches!(
        repaired.prospects[PLAYER].commitment,
        CommitmentState::Open
    ));
    repaired.apply_action(offer()).unwrap();
    for _ in 0..2 {
        advance_production_recruiting_week(&mut repaired, vec![]).unwrap();
    }
    assert!(matches!(
        repaired.prospects[PLAYER].commitment,
        CommitmentState::Signed { .. }
    ));
    // An already signed legacy deal stays binding regardless of the new floor.
    repaired
        .prospects
        .get_mut(PLAYER)
        .unwrap()
        .courtships
        .get_mut(SCHOOL)
        .unwrap()
        .offer = Some(canonical_offer(SCHOOL, 100, ExpectedRole::Starter, vec![]));
    advance_production_recruiting_week(&mut repaired, vec![]).unwrap();
    assert!(matches!(
        repaired.prospects[PLAYER].commitment,
        CommitmentState::Enrolled { .. }
    ));
    assert!(
        state
            .apply_action(RecruitingAction::Sign {
                prospect_id: PLAYER.into()
            })
            .is_err()
    );
    for _ in 0..2 {
        advance_production_recruiting_week(&mut state, vec![]).unwrap();
    }
    assert!(
        state.prospects[PLAYER]
            .commitment
            .committed_program()
            .is_none()
    );
}

#[test]
fn market_tracks_public_tiers_pool_and_frontcourt_scarcity() {
    let mut prospect = cycle(0).prospects[PLAYER].prospect.clone();
    for (grade, dollars) in [
        (450, 10_000),
        (750, 200_000),
        (820, 500_000),
        (920, 1_850_000),
        (970, 4_000_000),
    ] {
        prospect.public_composite.public_grade = grade;
        assert_eq!(prospect.market_cents(), dollars * 100);
    }
    prospect.position = "C".into();
    assert_eq!(prospect.market_cents(), 500_000_000);
    prospect.pool = RecruitingPool::HighSchool;
    assert_eq!(prospect.market_cents(), 375_000_000);
    prospect.truth.current_ability = 10;
    assert_eq!(prospect.minimum_cents(), 187_500_000);
}
