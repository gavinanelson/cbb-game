use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha8Rng;
use sim_models::parse_canonical_seed;

use crate::{
    ActionableDecision, DecisionKind, DevelopmentError, ExplanationFactor, InteractionTopic,
    MoraleState, PassiveInteraction, PeopleCheckpointInput, PeopleCheckpointResult, PromiseStatus,
    RecoveryCheckpointInput, RecoveryCheckpointResult, RolePromise, Score, validate_explanations,
    validate_schema, validate_text,
};

const PEOPLE_DIGEST_DOMAIN: &str = "cbb-dynasty/people-checkpoint/v1";
const RECOVERY_DIGEST_DOMAIN: &str = "cbb-dynasty/recovery-checkpoint/v1";

pub fn resolve_people_checkpoint(
    input: &PeopleCheckpointInput,
) -> Result<PeopleCheckpointResult, DevelopmentError> {
    validate_schema(input.schema_version)?;
    validate_schema(input.state.schema_version)?;
    parse_canonical_seed(&input.save_seed)
        .map_err(|_| DevelopmentError::InvalidInput("save seed is not canonical".to_owned()))?;
    validate_text(&input.season_id, "season ID")?;
    validate_text(&input.checkpoint_id, "checkpoint ID")?;
    if input.state.player_id.as_str().is_empty() {
        return Err(DevelopmentError::InvalidInput(
            "player ID is required".to_owned(),
        ));
    }
    if input.promises.len() > 16 || input.relationship_events.len() > 16 {
        return Err(DevelopmentError::InvalidInput(
            "people checkpoint promise or relationship-event count exceeds its bound".to_owned(),
        ));
    }
    validate_explanations(&input.relationship_events)?;
    let mut promises = input.promises.clone();
    for promise in &mut promises {
        validate_text(&promise.promise_id, "promise ID")?;
        if promise.minimum_sample > 10_000 || promise.current_sample > 10_000 {
            return Err(DevelopmentError::InvalidInput(
                "promise samples must be 0-10000".to_owned(),
            ));
        }
        promise.status = evaluate_promise(promise);
    }
    let promise_penalty = promises
        .iter()
        .map(|promise| match promise.status {
            PromiseStatus::AtRisk => i32::from(promise.importance.value()) / 8,
            PromiseStatus::Broken => i32::from(promise.importance.value()) / 4,
            _ => 0,
        })
        .sum::<i32>()
        .min(300);
    let relationship_change = input
        .relationship_events
        .iter()
        .map(|factor| i32::from(factor.impact))
        .sum::<i32>()
        / 20;
    let role_satisfaction = Score::new(
        ((u32::from(input.state.role_satisfaction.value()) * 2
            + u32::from(input.recent_role.value()))
            / 3) as u16,
    )?;
    let coach_trust = input
        .state
        .coach_trust
        .adjusted(relationship_change - promise_penalty / 2);
    let morale_value = (u32::from(role_satisfaction.value()) * 25
        + u32::from(input.team_success.value()) * 15
        + u32::from(input.individual_performance.value()) * 15
        + u32::from(coach_trust.value()) * 20
        + u32::from(input.state.teammate_connection.value()) * 10
        + u32::from(input.state.agreement_satisfaction.value()) * 5
        + u32::from(input.state.draft_outlook.value()) * 5
        + u32::from(input.state.location_fit.value()) * 5)
        / 100;
    let morale = Score::new(morale_value as u16)?.adjusted(-promise_penalty / 3);
    let severe_promise = promises
        .iter()
        .filter(|promise| {
            matches!(
                promise.status,
                PromiseStatus::AtRisk | PromiseStatus::Broken
            )
        })
        .map(|promise| u32::from(promise.importance.value()))
        .max()
        .unwrap_or(0);
    let portal_risk = Score::new(
        ((1_000 - u32::from(role_satisfaction.value())) * 30
            + (1_000 - u32::from(coach_trust.value())) * 25
            + (1_000 - u32::from(morale.value())) * 20
            + severe_promise * 20
            + u32::from(input.leadership_tension.value()) * 5)
            .div_ceil(100)
            .min(1_000) as u16,
    )?;
    let mut explanations = vec![
        factor(
            "role-satisfaction",
            (i32::from(role_satisfaction.value()) - 500).clamp(-1_000, 1_000) as i16,
            "Observed role and longer-running role satisfaction are evaluated together.",
        ),
        factor(
            "coach-trust",
            (i32::from(coach_trust.value()) - 500).clamp(-1_000, 1_000) as i16,
            "Coach trust reflects promises and recent relationship events.",
        ),
        factor(
            "portal-risk",
            i16::try_from(portal_risk.value()).unwrap_or(1_000),
            "Portal risk is explained by role, trust, morale, promises, and leadership tension.",
        ),
    ];
    explanations.extend(input.relationship_events.iter().take(8).cloned());
    validate_explanations(&explanations)?;
    let state = MoraleState {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        player_id: input.state.player_id.clone(),
        morale,
        coach_trust,
        role_satisfaction,
        team_outlook: input.team_success,
        teammate_connection: input.state.teammate_connection,
        agreement_satisfaction: input.state.agreement_satisfaction,
        draft_outlook: input.state.draft_outlook,
        location_fit: input.state.location_fit,
        portal_risk,
        explanations,
    };
    let mut passive_interactions = vec![PassiveInteraction {
        topic: InteractionTopic::RoutineCheckIn,
        trust_change: 0,
        morale_change: 0,
        explanation: "Routine communication was handled automatically under team policy."
            .to_owned(),
    }];
    if severe_promise > 0 {
        passive_interactions.push(PassiveInteraction {
            topic: InteractionTopic::Promise,
            trust_change: -(promise_penalty / 2) as i16,
            morale_change: -(promise_penalty / 3) as i16,
            explanation: "Staff acknowledged the promise trend before escalation.".to_owned(),
        });
    }
    let inbox = build_people_inbox(input, &state, &promises);
    let mut result = PeopleCheckpointResult {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        state,
        promises,
        passive_interactions,
        inbox,
        authoritative_digest: String::new(),
    };
    result.authoritative_digest = people_checkpoint_digest(&result)?;
    Ok(result)
}

pub fn people_checkpoint_digest(
    result: &PeopleCheckpointResult,
) -> Result<String, DevelopmentError> {
    digest(&(
        PEOPLE_DIGEST_DOMAIN,
        result.schema_version,
        &result.state,
        &result.promises,
        &result.passive_interactions,
        &result.inbox,
    ))
}

pub fn verify_people_checkpoint_digest(result: &PeopleCheckpointResult) -> bool {
    people_checkpoint_digest(result).is_ok_and(|digest| digest == result.authoritative_digest)
}

pub fn resolve_recovery_checkpoint(
    input: &RecoveryCheckpointInput,
) -> Result<RecoveryCheckpointResult, DevelopmentError> {
    validate_schema(input.schema_version)?;
    parse_canonical_seed(&input.save_seed)
        .map_err(|_| DevelopmentError::InvalidInput("save seed is not canonical".to_owned()))?;
    validate_text(&input.checkpoint_id, "checkpoint ID")?;
    if input.days == 0 || input.days > 120 {
        return Err(DevelopmentError::InvalidInput(
            "recovery checkpoint days must be 1-120".to_owned(),
        ));
    }
    let recovery_capacity = i32::from(input.days)
        * (18
            + i32::from(input.recovery_emphasis.value()) / 18
            + i32::from(input.sports_medicine.value()) / 24);
    let new_load =
        i32::from(input.minutes_load.value()) / 6 + i32::from(input.travel_load.value()) / 10;
    let mut availability = input.availability.clone();
    availability.short_term_fatigue = availability
        .short_term_fatigue
        .adjusted(new_load - recovery_capacity);
    availability.long_term_workload = availability
        .long_term_workload
        .adjusted(new_load / 2 - recovery_capacity / 3);
    if let Some(injury) = &mut availability.injury {
        let rehabilitation_days =
            u32::from(input.days) * (100 + u32::from(input.sports_medicine.value()) / 10) / 100;
        injury.days_remaining = injury
            .days_remaining
            .saturating_sub(rehabilitation_days as u16);
        injury.medical_confidence = injury
            .medical_confidence
            .adjusted(i32::from(input.sports_medicine.value()) / 20);
        if injury.days_remaining == 0 {
            injury.playing_through = false;
            availability.available = true;
        }
    }
    if availability.injury.is_none() {
        availability.available = availability.short_term_fatigue.value() < 900;
    }

    let mut academics = input.academics.clone();
    let academic_delta = i32::from(input.academic_support.value()) / 18
        - i32::from(input.academic_load.value()) / 24
        - i32::from(input.travel_load.value()) / 35;
    academics.standing = academics.standing.adjusted(academic_delta);
    academics.support_level = input.academic_support;
    academics.eligibility_risk = Score::new(
        ((1_000 - u32::from(academics.standing.value())) * 70
            + (1_000 - u32::from(academics.support_level.value())) * 30)
            .div_ceil(100)
            .min(1_000) as u16,
    )?;
    academics.eligible = academics.eligibility_risk.value() < 850;

    let mut discipline = input.discipline.clone();
    discipline.active_suspension_games = discipline.active_suspension_games.saturating_sub(1);
    let mut rng = recovery_rng(input);
    let incident_basis_points = (100
        + u32::from(discipline.incident_risk.value()) / 4
        + (1_000 - u32::from(input.team_culture.value())) / 5)
        .min(650);
    let incident = rng.random_range(0..10_000) < incident_basis_points;
    if incident {
        discipline.incident_count += 1;
        discipline.conduct = discipline.conduct.adjusted(-100);
        discipline.active_suspension_games = discipline.active_suspension_games.max(1);
    } else {
        discipline.conduct = discipline.conduct.adjusted(5);
        discipline.incident_risk = discipline.incident_risk.adjusted(-8);
    }
    let mut decisions = Vec::new();
    if academics.eligibility_risk.value() >= 750 {
        decisions.push(decision(
            &input.player_id,
            DecisionKind::AcademicEligibility,
            academics.eligibility_risk,
            vec![factor(
                "academic-risk",
                academics.eligibility_risk.value() as i16,
                "Current academic standing and support create a material eligibility risk.",
            )],
            &["Increase academic support", "Reduce nonessential workload"],
        ));
    }
    if incident {
        decisions.push(decision(
            &input.player_id,
            DecisionKind::DisciplineResponse,
            Score::new(800)?,
            vec![factor(
                "discipline-incident",
                800,
                "An uncommon conduct incident requires a consistent program response.",
            )],
            &["Apply standard discipline", "Escalate support and review"],
        ));
    }
    if availability
        .injury
        .as_ref()
        .is_some_and(|injury| injury.days_remaining <= 3)
    {
        decisions.push(decision(
            &input.player_id,
            DecisionKind::InjuryReturn,
            Score::new(700)?,
            vec![factor(
                "return-window",
                700,
                "The player is approaching the estimated return window.",
            )],
            &["Continue rehabilitation", "Clear limited participation"],
        ));
    }
    let explanations = vec![
        factor(
            "fatigue-recovery",
            (recovery_capacity - new_load).clamp(-1_000, 1_000) as i16,
            "Rest emphasis and sports medicine offset minutes and travel workload.",
        ),
        factor(
            "academic-checkpoint",
            academic_delta.clamp(-1_000, 1_000) as i16,
            "Academic standing changes through workload and support at visible checkpoints.",
        ),
        factor(
            "discipline-frequency",
            if incident { -600 } else { 20 },
            "Discipline incidents are uncommon and resolved through deterministic seeded checks.",
        ),
    ];
    validate_explanations(&explanations)?;
    let mut result = RecoveryCheckpointResult {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        availability,
        academics,
        discipline,
        decisions,
        explanations,
        authoritative_digest: String::new(),
    };
    result.authoritative_digest = recovery_checkpoint_digest(&result)?;
    Ok(result)
}

pub fn recovery_checkpoint_digest(
    result: &RecoveryCheckpointResult,
) -> Result<String, DevelopmentError> {
    digest(&(
        RECOVERY_DIGEST_DOMAIN,
        result.schema_version,
        &result.availability,
        &result.academics,
        &result.discipline,
        &result.decisions,
        &result.explanations,
    ))
}

pub fn verify_recovery_checkpoint_digest(result: &RecoveryCheckpointResult) -> bool {
    recovery_checkpoint_digest(result).is_ok_and(|digest| digest == result.authoritative_digest)
}

fn build_people_inbox(
    input: &PeopleCheckpointInput,
    state: &MoraleState,
    promises: &[RolePromise],
) -> Vec<ActionableDecision> {
    let endangered = promises.iter().find(|promise| {
        matches!(
            promise.status,
            PromiseStatus::AtRisk | PromiseStatus::Broken
        ) && promise.importance.value() >= 650
    });
    let mut inbox = Vec::new();
    if let Some(promise) = endangered.filter(|_| state.portal_risk.value() >= 650) {
        inbox.push(decision(
            &state.player_id,
            DecisionKind::RolePromiseAtRisk,
            state.portal_risk,
            vec![
                factor(
                    "promise-gap",
                    (i32::from(promise.observed.value())
                        - i32::from(promise.expected_minimum.value()))
                    .clamp(-1_000, 1_000) as i16,
                    format!(
                        "Promise {} is {:?}: observed role remains below the discussed threshold.",
                        promise.promise_id, promise.status
                    ),
                ),
                factor(
                    "portal-interest",
                    state.portal_risk.value() as i16,
                    "Role dissatisfaction and trust now create meaningful portal interest.",
                ),
            ],
            &[
                "Discuss a realistic role path",
                "Revise the promise with player agreement",
                "Make no commitment",
            ],
        ));
    } else if state.portal_risk.value() >= 800 {
        inbox.push(decision(
            &state.player_id,
            DecisionKind::TransferWarning,
            state.portal_risk,
            state.explanations.clone(),
            &["Hold a retention meeting", "Delegate to head coach"],
        ));
    }
    if input.leadership_tension.value() >= 850 {
        inbox.push(decision(
            &state.player_id,
            DecisionKind::LeadershipDispute,
            input.leadership_tension,
            vec![factor(
                "leadership-tension",
                input.leadership_tension.value() as i16,
                "Leadership status conflict has crossed the actionable threshold.",
            )],
            &["Clarify captaincy", "Set role expectations"],
        ));
    }
    if input.academics.eligibility_risk.value() >= 800 {
        inbox.push(decision(
            &state.player_id,
            DecisionKind::AcademicEligibility,
            input.academics.eligibility_risk,
            vec![factor(
                "eligibility-risk",
                input.academics.eligibility_risk.value() as i16,
                "Academic eligibility risk requires an explicit support decision.",
            )],
            &["Increase support", "Reduce player workload"],
        ));
    }
    if input.discipline.active_suspension_games > 0 {
        inbox.push(decision(
            &state.player_id,
            DecisionKind::DisciplineResponse,
            Score::new(750).expect("bounded constant"),
            vec![factor(
                "active-discipline",
                -750,
                "An active discipline case requires a consistent response.",
            )],
            &["Apply team policy", "Review mitigating context"],
        ));
    }
    inbox
}

fn evaluate_promise(promise: &RolePromise) -> PromiseStatus {
    if matches!(
        promise.status,
        PromiseStatus::Fulfilled | PromiseStatus::Broken
    ) {
        return promise.status;
    }
    if promise.current_sample < promise.minimum_sample {
        PromiseStatus::PendingSample
    } else if promise.observed.value().saturating_add(50) >= promise.expected_minimum.value() {
        PromiseStatus::OnTrack
    } else if promise.observed.value().saturating_add(200) >= promise.expected_minimum.value() {
        PromiseStatus::AtRisk
    } else {
        PromiseStatus::Broken
    }
}

fn recovery_rng(input: &RecoveryCheckpointInput) -> ChaCha8Rng {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/recovery-rng/v1");
    hasher.update(input.save_seed.as_bytes());
    hasher.update(input.player_id.as_str().as_bytes());
    hasher.update(input.checkpoint_id.as_bytes());
    ChaCha8Rng::from_seed(*hasher.finalize().as_bytes())
}

fn decision(
    player_id: &sim_models::PlayerId,
    kind: DecisionKind,
    urgency: Score,
    causes: Vec<ExplanationFactor>,
    actions: &[&str],
) -> ActionableDecision {
    ActionableDecision {
        decision_id: format!(
            "decision-{}-{}",
            player_id.as_str(),
            match kind {
                DecisionKind::RolePromiseAtRisk => "role-promise",
                DecisionKind::TransferWarning => "transfer",
                DecisionKind::LeadershipDispute => "leadership",
                DecisionKind::AcademicEligibility => "academics",
                DecisionKind::DisciplineResponse => "discipline",
                DecisionKind::InjuryReturn => "injury-return",
            }
        ),
        player_id: player_id.clone(),
        kind,
        urgency,
        causes,
        available_actions: actions.iter().map(|action| (*action).to_owned()).collect(),
    }
}

fn factor(code: impl Into<String>, impact: i16, summary: impl Into<String>) -> ExplanationFactor {
    ExplanationFactor {
        code: code.into(),
        impact,
        summary: summary.into(),
    }
}

fn digest(value: &impl serde::Serialize) -> Result<String, DevelopmentError> {
    let bytes = serde_json::to_vec(value)
        .map_err(|error| DevelopmentError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}
