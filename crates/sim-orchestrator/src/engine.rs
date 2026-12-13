use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;

use crate::{
    AcceptedAction, AdvanceKind, ApplyOutcome, CheckpointKind, CheckpointRecord,
    CrossDomainInvariantSnapshot, DomainKind, DomainStateReference, DynastyAggregate, EntityKey,
    ExternalActionKind, ExternalActionReceipt, ExternalActionRequirement, ExternalActionStatus,
    GameProgressStatus, HistoryTransition, OrchestrationError, PendingExternalAction, PlanStatus,
    TransitionApplyResult, TransitionCommand, TransitionDraft, TransitionPlan, WorkflowPhase,
};

const AGGREGATE_DIGEST_DOMAIN: &str = "cbb-dynasty/orchestrator-aggregate/v1";
const INVARIANT_DIGEST_DOMAIN: &str = "cbb-dynasty/orchestrator-invariants/v1";
const DRAFT_DIGEST_DOMAIN: &str = "cbb-dynasty/orchestrator-draft/v1";
const RECEIPT_DIGEST_DOMAIN: &str = "cbb-dynasty/orchestrator-action-receipt/v1";
const CHECKPOINT_DIGEST_DOMAIN: &str = "cbb-dynasty/orchestrator-checkpoint/v1";
const PLAN_DIGEST_DOMAIN: &str = "cbb-dynasty/orchestrator-plan/v1";
const APPLY_DIGEST_DOMAIN: &str = "cbb-dynasty/orchestrator-apply/v1";

pub fn create_dynasty_aggregate(
    save_id: sim_models::SaveId,
    season_id: sim_models::SeasonId,
    season_year: u16,
    day: u16,
    phase: WorkflowPhase,
    domain_states: Vec<DomainStateReference>,
    history_digest: String,
) -> Result<DynastyAggregate, OrchestrationError> {
    let mut aggregate = DynastyAggregate {
        schema_version: crate::ORCHESTRATOR_SCHEMA_VERSION,
        engine_version: crate::ORCHESTRATOR_ENGINE_VERSION.to_owned(),
        save_id,
        season_id,
        season_year,
        day,
        phase,
        revision: 0,
        domain_states,
        authority_registry: Vec::new(),
        observed_financial_transaction_ids: Vec::new(),
        history_digest,
        accepted_actions: Vec::new(),
        checkpoints: Vec::new(),
        authoritative_digest: String::new(),
    };
    canonicalize_aggregate(&mut aggregate);
    aggregate.authoritative_digest = dynasty_aggregate_digest(&aggregate)?;
    validate_dynasty_aggregate(&aggregate)?;
    Ok(aggregate)
}

pub fn dynasty_aggregate_digest(
    aggregate: &DynastyAggregate,
) -> Result<String, OrchestrationError> {
    let mut canonical = aggregate.clone();
    canonicalize_aggregate(&mut canonical);
    digest(&(
        AGGREGATE_DIGEST_DOMAIN,
        canonical.schema_version,
        &canonical.engine_version,
        &canonical.save_id,
        &canonical.season_id,
        canonical.season_year,
        canonical.day,
        canonical.phase,
        canonical.revision,
        &canonical.domain_states,
        &canonical.authority_registry,
        &canonical.observed_financial_transaction_ids,
        &canonical.history_digest,
        &canonical.accepted_actions,
        &canonical.checkpoints,
    ))
}

pub fn verify_dynasty_aggregate_digest(aggregate: &DynastyAggregate) -> bool {
    dynasty_aggregate_digest(aggregate).is_ok_and(|digest| digest == aggregate.authoritative_digest)
}

pub fn validate_dynasty_aggregate(aggregate: &DynastyAggregate) -> Result<(), OrchestrationError> {
    if aggregate.schema_version != crate::ORCHESTRATOR_SCHEMA_VERSION {
        return Err(OrchestrationError::UnsupportedSchema(
            aggregate.schema_version,
        ));
    }
    if aggregate.engine_version != crate::ORCHESTRATOR_ENGINE_VERSION
        || aggregate.season_year < 1900
        || !valid_hash(&aggregate.history_digest)
        || !verify_dynasty_aggregate_digest(aggregate)
    {
        return Err(invalid("aggregate version, calendar, history, or digest"));
    }
    let domains = aggregate
        .domain_states
        .iter()
        .map(|state| state.domain)
        .collect::<BTreeSet<_>>();
    if aggregate.domain_states.len() != DomainKind::ALL.len()
        || domains != DomainKind::ALL.into_iter().collect()
    {
        return Err(invalid(
            "aggregate must contain exactly one state reference for every authoritative domain",
        ));
    }
    for state in &aggregate.domain_states {
        validate_domain_reference(state)?;
    }
    let authority = aggregate
        .authority_registry
        .iter()
        .map(|claim| &claim.entity)
        .collect::<BTreeSet<_>>();
    if authority.len() != aggregate.authority_registry.len() {
        return Err(invalid("aggregate authority registry contains duplicates"));
    }
    let financial_transactions = aggregate
        .observed_financial_transaction_ids
        .iter()
        .map(String::as_str)
        .collect::<BTreeSet<_>>();
    if financial_transactions.len() != aggregate.observed_financial_transaction_ids.len() {
        return Err(invalid(
            "aggregate financial transaction registry contains duplicates",
        ));
    }
    for transaction_id in &aggregate.observed_financial_transaction_ids {
        validate_identifier(transaction_id, "financial transaction ID")?;
    }
    let accepted_ids = aggregate
        .accepted_actions
        .iter()
        .map(|action| action.action_id.as_str())
        .collect::<BTreeSet<_>>();
    if accepted_ids.len() != aggregate.accepted_actions.len() {
        return Err(invalid("accepted action IDs must be unique"));
    }
    for action in &aggregate.accepted_actions {
        validate_identifier(&action.action_id, "accepted action ID")?;
        if !valid_hash(&action.input_digest)
            || !valid_hash(&action.output_digest)
            || !valid_hash(&action.receipt_digest)
        {
            return Err(invalid("accepted action digest is invalid"));
        }
    }
    for (index, checkpoint) in aggregate.checkpoints.iter().enumerate() {
        let expected_ordinal = u64::try_from(index)
            .map_err(|_| invalid("checkpoint ordinal overflow"))?
            .saturating_add(1);
        if checkpoint.ordinal != expected_ordinal
            || checkpoint.authoritative_digest != checkpoint_digest(checkpoint)?
        {
            return Err(invalid("checkpoint order or digest is invalid"));
        }
    }
    if aggregate.revision
        != u64::try_from(aggregate.checkpoints.len())
            .map_err(|_| invalid("aggregate revision overflow"))?
    {
        return Err(invalid(
            "aggregate revision must equal the committed checkpoint count",
        ));
    }
    Ok(())
}

pub fn seal_invariant_snapshot(
    mut snapshot: CrossDomainInvariantSnapshot,
) -> Result<CrossDomainInvariantSnapshot, OrchestrationError> {
    canonicalize_invariants(&mut snapshot);
    snapshot.authoritative_digest.clear();
    snapshot.authoritative_digest = invariant_snapshot_digest(&snapshot)?;
    Ok(snapshot)
}

pub fn invariant_snapshot_digest(
    snapshot: &CrossDomainInvariantSnapshot,
) -> Result<String, OrchestrationError> {
    let mut canonical = snapshot.clone();
    canonicalize_invariants(&mut canonical);
    digest(&(
        INVARIANT_DIGEST_DOMAIN,
        canonical.schema_version,
        &canonical.authority_claims,
        &canonical.finances,
        &canonical.rosters,
        &canonical.games,
        &canonical.history,
    ))
}

pub fn validate_invariant_snapshot(
    snapshot: &CrossDomainInvariantSnapshot,
    expected_history_digest: &str,
    target_day: u16,
) -> Result<(), OrchestrationError> {
    if snapshot.schema_version != crate::ORCHESTRATOR_SCHEMA_VERSION {
        return Err(OrchestrationError::UnsupportedSchema(
            snapshot.schema_version,
        ));
    }
    if snapshot.authoritative_digest != invariant_snapshot_digest(snapshot)? {
        return Err(invariant("invariant snapshot digest does not verify"));
    }
    let authority = snapshot
        .authority_claims
        .iter()
        .map(|claim| (&claim.entity, claim.authoritative_domain))
        .collect::<BTreeMap<_, _>>();
    if authority.len() != snapshot.authority_claims.len() {
        return Err(invariant(
            "an entity has duplicate authoritative ownership claims",
        ));
    }
    if snapshot.authority_claims.iter().any(|claim| {
        !matches!(
            (&claim.entity, claim.authoritative_domain),
            (EntityKey::Program(_), DomainKind::World)
                | (EntityKey::Player(_), DomainKind::World)
                | (EntityKey::Coach(_), DomainKind::Programs)
                | (EntityKey::Game(_), DomainKind::World)
                | (EntityKey::Season(_), DomainKind::World)
        )
    }) {
        return Err(invariant(
            "entity authority is assigned outside its canonical owning domain",
        ));
    }
    let mut transaction_ids = BTreeSet::new();
    for finance in &snapshot.finances {
        if !authority.contains_key(&EntityKey::Program(finance.program_id.clone())) {
            return Err(invariant(
                "financial evidence references an unowned program",
            ));
        }
        let values = [
            finance.spendable_capacity_cents,
            finance.guarantee_required_cents,
            finance.guarantee_reserved_cents,
            finance.cash_posted_cents,
            finance.endorsement_opportunity_cents,
            finance.endorsement_cash_applied_cents,
        ];
        if values.into_iter().any(|value| value < 0) || finance.endorsement_cash_applied_cents != 0
        {
            return Err(invariant(
                "financial evidence is negative or treats endorsement opportunity as cash",
            ));
        }
        let funded = finance
            .guarantee_reserved_cents
            .checked_add(finance.cash_posted_cents)
            .ok_or_else(|| invariant("financial evidence overflow"))?;
        if funded < finance.guarantee_required_cents || funded > finance.spendable_capacity_cents {
            return Err(invariant(
                "guarantee is unfunded or reserved and posted cash double-spends capacity",
            ));
        }
        for transaction_id in &finance.transaction_ids {
            validate_identifier(transaction_id, "financial transaction ID")?;
            if !transaction_ids.insert(transaction_id.as_str()) {
                return Err(invariant(
                    "a financial transaction is posted more than once",
                ));
            }
        }
    }
    let mut rostered_players = BTreeSet::new();
    for roster in &snapshot.rosters {
        if !authority.contains_key(&EntityKey::Program(roster.program_id.clone()))
            || roster.maximum_slots < roster.minimum_eligible_players
            || roster.player_ids.len() > usize::from(roster.maximum_slots)
        {
            return Err(invariant(
                "roster ownership, slot limit, or eligibility minimum is invalid",
            ));
        }
        let players = roster.player_ids.iter().collect::<BTreeSet<_>>();
        let eligible = roster.eligible_player_ids.iter().collect::<BTreeSet<_>>();
        if players.len() != roster.player_ids.len()
            || eligible.len() != roster.eligible_player_ids.len()
            || eligible.len() < usize::from(roster.minimum_eligible_players)
            || !eligible.is_subset(&players)
        {
            return Err(invariant(
                "roster player identities or eligible-player subset is invalid",
            ));
        }
        for player_id in &roster.player_ids {
            if !authority.contains_key(&EntityKey::Player(player_id.clone()))
                || !rostered_players.insert(player_id)
            {
                return Err(invariant(
                    "a rostered player is unowned or appears on multiple rosters",
                ));
            }
        }
    }
    let mut game_ids = BTreeSet::new();
    for game in &snapshot.games {
        if !game_ids.insert(&game.game_id)
            || !authority.contains_key(&EntityKey::Game(game.game_id.clone()))
            || !authority.contains_key(&EntityKey::Program(game.home_program_id.clone()))
            || !authority.contains_key(&EntityKey::Program(game.away_program_id.clone()))
            || game.home_program_id == game.away_program_id
        {
            return Err(invariant(
                "game ownership, identity, or participants are invalid",
            ));
        }
        match game.status {
            GameProgressStatus::Scheduled
                if game.home_score.is_some()
                    || game.away_score.is_some()
                    || game.result_digest.is_some() =>
            {
                return Err(invariant("scheduled game already contains a result"));
            }
            GameProgressStatus::Final => {
                let (Some(home), Some(away), Some(result_digest)) =
                    (game.home_score, game.away_score, &game.result_digest)
                else {
                    return Err(invariant("final game is missing its result"));
                };
                if game.scheduled_day > target_day || home == away || !valid_hash(result_digest) {
                    return Err(invariant(
                        "final game is premature, tied, or has an invalid result digest",
                    ));
                }
            }
            GameProgressStatus::Scheduled => {}
        }
    }
    if snapshot.history.before_digest != expected_history_digest
        || !valid_hash(&snapshot.history.before_digest)
        || !valid_hash(&snapshot.history.after_digest)
    {
        return Err(invariant(
            "history evidence does not anchor to the aggregate",
        ));
    }
    match snapshot.history.transition {
        HistoryTransition::Preserved
            if snapshot.history.before_digest != snapshot.history.after_digest =>
        {
            return Err(invariant("a history-preserving transition changed history"));
        }
        HistoryTransition::Extended
            if !snapshot.history.includes_previous_history
                || snapshot.history.before_digest == snapshot.history.after_digest =>
        {
            return Err(invariant(
                "history extension does not retain and extend the previous archive",
            ));
        }
        _ => {}
    }
    Ok(())
}

pub fn draft_transition(
    aggregate: &DynastyAggregate,
    mut command: TransitionCommand,
) -> Result<TransitionDraft, OrchestrationError> {
    validate_dynasty_aggregate(aggregate)?;
    validate_transition_command(aggregate, &command)?;
    command.additional_actions.sort();
    let mut actions = default_actions(command.advance_kind, command.target_phase);
    if command.target_season_id != aggregate.season_id {
        actions.push(ExternalActionKind::SelectArchiveAndRolloverPostseason);
    }
    actions.extend(command.additional_actions.iter().copied());
    actions.sort();
    actions.dedup();
    let mut requirements = Vec::with_capacity(actions.len());
    let mut previous = None;
    for kind in actions {
        let input_digest = digest(&(
            "cbb-dynasty/orchestrator-action-input/v1",
            &aggregate.authoritative_digest,
            &command.request_id,
            command.advance_kind,
            &command.target_season_id,
            command.target_season_year,
            command.target_day,
            command.target_phase,
            kind,
        ))?;
        let action_hash = digest(&(
            "cbb-dynasty/orchestrator-action-id/v1",
            &command.request_id,
            kind,
            &input_digest,
        ))?;
        let action_id = format!("act_{}", &action_hash[..24]);
        let prerequisite_action_ids = previous.iter().cloned().collect();
        requirements.push(ExternalActionRequirement {
            action_id: action_id.clone(),
            kind,
            domain: kind.domain(),
            checkpoint: kind.checkpoint(),
            prerequisite_action_ids,
            input_digest,
        });
        previous = Some(action_id);
    }
    let mut draft = TransitionDraft {
        schema_version: crate::ORCHESTRATOR_SCHEMA_VERSION,
        command,
        requirements,
        authoritative_digest: String::new(),
    };
    draft.authoritative_digest = transition_draft_digest(&draft)?;
    Ok(draft)
}

pub fn transition_draft_digest(draft: &TransitionDraft) -> Result<String, OrchestrationError> {
    digest(&(
        DRAFT_DIGEST_DOMAIN,
        draft.schema_version,
        &draft.command,
        &draft.requirements,
    ))
}

pub fn seal_external_action_receipt(
    requirement: &ExternalActionRequirement,
    status: ExternalActionStatus,
    output_state: DomainStateReference,
    effect_digest: String,
) -> Result<ExternalActionReceipt, OrchestrationError> {
    let mut receipt = ExternalActionReceipt {
        schema_version: crate::ORCHESTRATOR_SCHEMA_VERSION,
        action_id: requirement.action_id.clone(),
        kind: requirement.kind,
        domain: requirement.domain,
        input_digest: requirement.input_digest.clone(),
        status,
        output_state,
        effect_digest,
        authoritative_digest: String::new(),
    };
    validate_receipt_shape(&receipt)?;
    receipt.authoritative_digest = action_receipt_digest(&receipt)?;
    Ok(receipt)
}

pub fn action_receipt_digest(
    receipt: &ExternalActionReceipt,
) -> Result<String, OrchestrationError> {
    digest(&(
        RECEIPT_DIGEST_DOMAIN,
        receipt.schema_version,
        &receipt.action_id,
        receipt.kind,
        receipt.domain,
        &receipt.input_digest,
        receipt.status,
        &receipt.output_state,
        &receipt.effect_digest,
    ))
}

pub fn plan_transition(
    aggregate: &DynastyAggregate,
    draft: &TransitionDraft,
    receipts: &[ExternalActionReceipt],
    invariant_snapshot: &CrossDomainInvariantSnapshot,
    cancel_before: Option<CheckpointKind>,
) -> Result<TransitionPlan, OrchestrationError> {
    validate_dynasty_aggregate(aggregate)?;
    validate_draft(aggregate, draft)?;
    validate_invariant_snapshot(
        invariant_snapshot,
        &aggregate.history_digest,
        draft.command.target_day,
    )?;
    validate_invariant_continuity(aggregate, invariant_snapshot)?;
    let requirements = draft
        .requirements
        .iter()
        .map(|requirement| (requirement.action_id.as_str(), requirement))
        .collect::<BTreeMap<_, _>>();
    let mut receipts_by_id = BTreeMap::new();
    for receipt in receipts {
        validate_external_action_receipt(receipt)?;
        let requirement = requirements
            .get(receipt.action_id.as_str())
            .ok_or_else(|| invalid_plan("receipt is not required by this transition"))?;
        if receipt.kind != requirement.kind
            || receipt.domain != requirement.domain
            || receipt.input_digest != requirement.input_digest
        {
            return Err(invalid_plan("receipt does not match its requirement"));
        }
        if receipts_by_id
            .insert(receipt.action_id.as_str(), receipt)
            .is_some()
        {
            return Err(invalid_plan("transition contains a duplicate receipt"));
        }
    }
    let pending_actions = draft
        .requirements
        .iter()
        .filter(|requirement| !receipts_by_id.contains_key(requirement.action_id.as_str()))
        .map(|requirement| PendingExternalAction {
            action_id: requirement.action_id.clone(),
            domain: requirement.domain,
            kind: requirement.kind,
            reason: format!(
                "{:?} must return an authoritative receipt before atomic commit",
                requirement.domain
            ),
        })
        .collect::<Vec<_>>();
    let ordered_receipts = draft
        .requirements
        .iter()
        .filter_map(|requirement| receipts_by_id.get(requirement.action_id.as_str()).copied())
        .cloned()
        .collect::<Vec<_>>();
    let status = if cancel_before.is_some() {
        PlanStatus::Cancelled
    } else if pending_actions.is_empty() {
        PlanStatus::Ready
    } else {
        PlanStatus::Blocked
    };
    let proposed_aggregate = if status == PlanStatus::Ready {
        Some(build_proposed_aggregate(
            aggregate,
            draft,
            &ordered_receipts,
            invariant_snapshot,
        )?)
    } else {
        None
    };
    let mut plan = TransitionPlan {
        schema_version: crate::ORCHESTRATOR_SCHEMA_VERSION,
        draft: draft.clone(),
        draft_digest: draft.authoritative_digest.clone(),
        base_aggregate_digest: aggregate.authoritative_digest.clone(),
        status,
        cancellation_checkpoint: cancel_before,
        receipts: ordered_receipts,
        pending_actions,
        invariant_snapshot: invariant_snapshot.clone(),
        proposed_aggregate,
        authoritative_digest: String::new(),
    };
    plan.authoritative_digest = transition_plan_digest(&plan)?;
    Ok(plan)
}

pub fn transition_plan_digest(plan: &TransitionPlan) -> Result<String, OrchestrationError> {
    digest(&(
        PLAN_DIGEST_DOMAIN,
        plan.schema_version,
        &plan.draft,
        &plan.draft_digest,
        &plan.base_aggregate_digest,
        plan.status,
        plan.cancellation_checkpoint,
        &plan.receipts,
        &plan.pending_actions,
        &plan.invariant_snapshot,
        &plan.proposed_aggregate,
    ))
}

pub fn apply_transition(
    aggregate: &DynastyAggregate,
    plan: &TransitionPlan,
) -> Result<TransitionApplyResult, OrchestrationError> {
    validate_dynasty_aggregate(aggregate)?;
    validate_transition_plan(plan)?;
    if let Some(proposed) = &plan.proposed_aggregate
        && aggregate.authoritative_digest == proposed.authoritative_digest
    {
        return apply_result(ApplyOutcome::AlreadyApplied, aggregate.clone(), plan);
    }
    match plan.status {
        PlanStatus::Blocked => apply_result(ApplyOutcome::Blocked, aggregate.clone(), plan),
        PlanStatus::Cancelled => apply_result(ApplyOutcome::Cancelled, aggregate.clone(), plan),
        PlanStatus::Ready => {
            if aggregate.authoritative_digest != plan.base_aggregate_digest {
                return Err(OrchestrationError::StaleTransition(
                    "aggregate changed after plan creation".to_owned(),
                ));
            }
            let proposed = plan
                .proposed_aggregate
                .clone()
                .ok_or_else(|| invalid_plan("ready plan has no proposed aggregate"))?;
            validate_dynasty_aggregate(&proposed)?;
            apply_result(ApplyOutcome::Applied, proposed, plan)
        }
    }
}

pub fn transition_apply_result_digest(
    result: &TransitionApplyResult,
) -> Result<String, OrchestrationError> {
    digest(&(
        APPLY_DIGEST_DOMAIN,
        result.schema_version,
        result.outcome,
        &result.aggregate,
        &result.plan_digest,
    ))
}

pub fn verify_transition_apply_result_digest(result: &TransitionApplyResult) -> bool {
    transition_apply_result_digest(result).is_ok_and(|digest| digest == result.authoritative_digest)
}

fn build_proposed_aggregate(
    aggregate: &DynastyAggregate,
    draft: &TransitionDraft,
    receipts: &[ExternalActionReceipt],
    invariant_snapshot: &CrossDomainInvariantSnapshot,
) -> Result<DynastyAggregate, OrchestrationError> {
    let mut proposed = aggregate.clone();
    let mut states = proposed
        .domain_states
        .iter()
        .map(|state| (state.domain, state.clone()))
        .collect::<BTreeMap<_, _>>();
    for receipt in receipts {
        let previous = states
            .get(&receipt.domain)
            .ok_or_else(|| invalid_plan("receipt targets an unknown domain"))?;
        if receipt.output_state.revision < previous.revision
            || receipt.status == ExternalActionStatus::NoOp && receipt.output_state != *previous
        {
            return Err(invalid_plan(
                "receipt regresses a domain or a no-op changes domain state",
            ));
        }
        states.insert(receipt.domain, receipt.output_state.clone());
    }
    proposed.season_id = draft.command.target_season_id.clone();
    proposed.season_year = draft.command.target_season_year;
    proposed.day = draft.command.target_day;
    proposed.phase = draft.command.target_phase;
    proposed.domain_states = states.into_values().collect();
    proposed.authority_registry = invariant_snapshot.authority_claims.clone();
    proposed.observed_financial_transaction_ids = invariant_snapshot
        .finances
        .iter()
        .flat_map(|finance| finance.transaction_ids.iter().cloned())
        .collect();
    proposed.history_digest = invariant_snapshot.history.after_digest.clone();
    proposed.revision = proposed
        .revision
        .checked_add(1)
        .ok_or_else(|| invalid("aggregate revision overflow"))?;
    for receipt in receipts {
        proposed.accepted_actions.push(AcceptedAction {
            action_id: receipt.action_id.clone(),
            kind: receipt.kind,
            input_digest: receipt.input_digest.clone(),
            output_digest: receipt.output_state.authoritative_digest.clone(),
            receipt_digest: receipt.authoritative_digest.clone(),
        });
    }
    let ordinal = proposed.revision;
    let checkpoint_hash = digest(&(
        "cbb-dynasty/orchestrator-checkpoint-id/v1",
        &aggregate.authoritative_digest,
        &draft.command.request_id,
        ordinal,
    ))?;
    let mut checkpoint = CheckpointRecord {
        checkpoint_id: format!("chk_{}", &checkpoint_hash[..24]),
        ordinal,
        season_id: proposed.season_id.clone(),
        season_year: proposed.season_year,
        day: proposed.day,
        phase: proposed.phase,
        advance_kind: draft.command.advance_kind,
        action_ids: receipts
            .iter()
            .map(|receipt| receipt.action_id.clone())
            .collect(),
        aggregate_before_digest: aggregate.authoritative_digest.clone(),
        invariant_digest: invariant_snapshot.authoritative_digest.clone(),
        authoritative_digest: String::new(),
    };
    checkpoint.authoritative_digest = checkpoint_digest(&checkpoint)?;
    proposed.checkpoints.push(checkpoint);
    proposed.authoritative_digest.clear();
    canonicalize_aggregate(&mut proposed);
    proposed.authoritative_digest = dynasty_aggregate_digest(&proposed)?;
    validate_dynasty_aggregate(&proposed)?;
    Ok(proposed)
}

fn validate_transition_command(
    aggregate: &DynastyAggregate,
    command: &TransitionCommand,
) -> Result<(), OrchestrationError> {
    validate_identifier(&command.request_id, "request ID")?;
    if command.expected_aggregate_digest != aggregate.authoritative_digest {
        return Err(OrchestrationError::StaleTransition(
            "command expected a different aggregate digest".to_owned(),
        ));
    }
    let is_rollover = aggregate.phase == WorkflowPhase::ArchiveRollover
        && command.advance_kind == AdvanceKind::Phase
        && command.target_phase == WorkflowPhase::OffseasonReview
        && command.target_day == 0
        && command.target_season_year == aggregate.season_year.saturating_add(1)
        && command.target_season_id
            == sim_models::SeasonId::new(format!("ssn_{:08}", command.target_season_year))
                .map_err(|error| invalid(error.to_string()))?;
    if !is_rollover
        && (command.target_season_id != aggregate.season_id
            || command.target_season_year != aggregate.season_year)
    {
        return Err(invalid(
            "only the archive-to-offseason transition may change season identity",
        ));
    }
    let additional = command.additional_actions.iter().collect::<BTreeSet<_>>();
    if additional.len() != command.additional_actions.len() {
        return Err(invalid("additional actions must be unique"));
    }
    match command.advance_kind {
        AdvanceKind::Day
            if command.target_day != aggregate.day.saturating_add(1)
                || command.target_phase != aggregate.phase =>
        {
            return Err(invalid(
                "day transition must advance exactly one day within the current workflow phase",
            ));
        }
        AdvanceKind::Week
            if command.target_day != aggregate.day.saturating_add(7)
                || command.target_phase != aggregate.phase =>
        {
            return Err(invalid(
                "week transition must advance exactly seven days within the current workflow phase",
            ));
        }
        AdvanceKind::Phase
            if !is_rollover
                && (command.target_day <= aggregate.day
                    || aggregate.phase.next() != Some(command.target_phase)) =>
        {
            return Err(invalid(
                "phase transition must advance time to the next workflow phase",
            ));
        }
        _ => {}
    }
    Ok(())
}

fn validate_invariant_continuity(
    aggregate: &DynastyAggregate,
    snapshot: &CrossDomainInvariantSnapshot,
) -> Result<(), OrchestrationError> {
    let next_authority = snapshot
        .authority_claims
        .iter()
        .map(|claim| (&claim.entity, claim.authoritative_domain))
        .collect::<BTreeMap<_, _>>();
    if aggregate
        .authority_registry
        .iter()
        .any(|claim| next_authority.get(&claim.entity).copied() != Some(claim.authoritative_domain))
    {
        return Err(invariant(
            "an existing stable entity disappeared or changed authoritative owner",
        ));
    }
    let next_transactions = snapshot
        .finances
        .iter()
        .flat_map(|finance| finance.transaction_ids.iter().map(String::as_str))
        .collect::<BTreeSet<_>>();
    if aggregate
        .observed_financial_transaction_ids
        .iter()
        .any(|transaction_id| !next_transactions.contains(transaction_id.as_str()))
    {
        return Err(invariant(
            "financial transaction evidence is not cumulative across checkpoints",
        ));
    }
    Ok(())
}

fn validate_draft(
    aggregate: &DynastyAggregate,
    draft: &TransitionDraft,
) -> Result<(), OrchestrationError> {
    if draft.schema_version != crate::ORCHESTRATOR_SCHEMA_VERSION
        || draft.authoritative_digest != transition_draft_digest(draft)?
        || draft.command.expected_aggregate_digest != aggregate.authoritative_digest
    {
        return Err(invalid_plan(
            "transition draft is stale or has an invalid digest",
        ));
    }
    let regenerated = draft_transition(aggregate, draft.command.clone())?;
    if regenerated != *draft {
        return Err(invalid_plan(
            "transition requirements do not match the canonical action order",
        ));
    }
    Ok(())
}

fn validate_external_action_receipt(
    receipt: &ExternalActionReceipt,
) -> Result<(), OrchestrationError> {
    validate_receipt_shape(receipt)?;
    if receipt.authoritative_digest != action_receipt_digest(receipt)? {
        return Err(invalid_plan("action receipt digest does not verify"));
    }
    Ok(())
}

fn validate_receipt_shape(receipt: &ExternalActionReceipt) -> Result<(), OrchestrationError> {
    if receipt.schema_version != crate::ORCHESTRATOR_SCHEMA_VERSION {
        return Err(OrchestrationError::UnsupportedSchema(
            receipt.schema_version,
        ));
    }
    validate_identifier(&receipt.action_id, "action ID")?;
    validate_domain_reference(&receipt.output_state)?;
    if receipt.kind.domain() != receipt.domain
        || receipt.output_state.domain != receipt.domain
        || !valid_hash(&receipt.input_digest)
        || !valid_hash(&receipt.effect_digest)
    {
        return Err(invalid_plan(
            "receipt domain, action, input, effect, or output is invalid",
        ));
    }
    Ok(())
}

fn validate_transition_plan(plan: &TransitionPlan) -> Result<(), OrchestrationError> {
    if plan.schema_version != crate::ORCHESTRATOR_SCHEMA_VERSION
        || plan.draft.schema_version != crate::ORCHESTRATOR_SCHEMA_VERSION
        || plan.draft_digest != plan.draft.authoritative_digest
        || plan.draft.authoritative_digest != transition_draft_digest(&plan.draft)?
        || plan.authoritative_digest != transition_plan_digest(plan)?
    {
        return Err(invalid_plan("transition plan digest does not verify"));
    }
    validate_invariant_snapshot(
        &plan.invariant_snapshot,
        &plan.invariant_snapshot.history.before_digest,
        plan.draft.command.target_day,
    )?;
    for receipt in &plan.receipts {
        validate_external_action_receipt(receipt)?;
    }
    match plan.status {
        PlanStatus::Ready
            if plan.proposed_aggregate.is_none()
                || !plan.pending_actions.is_empty()
                || plan.cancellation_checkpoint.is_some()
                || plan.proposed_aggregate.as_ref().is_some_and(|aggregate| {
                    aggregate.season_id != plan.draft.command.target_season_id
                        || aggregate.season_year != plan.draft.command.target_season_year
                        || aggregate.day != plan.draft.command.target_day
                        || aggregate.phase != plan.draft.command.target_phase
                }) =>
        {
            Err(invalid_plan("ready plan has inconsistent state"))
        }
        PlanStatus::Blocked
            if plan.proposed_aggregate.is_some()
                || plan.pending_actions.is_empty()
                || plan.cancellation_checkpoint.is_some() =>
        {
            Err(invalid_plan("blocked plan has inconsistent state"))
        }
        PlanStatus::Cancelled
            if plan.proposed_aggregate.is_some() || plan.cancellation_checkpoint.is_none() =>
        {
            Err(invalid_plan("cancelled plan has inconsistent state"))
        }
        _ => Ok(()),
    }
}

fn validate_domain_reference(state: &DomainStateReference) -> Result<(), OrchestrationError> {
    if state.schema_version == 0
        || state.state_version.trim().is_empty()
        || state.state_version.len() > 80
        || !valid_hash(&state.authoritative_digest)
    {
        Err(invalid("domain state reference is invalid"))
    } else {
        Ok(())
    }
}

fn checkpoint_digest(checkpoint: &CheckpointRecord) -> Result<String, OrchestrationError> {
    digest(&(
        CHECKPOINT_DIGEST_DOMAIN,
        &checkpoint.checkpoint_id,
        checkpoint.ordinal,
        &checkpoint.season_id,
        checkpoint.season_year,
        checkpoint.day,
        checkpoint.phase,
        checkpoint.advance_kind,
        &checkpoint.action_ids,
        &checkpoint.aggregate_before_digest,
        &checkpoint.invariant_digest,
    ))
}

fn apply_result(
    outcome: ApplyOutcome,
    aggregate: DynastyAggregate,
    plan: &TransitionPlan,
) -> Result<TransitionApplyResult, OrchestrationError> {
    let mut result = TransitionApplyResult {
        schema_version: crate::ORCHESTRATOR_SCHEMA_VERSION,
        outcome,
        aggregate,
        plan_digest: plan.authoritative_digest.clone(),
        authoritative_digest: String::new(),
    };
    result.authoritative_digest = transition_apply_result_digest(&result)?;
    Ok(result)
}

fn default_actions(advance_kind: AdvanceKind, phase: WorkflowPhase) -> Vec<ExternalActionKind> {
    let mut actions = vec![
        ExternalActionKind::AdvanceCalendar,
        ExternalActionKind::ResolveScheduledGames,
        ExternalActionKind::PlanAiPrograms,
        ExternalActionKind::ResolveDevelopmentRecoveryAcademicsDiscipline,
    ];
    if advance_kind == AdvanceKind::Week {
        actions.extend([
            ExternalActionKind::ResolveRecruitingWindow,
            ExternalActionKind::ReconcileContractsAndPayments,
            ExternalActionKind::ResolvePortalDraftAndEligibility,
        ]);
    }
    if advance_kind == AdvanceKind::Phase {
        match phase {
            WorkflowPhase::OffseasonReview => {
                actions.push(ExternalActionKind::ResolveProgramExpectationsAndJobs);
            }
            WorkflowPhase::DraftRetention => actions.extend([
                ExternalActionKind::ReconcileContractsAndPayments,
                ExternalActionKind::ResolvePortalDraftAndEligibility,
                ExternalActionKind::ResolveProgramExpectationsAndJobs,
            ]),
            WorkflowPhase::TransferWindow => actions.extend([
                ExternalActionKind::ResolveRecruitingWindow,
                ExternalActionKind::ReconcileContractsAndPayments,
                ExternalActionKind::ResolvePortalDraftAndEligibility,
            ]),
            WorkflowPhase::Recruiting | WorkflowPhase::EarlySigning => actions.extend([
                ExternalActionKind::ResolveRecruitingWindow,
                ExternalActionKind::ReconcileContractsAndPayments,
            ]),
            WorkflowPhase::AgreementsFundraising => actions.extend([
                ExternalActionKind::ReconcileContractsAndPayments,
                ExternalActionKind::ResolveProgramExpectationsAndJobs,
            ]),
            WorkflowPhase::RosterFinalization => actions.extend([
                ExternalActionKind::ReconcileContractsAndPayments,
                ExternalActionKind::ResolvePortalDraftAndEligibility,
            ]),
            WorkflowPhase::Preseason => {
                actions.push(ExternalActionKind::ResolveProgramExpectationsAndJobs);
            }
            WorkflowPhase::NonConference | WorkflowPhase::Conference => actions.extend([
                ExternalActionKind::ResolveRecruitingWindow,
                ExternalActionKind::ReconcileContractsAndPayments,
            ]),
            WorkflowPhase::ConferenceTournament => {
                actions.push(ExternalActionKind::SelectArchiveAndRolloverPostseason);
            }
            WorkflowPhase::NationalPostseason => {
                actions.push(ExternalActionKind::SelectArchiveAndRolloverPostseason);
            }
            WorkflowPhase::ArchiveRollover => actions.extend([
                ExternalActionKind::ReconcileContractsAndPayments,
                ExternalActionKind::ResolvePortalDraftAndEligibility,
                ExternalActionKind::ResolveProgramExpectationsAndJobs,
                ExternalActionKind::SelectArchiveAndRolloverPostseason,
            ]),
        }
    }
    actions
}

fn canonicalize_aggregate(aggregate: &mut DynastyAggregate) {
    aggregate
        .domain_states
        .sort_by_key(|reference| reference.domain);
    aggregate
        .authority_registry
        .sort_by(|left, right| left.entity.cmp(&right.entity));
    aggregate.observed_financial_transaction_ids.sort();
    aggregate
        .accepted_actions
        .sort_by(|left, right| left.action_id.cmp(&right.action_id));
    aggregate
        .checkpoints
        .sort_by_key(|checkpoint| checkpoint.ordinal);
}

fn canonicalize_invariants(snapshot: &mut CrossDomainInvariantSnapshot) {
    snapshot
        .authority_claims
        .sort_by(|left, right| left.entity.cmp(&right.entity));
    snapshot
        .finances
        .sort_by(|left, right| left.program_id.cmp(&right.program_id));
    for finance in &mut snapshot.finances {
        finance.transaction_ids.sort();
    }
    snapshot
        .rosters
        .sort_by(|left, right| left.program_id.cmp(&right.program_id));
    for roster in &mut snapshot.rosters {
        roster.player_ids.sort();
        roster.eligible_player_ids.sort();
    }
    snapshot
        .games
        .sort_by(|left, right| left.game_id.cmp(&right.game_id));
}

fn validate_identifier(value: &str, label: &str) -> Result<(), OrchestrationError> {
    if value.trim().is_empty()
        || value.len() > 128
        || value.chars().any(char::is_control)
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.' | b':'))
    {
        Err(invalid(format!("{label} is not a safe stable identifier")))
    } else {
        Ok(())
    }
}

fn valid_hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn digest(value: &impl Serialize) -> Result<String, OrchestrationError> {
    let bytes = serde_json::to_vec(value)
        .map_err(|error| OrchestrationError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn invalid(message: impl Into<String>) -> OrchestrationError {
    OrchestrationError::InvalidInput(message.into())
}

fn invariant(message: impl Into<String>) -> OrchestrationError {
    OrchestrationError::InvariantViolation(message.into())
}

fn invalid_plan(message: impl Into<String>) -> OrchestrationError {
    OrchestrationError::InvalidPlan(message.into())
}
