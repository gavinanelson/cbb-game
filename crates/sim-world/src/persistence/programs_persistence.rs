use std::collections::{BTreeMap, BTreeSet};

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use sim_programs::engine::production_context_payload_hash;
use sim_programs::{
    CoachContract, CoachProfile, DynastyMode, JobOffer, PROGRAMS_SCHEMA_VERSION,
    ProgramInstitution, ProgramsAction, ProgramsActionResult, ProgramsProductionContext,
    ProgramsState, UserControl, rollover_production_programs,
};

use super::*;

const PROGRAMS_BUCKET_COUNT: u16 = 256;
const PROGRAMS_REPLAY_ENVELOPE_VERSION: u16 = 1;
const PROGRAMS_REPLAY_CODEC: &str = "zstd";
const PROGRAMS_REPLAY_CODEC_VERSION: &str = "zstd-1.5.7-level-3";
const PROGRAMS_REPLAY_COMPRESSION_LEVEL: i32 = 3;
const PROGRAMS_PROJECTION_VERSION: u16 = 1;
const MAX_PROGRAMS_REPLAY_UNCOMPRESSED_BYTES: usize = 512 * 1024;
const MAX_PROGRAMS_REPLAY_STORED_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProgramsPersistenceClass {
    Local,
    AtomicAuthorityUnavailable,
}

#[must_use]
pub fn classify_programs_action_for_persistence(
    action: &ProgramsAction,
) -> ProgramsPersistenceClass {
    match action {
        // These actions mutate only already-authorized Programs state. Booster
        // submission records a request without reserving money. Facility
        // advancement consumes no quote and only advances an existing project.
        ProgramsAction::SubmitBoosterRequest { .. }
        | ProgramsAction::AdvanceFacilityProject { .. } => ProgramsPersistenceClass::Local,
        ProgramsAction::AddProgram { .. }
        | ProgramsAction::AddCoach { .. }
        | ProgramsAction::EmployCoach { .. }
        | ProgramsAction::StartFacilityProject { .. }
        | ProgramsAction::ResolveBoosterRequest { .. }
        | ProgramsAction::EvaluateSeason { .. }
        | ProgramsAction::FireCoach { .. }
        | ProgramsAction::CreateJobOffer { .. }
        | ProgramsAction::AcceptJobOffer { .. }
        | ProgramsAction::ResolveCarouselDecision { .. }
        | ProgramsAction::AdvanceToDay { .. } => {
            ProgramsPersistenceClass::AtomicAuthorityUnavailable
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramsDomainRef {
    pub revision: u64,
    pub digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramsOrchestrationRefs {
    pub world: ProgramsDomainRef,
    pub basketball: ProgramsDomainRef,
    pub season: ProgramsDomainRef,
    pub orchestration: ProgramsDomainRef,
    pub recruiting: Option<ProgramsDomainRef>,
    pub careers: Option<ProgramsDomainRef>,
    pub development: Option<ProgramsDomainRef>,
    pub economy: Option<ProgramsDomainRef>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramsAuthorityIndex {
    pub schema_version: u16,
    pub simulation_version: String,
    pub revision: u64,
    pub authoritative_digest: String,
    pub seed: u64,
    pub season: u16,
    pub day: u16,
    pub control: UserControl,
    pub production_context: ProgramsProductionContext,
    pub program_root_digest: String,
    pub coach_root_digest: String,
    pub contract_root_digest: String,
    pub offer_root_digest: String,
    pub security_root_digest: String,
    pub program_count: u32,
    pub coach_count: u32,
    pub contract_count: u32,
    pub offer_count: u32,
    pub security_count: u32,
    pub orchestration_refs: ProgramsOrchestrationRefs,
    pub orchestration_refs_hash: String,
    pub journal_count: u64,
    pub audit_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramsProjection {
    pub projection_version: u16,
    pub index: ProgramsAuthorityIndex,
    pub controlled_program: ProgramInstitution,
    pub controlled_coach: Option<CoachProfile>,
    pub controlled_contract: Option<CoachContract>,
    pub relevant_job_offers: Vec<JobOffer>,
    #[serde(default)]
    pub eligible_coaches: Vec<CoachProfile>,
    /// Presentation-only identity joined from the authoritative Basketball
    /// roster. Programs retains ownership of coaching simulation attributes.
    #[serde(default)]
    pub coach_identities: BTreeMap<String, CoachIdentityProjection>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CoachIdentityProjection {
    pub coach_id: String,
    pub first_name: String,
    pub last_name: String,
    pub display_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProgramsPersistenceResult {
    pub projection: ProgramsProjection,
    pub result: Option<ProgramsActionResult>,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

pub(super) struct LoadedControlledProgramsAuthority {
    pub(super) index: ProgramsAuthorityIndex,
    pub(super) state: ProgramsState,
    pub(super) save: AuthoritativeSaveSnapshot,
    pub(super) season: SeasonSnapshot,
    pub(super) checkpoint: OrchestrationCheckpointRecord,
    pub(super) refs: ProgramsOrchestrationRefs,
}

pub(super) enum ProgramsAtomicMutationScope {
    ControlledFacility,
    ControlledCoachEmployment {
        coach_id: String,
        contract_id: String,
    },
    ControlledCoachPayment {
        coach_id: String,
        contract_id: String,
    },
    CoachCareerMove {
        coach_id: String,
        old_contract_id: String,
        new_contract_id: String,
        source_program_id: String,
        destination_program_id: String,
        offer_id: String,
    },
}

pub(super) fn load_controlled_programs_authority(
    transaction: &Transaction<'_>,
    expected_revision: u64,
    expected_state_digest: &str,
    expected_orchestration_refs_hash: &str,
    expected_checkpoint_digest: &str,
) -> Result<LoadedControlledProgramsAuthority, PersistenceError> {
    let index = decode_programs_index(
        load_programs_index_row(transaction)?.ok_or(PersistenceError::ProgramsNotFound)?,
    )?;
    if index.revision != expected_revision
        || index.authoritative_digest != expected_state_digest
        || index.orchestration_refs_hash != expected_orchestration_refs_hash
    {
        return Err(PersistenceError::ProgramsRevisionConflict);
    }
    let (save, season, checkpoint, refs) =
        load_programs_source_boundary(transaction, expected_checkpoint_digest)?;
    validate_programs_source_witness(&index.production_context, &save, &season)?;
    if refs != index.orchestration_refs
        || orchestration_refs_hash(&refs)? != index.orchestration_refs_hash
    {
        return Err(PersistenceError::ProgramsRevisionConflict);
    }
    validate_programs_bucket_roots(transaction, &index)?;
    validate_programs_journal(transaction, Some(&index))?;
    let state = load_and_validate_programs_state(transaction, &index)?;
    let dynasty_control = load_dynasty_control_record(transaction)?.ok_or(
        PersistenceError::ProgramsAtomicAuthorityUnavailable(
            "institutional actions require an active dynasty control record".to_owned(),
        ),
    )?;
    let expected_mode = match index.control.mode {
        DynastyMode::Program => "program",
        DynastyMode::CoachCareer => "coach-career",
    };
    if index.control.anchor_program_id != index.production_context.controlled_program_id
        || dynasty_control.mode != expected_mode
        || dynasty_control.program_id != index.control.anchor_program_id
    {
        return Err(PersistenceError::ProgramsAtomicAuthorityUnavailable(
            "institutional action authority does not match Programs and dynasty control".to_owned(),
        ));
    }
    Ok(LoadedControlledProgramsAuthority {
        index,
        state,
        save,
        season,
        checkpoint,
        refs,
    })
}

#[allow(clippy::too_many_arguments)]
pub(super) fn persist_controlled_program_change(
    transaction: &Transaction<'_>,
    loaded: LoadedControlledProgramsAuthority,
    mut state: ProgramsState,
    scope: ProgramsAtomicMutationScope,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    action_digest: &str,
    journal_result: Option<&ProgramsActionResult>,
    economy_ref: ProgramsDomainRef,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<ProgramsPersistenceResult, PersistenceError> {
    state.action_receipts.remove(request_id);
    state
        .validate()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
    let controlled_program_id = &loaded.index.control.anchor_program_id;
    let changed_program_ids = changed_entity_ids(&loaded.state.programs, &state.programs);
    let allowed_program_ids = match &scope {
        ProgramsAtomicMutationScope::CoachCareerMove {
            source_program_id,
            destination_program_id,
            ..
        } => BTreeSet::from([source_program_id.clone(), destination_program_id.clone()]),
        _ => BTreeSet::from([controlled_program_id.clone()]),
    };
    if state.programs.len() != loaded.state.programs.len()
        || changed_program_ids
            .iter()
            .any(|program_id| !allowed_program_ids.contains(program_id))
    {
        return Err(PersistenceError::InvalidProgramsState(
            "institutional facility action attempted to mutate authority outside the controlled program"
                .to_owned(),
        ));
    }
    match &scope {
        ProgramsAtomicMutationScope::ControlledFacility => {
            if state.coaches != loaded.state.coaches
                || state.contracts != loaded.state.contracts
                || state.job_offers != loaded.state.job_offers
                || state.coach_security != loaded.state.coach_security
            {
                return Err(PersistenceError::InvalidProgramsState(
                    "facility action attempted to mutate coaching authority".to_owned(),
                ));
            }
        }
        ProgramsAtomicMutationScope::ControlledCoachEmployment {
            coach_id,
            contract_id,
        } => validate_coaching_mutation_scope(
            &loaded.state,
            &state,
            controlled_program_id,
            coach_id,
            contract_id,
        )?,
        ProgramsAtomicMutationScope::ControlledCoachPayment {
            coach_id,
            contract_id,
        } => {
            if state != loaded.state
                || loaded
                    .state
                    .contracts
                    .get(contract_id)
                    .is_none_or(|contract| contract.coach_id != *coach_id)
            {
                return Err(PersistenceError::InvalidProgramsState(
                    "coach salary payment attempted to mutate Programs or reference a different contract"
                        .to_owned(),
                ));
            }
        }
        ProgramsAtomicMutationScope::CoachCareerMove {
            coach_id,
            old_contract_id,
            new_contract_id,
            source_program_id,
            destination_program_id,
            offer_id,
        } => validate_coach_career_move_scope(
            &loaded.state,
            &state,
            coach_id,
            old_contract_id,
            new_contract_id,
            source_program_id,
            destination_program_id,
            offer_id,
        )?,
    }
    if changed_program_ids.is_empty()
        && !matches!(
            scope,
            ProgramsAtomicMutationScope::ControlledCoachPayment { .. }
        )
    {
        return Err(PersistenceError::InvalidProgramsState(
            "institutional action produced no controlled-program mutation".to_owned(),
        ));
    }

    let next_revision = loaded.index.revision.checked_add(1).ok_or_else(|| {
        PersistenceError::InvalidProgramsState("Programs revision overflow".to_owned())
    })?;
    for program_id in &changed_program_ids {
        let changed_program = state.programs.get(program_id).ok_or_else(|| {
            PersistenceError::InvalidProgramsState(
                "a changed program disappeared during an institutional action".to_owned(),
            )
        })?;
        update_program_entity(transaction, program_id, next_revision, changed_program)?;
        rebuild_bucket(transaction, "program", bucket_for_id(program_id))?;
    }
    persist_changed_coaching_entities(transaction, &loaded.state, &state, next_revision)?;

    let mut next_index = loaded.index.clone();
    next_index.revision = next_revision;
    next_index.control = state.control.clone();
    next_index.production_context = state.production_context.clone().ok_or_else(|| {
        PersistenceError::InvalidProgramsState(
            "institutional Programs state lost its production context".to_owned(),
        )
    })?;
    next_index.authoritative_digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
    next_index.program_root_digest = load_top_root(transaction, "program")?;
    next_index.coach_root_digest = load_top_root(transaction, "coach")?;
    next_index.contract_root_digest = load_top_root(transaction, "contract")?;
    next_index.offer_root_digest = load_top_root(transaction, "offer")?;
    next_index.security_root_digest = load_top_root(transaction, "security")?;
    next_index.coach_count = checked_count(state.coaches.len())?;
    next_index.contract_count = checked_count(state.contracts.len())?;
    next_index.offer_count = checked_count(state.job_offers.len())?;
    next_index.security_count = checked_count(state.coach_security.len())?;
    let mut refs = loaded.refs;
    refs.economy = Some(economy_ref);
    refs.orchestration = ProgramsDomainRef {
        revision: checkpoint.sequence,
        digest: checkpoint.checkpoint_digest.clone(),
    };
    next_index.orchestration_refs = refs.clone();
    next_index.orchestration_refs_hash = orchestration_refs_hash(&refs)?;
    next_index.journal_count = next_index.journal_count.checked_add(1).ok_or_else(|| {
        PersistenceError::InvalidProgramsState("Programs journal count overflow".to_owned())
    })?;
    next_index.audit_digest = journal_audit_digest(JournalAuditDigestInput {
        revision: next_revision,
        request_id,
        operation,
        request_hash,
        action_digest,
        previous_state_digest: Some(&loaded.index.authoritative_digest),
        state_digest: &next_index.authoritative_digest,
        result_hash: &result_hash(journal_result)?,
        refs_hash: &next_index.orchestration_refs_hash,
        previous_audit_digest: Some(&loaded.index.audit_digest),
    });
    let projection = build_projection(&next_index, &state, &loaded.save.basketball)?;
    update_programs_index(transaction, &loaded.index, &next_index)?;
    insert_programs_journal(
        transaction,
        JournalInsert {
            revision: next_revision,
            request_id,
            operation,
            request_hash,
            action_digest,
            previous_state_digest: Some(&loaded.index.authoritative_digest),
            state_digest: &next_index.authoritative_digest,
            result: journal_result,
            projection: &projection,
            refs: &refs,
            checkpoint,
            previous_audit_digest: Some(&loaded.index.audit_digest),
            audit_digest: &next_index.audit_digest,
        },
    )?;
    Ok(ProgramsPersistenceResult {
        projection,
        result: journal_result.cloned(),
        checkpoint: checkpoint.clone(),
        idempotent_replay: false,
    })
}

fn validate_coaching_mutation_scope(
    previous: &ProgramsState,
    next: &ProgramsState,
    controlled_program_id: &str,
    coach_id: &str,
    contract_id: &str,
) -> Result<(), PersistenceError> {
    let changed_coaches = changed_entity_ids(&previous.coaches, &next.coaches);
    let changed_contracts = changed_entity_ids(&previous.contracts, &next.contracts);
    let changed_offers = changed_entity_ids(&previous.job_offers, &next.job_offers);
    let changed_security = changed_entity_ids(&previous.coach_security, &next.coach_security);
    if previous
        .coaches
        .keys()
        .any(|id| !next.coaches.contains_key(id))
        || previous
            .contracts
            .keys()
            .any(|id| !next.contracts.contains_key(id))
        || previous
            .job_offers
            .keys()
            .any(|id| !next.job_offers.contains_key(id))
        || previous
            .coach_security
            .keys()
            .any(|id| !next.coach_security.contains_key(id))
        || changed_coaches.iter().any(|id| id != coach_id)
        || changed_contracts.iter().any(|id| id != contract_id)
        || changed_security.iter().any(|id| id != coach_id)
        || changed_offers.iter().any(|offer_id| {
            next.job_offers
                .get(offer_id)
                .or_else(|| previous.job_offers.get(offer_id))
                .is_none_or(|offer| {
                    offer.coach_id != coach_id && offer.program_id != controlled_program_id
                })
        })
        || next
            .coaches
            .keys()
            .any(|id| !previous.coaches.contains_key(id))
        || next
            .job_offers
            .keys()
            .any(|id| !previous.job_offers.contains_key(id))
        || next
            .coach_security
            .keys()
            .any(|id| id != coach_id && !previous.coach_security.contains_key(id))
        || next
            .contracts
            .keys()
            .any(|id| id != contract_id && !previous.contracts.contains_key(id))
    {
        return Err(PersistenceError::InvalidProgramsState(
            "coaching action mutated authority outside its exact coach, contract, program, and related offers"
                .to_owned(),
        ));
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn validate_coach_career_move_scope(
    previous: &ProgramsState,
    next: &ProgramsState,
    coach_id: &str,
    old_contract_id: &str,
    new_contract_id: &str,
    source_program_id: &str,
    destination_program_id: &str,
    offer_id: &str,
) -> Result<(), PersistenceError> {
    let changed_coaches = changed_entity_ids(&previous.coaches, &next.coaches);
    let changed_contracts = changed_entity_ids(&previous.contracts, &next.contracts);
    let changed_offers = changed_entity_ids(&previous.job_offers, &next.job_offers);
    let changed_security = changed_entity_ids(&previous.coach_security, &next.coach_security);
    let changed_programs = changed_entity_ids(&previous.programs, &next.programs);
    let expected_contracts =
        BTreeSet::from([old_contract_id.to_owned(), new_contract_id.to_owned()]);
    let expected_programs = BTreeSet::from([
        source_program_id.to_owned(),
        destination_program_id.to_owned(),
    ]);
    let next_context = next.production_context.as_ref();
    if changed_coaches != BTreeSet::from([coach_id.to_owned()])
        || changed_contracts != expected_contracts
        || changed_programs != expected_programs
        || changed_security.iter().any(|id| id != coach_id)
        || !changed_offers.contains(offer_id)
        || changed_offers.iter().any(|id| {
            next.job_offers
                .get(id)
                .or_else(|| previous.job_offers.get(id))
                .is_none_or(|offer| {
                    offer.coach_id != coach_id && offer.program_id != destination_program_id
                })
        })
        || previous
            .coaches
            .keys()
            .any(|id| !next.coaches.contains_key(id))
        || previous
            .contracts
            .keys()
            .any(|id| !next.contracts.contains_key(id))
        || previous
            .job_offers
            .keys()
            .any(|id| !next.job_offers.contains_key(id))
        || previous
            .coach_security
            .keys()
            .any(|id| !next.coach_security.contains_key(id))
        || next.control.mode != DynastyMode::CoachCareer
        || next.control.user_coach_id.as_deref() != Some(coach_id)
        || next.control.anchor_program_id != destination_program_id
        || next_context.is_none_or(|context| {
            context.controlled_program_id != destination_program_id
                || context.controlled_coach_id.as_deref() != Some(coach_id)
        })
        || next
            .job_offers
            .get(offer_id)
            .is_none_or(|offer| offer.status != sim_programs::JobOfferStatus::Accepted)
    {
        return Err(PersistenceError::InvalidProgramsState(
            "coach career acceptance mutated authority outside the exact coach, two programs, contracts, and related offers"
                .to_owned(),
        ));
    }
    Ok(())
}

fn changed_entity_ids<T: PartialEq>(
    previous: &BTreeMap<String, T>,
    next: &BTreeMap<String, T>,
) -> BTreeSet<String> {
    previous
        .keys()
        .chain(next.keys())
        .filter(|id| previous.get(*id) != next.get(*id))
        .cloned()
        .collect()
}

fn persist_changed_coaching_entities(
    transaction: &Transaction<'_>,
    previous: &ProgramsState,
    next: &ProgramsState,
    entity_revision: u64,
) -> Result<(), PersistenceError> {
    persist_changed_entity_map(
        transaction,
        "programs_coach_state",
        "coach_id",
        "coach",
        &previous.coaches,
        &next.coaches,
        entity_revision,
    )?;
    persist_changed_entity_map(
        transaction,
        "programs_contract_state",
        "contract_id",
        "contract",
        &previous.contracts,
        &next.contracts,
        entity_revision,
    )?;
    persist_changed_entity_map(
        transaction,
        "programs_job_offer_state",
        "offer_id",
        "offer",
        &previous.job_offers,
        &next.job_offers,
        entity_revision,
    )?;
    persist_changed_entity_map(
        transaction,
        "programs_security_state",
        "coach_id",
        "security",
        &previous.coach_security,
        &next.coach_security,
        entity_revision,
    )
}

#[allow(clippy::too_many_arguments)]
fn persist_changed_entity_map<T: Serialize + PartialEq>(
    transaction: &Transaction<'_>,
    table: &str,
    id_column: &str,
    kind: &str,
    previous: &BTreeMap<String, T>,
    next: &BTreeMap<String, T>,
    entity_revision: u64,
) -> Result<(), PersistenceError> {
    for id in changed_entity_ids(previous, next) {
        let entity = next.get(&id).ok_or_else(|| {
            PersistenceError::InvalidProgramsState(
                "atomic Programs actions cannot delete sharded entities".to_owned(),
            )
        })?;
        let payload = serde_json::to_string(entity)?;
        let stored_payload_hash = payload_hash(&payload);
        let digest = entity_digest(kind, &id, &stored_payload_hash);
        if previous.contains_key(&id) {
            let sql = format!(
                "UPDATE {table}
                 SET entity_revision = ?1, authoritative_digest = ?2,
                     payload_hash = ?3, payload_json = ?4, updated_at = CURRENT_TIMESTAMP
                 WHERE {id_column} = ?5"
            );
            if transaction.execute(
                &sql,
                params![
                    sqlite_programs_revision(entity_revision)?,
                    digest,
                    stored_payload_hash,
                    payload,
                    id
                ],
            )? != 1
            {
                return Err(PersistenceError::ProgramsRevisionConflict);
            }
        } else {
            let sql = format!(
                "INSERT INTO {table} (
                    {id_column}, bucket, entity_revision, authoritative_digest,
                    payload_hash, payload_json
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
            );
            transaction.execute(
                &sql,
                params![
                    id,
                    i64::from(bucket_for_id(&id)),
                    sqlite_programs_revision(entity_revision)?,
                    digest,
                    stored_payload_hash,
                    payload
                ],
            )?;
        }
        rebuild_bucket(transaction, kind, bucket_for_id(&id))?;
    }
    Ok(())
}

pub(super) struct PreparedProgramsClockAdvance {
    operation: &'static str,
    pub(super) previous: ProgramsAuthorityIndex,
    pub(super) next: ProgramsAuthorityIndex,
    state: ProgramsState,
    changed_offers: Vec<String>,
    action_digest: String,
    request_hash: String,
    result: ProgramsActionResult,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProgramsIndexPayload {
    simulation_version: String,
    seed: u64,
    season: u16,
    day: u16,
    control: UserControl,
    production_context: ProgramsProductionContext,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProgramsReplayCheckpoint {
    boundary_schema_version: u16,
    engine_version: String,
    sequence: u64,
    request_id: String,
    world_revision: u64,
    season_revision: u64,
    world_digest: String,
    season_digest: String,
    previous_checkpoint_digest: Option<String>,
    checkpoint_digest: String,
    payload_json: String,
}

impl From<&OrchestrationCheckpointRecord> for ProgramsReplayCheckpoint {
    fn from(value: &OrchestrationCheckpointRecord) -> Self {
        Self {
            boundary_schema_version: value.boundary_schema_version,
            engine_version: value.engine_version.clone(),
            sequence: value.sequence,
            request_id: value.request_id.clone(),
            world_revision: value.world_revision,
            season_revision: value.season_revision,
            world_digest: value.world_digest.clone(),
            season_digest: value.season_digest.clone(),
            previous_checkpoint_digest: value.previous_checkpoint_digest.clone(),
            checkpoint_digest: value.checkpoint_digest.clone(),
            // The canonical checkpoint payload already lives in the immutable
            // orchestration journal. Keeping a second full copy here can make
            // Programs replay envelopes exceed their bounded decode limit once
            // Recruiting, Economy, Development, and Careers refs all exist.
            payload_json: String::new(),
        }
    }
}

impl From<ProgramsReplayCheckpoint> for OrchestrationCheckpointRecord {
    fn from(value: ProgramsReplayCheckpoint) -> Self {
        Self {
            boundary_schema_version: value.boundary_schema_version,
            engine_version: value.engine_version,
            sequence: value.sequence,
            request_id: value.request_id,
            world_revision: value.world_revision,
            season_revision: value.season_revision,
            world_digest: value.world_digest,
            season_digest: value.season_digest,
            previous_checkpoint_digest: value.previous_checkpoint_digest,
            checkpoint_digest: value.checkpoint_digest,
            payload_json: value.payload_json,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProgramsReplayResult {
    result: Option<ProgramsActionResult>,
    checkpoint: ProgramsReplayCheckpoint,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProgramsReplayEnvelope {
    envelope_version: u16,
    codec: String,
    codec_version: String,
    uncompressed_length: u32,
    uncompressed_hash: String,
    stored_length: u32,
    stored_hash: String,
    data: String,
}

#[derive(Debug)]
struct StoredProgramsIndex {
    schema_version: i64,
    revision: i64,
    authoritative_digest: String,
    payload_hash: String,
    payload_json: String,
    roots: [String; 5],
    counts: [i64; 5],
    source_save_id: String,
    season_id: String,
    source_world_revision: i64,
    source_world_digest: String,
    source_basketball_revision: i64,
    source_basketball_digest: String,
    controlled_program_id: String,
    controlled_coach_id: Option<String>,
    authority_mode: String,
    orchestration_refs_hash: String,
    orchestration_refs_json: String,
    journal_count: i64,
    audit_digest: String,
}

type EntityBuckets = Vec<Vec<(String, String)>>;

struct InitialBuckets {
    programs: EntityBuckets,
    coaches: EntityBuckets,
    contracts: EntityBuckets,
    offers: EntityBuckets,
    security: EntityBuckets,
}

// A rotation is a Basketball revision, even though no player or clock changes.
// Keep the Programs source, its audit chain and checkpoint in the same SQLite
// transaction as the rotation. No calendar or coaching action is simulated.
pub(super) fn bind_programs_rotation(
    transaction: &Transaction<'_>,
    before: &AuthoritativeSaveSnapshot,
    after: &AuthoritativeSaveSnapshot,
    world_digest: &str,
) -> Result<(), PersistenceError> {
    let Some(row) = load_programs_index_row(transaction)? else {
        return Ok(());
    };
    let basketball = &after.basketball;
    let previous = decode_programs_index(row)?;
    let season_record = load_season_record(transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
    let season_digest = season_record.2.clone();
    let season =
        decode_season_record_with_world_digest(season_record, &before.world, world_digest)?;
    let prior =
        load_orchestration_record(transaction)?.ok_or(PersistenceError::OrchestrationNotFound)?;
    validate_orchestration_record_with_digests(
        &prior,
        before.world.revision,
        world_digest,
        season.revision,
        &season_digest,
    )?;
    validate_programs_source_witness(&previous.production_context, before, &season)?;
    validate_programs_bucket_roots(transaction, &previous)?;
    validate_programs_journal(transaction, Some(&previous))?;
    let mut state = load_and_validate_programs_state(transaction, &previous)?;
    let mut next = previous.clone();
    let context = state
        .production_context
        .as_mut()
        .ok_or(PersistenceError::ProgramsDigestMismatch)?;
    context.source_basketball_revision = basketball.revision;
    context.source_basketball_digest =
        source_witness_digest(b"cbb-game/programs-source-basketball/v1\0", basketball)?;
    context.payload_hash = production_context_payload_hash(context);
    next.production_context = context.clone();
    next.revision = previous
        .revision
        .checked_add(1)
        .ok_or(PersistenceError::ProgramsRevisionConflict)?;
    next.authoritative_digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
    next.orchestration_refs = build_orchestration_refs(transaction, after, &season, &prior)?;
    let request_id = format!("rotation-{}-{}", prior.sequence, basketball.revision);
    let checkpoint = advance_programs_checkpoint(
        &prior,
        &request_id,
        next.revision,
        &next.authoritative_digest,
        &next.simulation_version,
    )?;
    validate_next_recruiting_checkpoint(&checkpoint, &prior, &before.world, &season)?;
    let prepared = PreparedProgramsClockAdvance {
        operation: "update-rotation",
        action_digest: domain_hash(
            b"cbb-game/programs-rotation/v1\0",
            next.production_context.source_basketball_digest.as_bytes(),
        ),
        request_hash: domain_hash(
            b"cbb-game/programs-rotation-request/v1\0",
            request_id.as_bytes(),
        ),
        previous,
        next,
        state,
        changed_offers: Vec::new(),
        result: ProgramsActionResult::Applied,
    };
    persist_programs_clock_advance(transaction, prepared, &request_id, &checkpoint)?;
    replace_orchestration_checkpoint(transaction, &prior, &checkpoint)?;
    Ok(())
}

// Earlier builds could commit minutes without advancing the Programs reference.
// Accept that input for calendar repair only if the *exact* signed-off snapshot
// can be reconstructed by restoring the controlled team's generated rotation.
fn validate_clock_source(
    previous: &ProgramsAuthorityIndex,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let context = &previous.production_context;
    if context.source_basketball_revision >= save.basketball.revision {
        return validate_programs_source_witness(context, save, season);
    }
    let mut original = save.clone();
    let basketball = &mut original.basketball;
    let roster = basketball
        .rosters
        .iter()
        .find(|row| row.program_id.as_str() == previous.control.anchor_program_id)
        .ok_or(PersistenceError::ProgramsDigestMismatch)?;
    let rotation = basketball
        .rotations
        .iter_mut()
        .find(|row| row.program_id == roster.program_id)
        .ok_or(PersistenceError::ProgramsDigestMismatch)?;
    *rotation = crate::solve_rotation(roster, &basketball.players, &save.world.ruleset)
        .map_err(|_| PersistenceError::ProgramsDigestMismatch)?;
    basketball.revision = context.source_basketball_revision;
    original.basketball = original.basketball.canonicalize();
    validate_programs_source_witness(context, &original, season)
}

pub(super) fn prepare_programs_clock_advance(
    transaction: &Transaction<'_>,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
    request_id: &str,
    recruiting: Option<(u64, &str)>,
) -> Result<Option<PreparedProgramsClockAdvance>, PersistenceError> {
    let Some(row) = load_programs_index_row(transaction)? else {
        return Ok(None);
    };
    let previous = decode_programs_index(row)?;
    validate_clock_source(&previous, save, season)?;
    validate_programs_bucket_roots(transaction, &previous)?;
    let mut state = load_and_validate_programs_state(transaction, &previous)?;
    validate_programs_journal(transaction, Some(&previous))?;

    let action = ProgramsAction::AdvanceToDay {
        action_id: request_id.to_owned(),
        day: next_world.calendar.day_of_season,
    };
    let action_json = serde_json::to_string(&action)?;
    let action_digest = domain_hash(b"cbb-game/programs-action/v1\0", action_json.as_bytes());
    let request_hash = domain_hash(
        b"cbb-game/programs-calendar-request/v1\0",
        &serde_json::to_vec(&(
            request_id,
            save.world.revision,
            season.revision,
            next_world.calendar.day_of_season,
        ))?,
    );
    let before_offers = state.job_offers.clone();
    let result = state
        .apply_action(action)
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
    state.action_receipts.remove(request_id);
    let next_context = {
        let context = state.production_context.as_mut().ok_or_else(|| {
            PersistenceError::InvalidProgramsState(
                "Programs production context is missing during calendar advancement".to_owned(),
            )
        })?;
        context.source_world_revision = next_world.revision;
        context.source_world_digest =
            source_witness_digest(b"cbb-game/programs-source-world/v1\0", next_world)?;
        context.source_basketball_revision = save.basketball.revision;
        context.source_basketball_digest = source_witness_digest(
            b"cbb-game/programs-source-basketball/v1\0",
            &save.basketball,
        )?;
        context.season_id = next_world.calendar.season_id.to_string();
        context.season_year = next_world.calendar.season_year;
        context.payload_hash = production_context_payload_hash(context);
        context.clone()
    };
    state
        .validate()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;

    let mut next = previous.clone();
    next.revision = previous.revision.checked_add(1).ok_or_else(|| {
        PersistenceError::InvalidProgramsState("Programs revision overflow".to_owned())
    })?;
    next.day = state.day;
    next.season = state.season;
    next.production_context = next_context;
    next.authoritative_digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
    next.orchestration_refs.basketball = ProgramsDomainRef {
        revision: save.basketball.revision,
        digest: basketball_snapshot_digest(&save.basketball, &save.world)?,
    };
    next.orchestration_refs.world = ProgramsDomainRef {
        revision: next_world.revision,
        digest: authoritative_world_digest(next_world)?,
    };
    next.orchestration_refs.season = ProgramsDomainRef {
        revision: next_season.revision,
        digest: season_snapshot_digest(next_season, next_world)?,
    };
    next.orchestration_refs.recruiting = recruiting.map(|(revision, digest)| ProgramsDomainRef {
        revision,
        digest: digest.to_owned(),
    });
    let changed_offers = state
        .job_offers
        .iter()
        .filter_map(|(id, offer)| (before_offers.get(id) != Some(offer)).then_some(id.clone()))
        .collect();

    Ok(Some(PreparedProgramsClockAdvance {
        operation: "calendar-advance",
        previous,
        next,
        state,
        changed_offers,
        action_digest,
        request_hash,
        result,
    }))
}

pub(super) fn persist_programs_clock_advance(
    transaction: &Transaction<'_>,
    mut prepared: PreparedProgramsClockAdvance,
    request_id: &str,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<ProgramsAuthorityIndex, PersistenceError> {
    let operation = prepared.operation;
    for offer_id in &prepared.changed_offers {
        let offer = prepared
            .state
            .job_offers
            .get(offer_id)
            .ok_or(PersistenceError::ProgramsDigestMismatch)?;
        update_offer_entity(transaction, offer_id, prepared.next.revision, offer)?;
        rebuild_bucket(transaction, "offer", bucket_for_id(offer_id))?;
    }
    prepared.next.offer_root_digest = load_top_root(transaction, "offer")?;
    prepared.next.orchestration_refs.orchestration = ProgramsDomainRef {
        revision: checkpoint.sequence,
        digest: checkpoint.checkpoint_digest.clone(),
    };
    prepared.next.orchestration_refs_hash =
        orchestration_refs_hash(&prepared.next.orchestration_refs)?;
    prepared.next.journal_count = prepared.next.journal_count.checked_add(1).ok_or_else(|| {
        PersistenceError::InvalidProgramsState("Programs journal count overflow".to_owned())
    })?;
    prepared.next.audit_digest = journal_audit_digest(JournalAuditDigestInput {
        revision: prepared.next.revision,
        request_id,
        operation,
        request_hash: &prepared.request_hash,
        action_digest: &prepared.action_digest,
        previous_state_digest: Some(&prepared.previous.authoritative_digest),
        state_digest: &prepared.next.authoritative_digest,
        result_hash: &result_hash(Some(&prepared.result))?,
        refs_hash: &prepared.next.orchestration_refs_hash,
        previous_audit_digest: Some(&prepared.previous.audit_digest),
    });
    let save = load_authoritative_save_snapshot(transaction)?;
    let projection = build_projection(&prepared.next, &prepared.state, &save.basketball)?;
    update_programs_index(transaction, &prepared.previous, &prepared.next)?;
    insert_programs_journal(
        transaction,
        JournalInsert {
            revision: prepared.next.revision,
            request_id,
            operation,
            request_hash: &prepared.request_hash,
            action_digest: &prepared.action_digest,
            previous_state_digest: Some(&prepared.previous.authoritative_digest),
            state_digest: &prepared.next.authoritative_digest,
            result: Some(&prepared.result),
            projection: &projection,
            refs: &prepared.next.orchestration_refs,
            checkpoint,
            previous_audit_digest: Some(&prepared.previous.audit_digest),
            audit_digest: &prepared.next.audit_digest,
        },
    )?;
    Ok(prepared.next)
}

impl SaveStore {
    /// Read-only route entry. Missing Programs authority is returned as `None`;
    /// this method never initializes it.
    pub fn load_programs_index(&self) -> Result<Option<ProgramsAuthorityIndex>, PersistenceError> {
        let Some(row) = load_programs_index_row(&self.connection)? else {
            return Ok(None);
        };
        let index = decode_programs_index(row)?;
        validate_programs_bucket_roots(&self.connection, &index)?;
        Ok(Some(index))
    }

    /// Read one institution for a public team profile without changing control.
    pub fn load_scouted_institution(
        &self,
        id: &str,
    ) -> Result<Option<ProgramInstitution>, PersistenceError> {
        if self.load_programs_index()?.is_none() {
            return Ok(None);
        }
        load_entity_by_id::<ProgramInstitution>(
            &self.connection,
            "programs_program_state",
            "program_id",
            "program",
            id,
        )?
        .filter(|school| school.id == id)
        .map(Some)
        .ok_or(PersistenceError::ProgramsDigestMismatch)
    }

    /// Loads current historical prestige (0..=1000) for all persisted programs.
    /// Returns an empty map when the Programs domain has not been initialized yet.
    pub fn load_program_prestiges(&self) -> Result<BTreeMap<String, u16>, PersistenceError> {
        if self.load_programs_index()?.is_none() {
            return Ok(BTreeMap::new());
        }
        let mut statement = self
            .connection
            .prepare("SELECT program_id, payload_json FROM programs_program_state")?;
        let rows = statement.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        let mut prestiges = BTreeMap::new();
        for row in rows {
            let (program_id, payload_json) = row?;
            let institution: ProgramInstitution = serde_json::from_str(&payload_json)?;
            prestiges.insert(program_id, institution.reputation.historical_prestige);
        }
        Ok(prestiges)
    }

    /// Loads the deterministic controlled-program projection. It does not
    /// initialize a migrated or newly-opened save.
    pub fn load_programs_projection(&self) -> Result<Option<ProgramsProjection>, PersistenceError> {
        load_programs_projection_from_connection(&self.connection)
    }

    /// Loads the controlled-program projection and its current job-security
    /// score in a single verified pass.
    pub fn load_programs_projection_with_job_security(
        &self,
    ) -> Result<Option<(ProgramsProjection, Option<u16>)>, PersistenceError> {
        let Some(projection) = load_programs_projection_from_connection(&self.connection)? else {
            return Ok(None);
        };
        let security = load_controlled_job_security_for_projection(&self.connection, &projection)?;
        Ok(Some((projection, security)))
    }

    /// Loads the controlled coach's current job-security score from its
    /// authoritative shard. This remains separate from the durable Programs
    /// projection so existing replay payloads retain their wire shape.
    pub fn load_programs_controlled_job_security(&self) -> Result<Option<u16>, PersistenceError> {
        let Some(projection) = self.load_programs_projection()? else {
            return Ok(None);
        };
        load_controlled_job_security_for_projection(&self.connection, &projection)
    }

    /// Computes the exact Programs authority that an atomic season rollover
    /// will persist. This is read-only and is recomputed inside the commit
    /// transaction before any rows are replaced.
    pub fn preview_programs_season_rollover(
        &self,
        next_world: &WorldSnapshot,
        next_basketball: &BasketballSnapshot,
        next_season: &SeasonSnapshot,
    ) -> Result<ProgramsState, PersistenceError> {
        let current_save = load_authoritative_save_snapshot(&self.connection)?;
        let current_season_record =
            load_season_record(&self.connection)?.ok_or(PersistenceError::SeasonNotFound)?;
        let current_season = decode_season_record(current_season_record, &current_save.world)?;
        carry_programs_for_season_rollover(
            &self.connection,
            &current_save,
            &current_season,
            next_world,
            next_basketball,
            next_season,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn initialize_programs_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_checkpoint_digest: &str,
        mut authority: ProgramsState,
        cancel_before_persist: bool,
    ) -> Result<ProgramsPersistenceResult, PersistenceError> {
        validate_programs_request(request_id, "initialize", request_hash)?;
        if !authority.action_receipts.is_empty() {
            return Err(PersistenceError::InvalidProgramsState(
                "durable Programs initialization cannot import transient action receipts"
                    .to_owned(),
            ));
        }
        authority
            .validate()
            .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
        let authority_source_digest = authority
            .authoritative_digest()
            .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) = load_programs_replay(
            &transaction,
            request_id,
            "initialize",
            request_hash,
            &authority_source_digest,
        )? {
            return Ok(replay);
        }
        if load_programs_index_row(&transaction)?.is_some() {
            return Err(PersistenceError::ProgramsAlreadyExists);
        }
        if cancel_before_persist {
            return Err(PersistenceError::ProgramsCancelled);
        }

        let (save, season, previous_checkpoint, previous_refs) =
            load_programs_source_boundary(&transaction, expected_checkpoint_digest)?;
        validate_initial_authority(&authority, &save, &season)?;
        authority.action_receipts.clear();

        let buckets = insert_initial_entities(&transaction, &authority)?;
        insert_bucket_roots(&transaction, "program", &buckets.programs)?;
        insert_bucket_roots(&transaction, "coach", &buckets.coaches)?;
        insert_bucket_roots(&transaction, "contract", &buckets.contracts)?;
        insert_bucket_roots(&transaction, "offer", &buckets.offers)?;
        insert_bucket_roots(&transaction, "security", &buckets.security)?;
        insert_initial_season_evaluations(&transaction, &authority)?;

        let mut index = build_index(
            &authority,
            &previous_refs,
            &buckets,
            authority_source_digest.clone(),
        )?;
        let checkpoint = advance_programs_checkpoint(
            &previous_checkpoint,
            request_id,
            index.revision,
            &index.authoritative_digest,
            &index.simulation_version,
        )?;
        validate_next_recruiting_checkpoint(
            &checkpoint,
            &previous_checkpoint,
            &save.world,
            &season,
        )?;
        let mut refs = previous_refs;
        refs.orchestration = ProgramsDomainRef {
            revision: checkpoint.sequence,
            digest: checkpoint.checkpoint_digest.clone(),
        };
        index.orchestration_refs = refs.clone();
        index.orchestration_refs_hash = orchestration_refs_hash(&refs)?;
        let operation = "initialize";
        let previous_audit = None;
        index.audit_digest = journal_audit_digest(JournalAuditDigestInput {
            revision: 0,
            request_id,
            operation,
            request_hash,
            action_digest: &authority_source_digest,
            previous_state_digest: None,
            state_digest: &index.authoritative_digest,
            result_hash: &result_hash(None)?,
            refs_hash: &index.orchestration_refs_hash,
            previous_audit_digest: previous_audit,
        });
        index.journal_count = 1;
        let projection = build_projection(&index, &authority, &save.basketball)?;
        insert_programs_index(&transaction, &index)?;
        insert_programs_journal(
            &transaction,
            JournalInsert {
                revision: 0,
                request_id,
                operation,
                request_hash,
                action_digest: &authority_source_digest,
                previous_state_digest: None,
                state_digest: &index.authoritative_digest,
                result: None,
                projection: &projection,
                refs: &refs,
                checkpoint: &checkpoint,
                previous_audit_digest: None,
                audit_digest: &index.audit_digest,
            },
        )?;
        replace_orchestration_checkpoint(&transaction, &previous_checkpoint, &checkpoint)?;
        transaction.commit()?;
        Ok(ProgramsPersistenceResult {
            projection,
            result: None,
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_programs_action_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_revision: u64,
        expected_state_digest: &str,
        expected_orchestration_refs_hash: &str,
        expected_checkpoint_digest: &str,
        action: ProgramsAction,
        cancel_before_persist: bool,
    ) -> Result<ProgramsPersistenceResult, PersistenceError> {
        let (operation, program_id) = match &action {
            ProgramsAction::SubmitBoosterRequest { request, .. } => {
                ("submit-booster-request", request.program_id.clone())
            }
            ProgramsAction::AdvanceFacilityProject { program_id, .. } => {
                ("advance-facility-project", program_id.clone())
            }
            _ => ("unavailable-programs-action", String::new()),
        };
        validate_programs_request(request_id, operation, request_hash)?;
        if action.action_id() != request_id {
            return Err(PersistenceError::InvalidProgramsState(
                "Programs action ID must equal the durable request ID".to_owned(),
            ));
        }
        if classify_programs_action_for_persistence(&action)
            == ProgramsPersistenceClass::AtomicAuthorityUnavailable
        {
            return Err(PersistenceError::ProgramsAtomicAuthorityUnavailable(
                blocked_action_reason(&action).to_owned(),
            ));
        }
        let action_json = serde_json::to_string(&action)?;
        let action_digest = domain_hash(b"cbb-game/programs-action/v1\0", action_json.as_bytes());

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) = load_programs_replay(
            &transaction,
            request_id,
            operation,
            request_hash,
            &action_digest,
        )? {
            return Ok(replay);
        }

        let index = decode_programs_index(
            load_programs_index_row(&transaction)?.ok_or(PersistenceError::ProgramsNotFound)?,
        )?;
        if index.revision != expected_revision
            || index.authoritative_digest != expected_state_digest
        {
            return Err(PersistenceError::ProgramsRevisionConflict);
        }
        if index.orchestration_refs_hash != expected_orchestration_refs_hash {
            return Err(PersistenceError::ProgramsRevisionConflict);
        }
        let (save, season, previous_checkpoint, previous_refs) =
            load_programs_source_boundary(&transaction, expected_checkpoint_digest)?;
        validate_programs_source_witness(&index.production_context, &save, &season)?;
        if previous_refs != index.orchestration_refs
            || orchestration_refs_hash(&previous_refs)? != index.orchestration_refs_hash
        {
            return Err(PersistenceError::ProgramsRevisionConflict);
        }
        validate_programs_bucket_roots(&transaction, &index)?;
        let mut state = load_and_validate_programs_state(&transaction, &index)?;
        validate_programs_journal(&transaction, Some(&index))?;
        let before_programs = state.programs.clone();
        let before_coaches = state.coaches.clone();
        let before_contracts = state.contracts.clone();
        let before_offers = state.job_offers.clone();
        let before_security = state.coach_security.clone();
        let dynasty_control = load_dynasty_control_record(&transaction)?.ok_or(
            PersistenceError::ProgramsAtomicAuthorityUnavailable(
                "Programs actions require an active dynasty control record".to_owned(),
            ),
        )?;
        if program_id != index.control.anchor_program_id
            || program_id != index.production_context.controlled_program_id
            || program_id != dynasty_control.program_id
        {
            return Err(PersistenceError::ProgramsAtomicAuthorityUnavailable(
                "Programs actions are limited to the user-controlled program".to_owned(),
            ));
        }
        let previous_project_authorization = match &action {
            ProgramsAction::AdvanceFacilityProject { project_id, .. } => {
                let project = state
                    .programs
                    .get(&program_id)
                    .and_then(|program| program.projects.get(project_id))
                    .ok_or_else(|| {
                        PersistenceError::InvalidProgramsState(
                            "facility project is not persisted for the controlled program"
                                .to_owned(),
                        )
                    })?;
                if project.authorization.amount <= 0
                    || project.authorization.source_quote_id.is_empty()
                    || matches!(
                        project.stage,
                        sim_programs::ProjectStage::Completed
                            | sim_programs::ProjectStage::Cancelled
                    )
                {
                    return Err(PersistenceError::InvalidProgramsState(
                        "facility advancement requires an active project with embedded authorization"
                            .to_owned(),
                    ));
                }
                Some(project.authorization.clone())
            }
            ProgramsAction::SubmitBoosterRequest { .. } => None,
            _ => unreachable!("blocked Programs variants return before opening a transaction"),
        };
        let result = state
            .apply_action(action)
            .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
        state.action_receipts.remove(request_id);
        state
            .validate()
            .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
        if state.coaches != before_coaches
            || state.contracts != before_contracts
            || state.job_offers != before_offers
            || state.coach_security != before_security
            || state
                .programs
                .iter()
                .any(|(id, program)| id != &program_id && before_programs.get(id) != Some(program))
            || state.programs.len() != before_programs.len()
        {
            return Err(PersistenceError::InvalidProgramsState(
                "local Programs action attempted to mutate non-local Programs authority".to_owned(),
            ));
        }
        if let Some(previous_authorization) = previous_project_authorization {
            let next_authorization = match &result {
                ProgramsActionResult::Applied => state
                    .programs
                    .get(&program_id)
                    .and_then(|program| {
                        before_programs
                            .get(&program_id)
                            .and_then(|previous| {
                                previous
                                    .projects
                                    .iter()
                                    .find(|(_, project)| {
                                        project.authorization == previous_authorization
                                    })
                                    .map(|(project_id, _)| project_id)
                            })
                            .and_then(|project_id| program.projects.get(project_id))
                    })
                    .map(|project| &project.authorization),
                _ => None,
            };
            if next_authorization != Some(&previous_authorization) {
                return Err(PersistenceError::InvalidProgramsState(
                    "facility advancement attempted to replace its persisted authorization"
                        .to_owned(),
                ));
            }
        }
        if cancel_before_persist {
            return Err(PersistenceError::ProgramsCancelled);
        }

        let next_revision = index.revision.checked_add(1).ok_or_else(|| {
            PersistenceError::InvalidProgramsState("Programs revision overflow".to_owned())
        })?;
        let changed_program = state.programs.get(&program_id).ok_or_else(|| {
            PersistenceError::InvalidProgramsState(
                "booster request references a missing program".to_owned(),
            )
        })?;
        update_program_entity(&transaction, &program_id, next_revision, changed_program)?;
        rebuild_bucket(&transaction, "program", bucket_for_id(&program_id))?;

        let mut next_index = index.clone();
        next_index.revision = next_revision;
        next_index.authoritative_digest = state
            .authoritative_digest()
            .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
        next_index.program_root_digest = load_top_root(&transaction, "program")?;
        let checkpoint = advance_programs_checkpoint(
            &previous_checkpoint,
            request_id,
            next_index.revision,
            &next_index.authoritative_digest,
            &next_index.simulation_version,
        )?;
        validate_next_recruiting_checkpoint(
            &checkpoint,
            &previous_checkpoint,
            &save.world,
            &season,
        )?;
        let mut refs = previous_refs;
        refs.orchestration = ProgramsDomainRef {
            revision: checkpoint.sequence,
            digest: checkpoint.checkpoint_digest.clone(),
        };
        next_index.orchestration_refs = refs.clone();
        next_index.orchestration_refs_hash = orchestration_refs_hash(&refs)?;
        next_index.journal_count = next_index.journal_count.checked_add(1).ok_or_else(|| {
            PersistenceError::InvalidProgramsState("Programs journal count overflow".to_owned())
        })?;
        next_index.audit_digest = journal_audit_digest(JournalAuditDigestInput {
            revision: next_revision,
            request_id,
            operation,
            request_hash,
            action_digest: &action_digest,
            previous_state_digest: Some(&index.authoritative_digest),
            state_digest: &next_index.authoritative_digest,
            result_hash: &result_hash(Some(&result))?,
            refs_hash: &next_index.orchestration_refs_hash,
            previous_audit_digest: Some(&index.audit_digest),
        });
        let projection = build_projection(&next_index, &state, &save.basketball)?;
        update_programs_index(&transaction, &index, &next_index)?;
        insert_programs_journal(
            &transaction,
            JournalInsert {
                revision: next_revision,
                request_id,
                operation,
                request_hash,
                action_digest: &action_digest,
                previous_state_digest: Some(&index.authoritative_digest),
                state_digest: &next_index.authoritative_digest,
                result: Some(&result),
                projection: &projection,
                refs: &refs,
                checkpoint: &checkpoint,
                previous_audit_digest: Some(&index.audit_digest),
                audit_digest: &next_index.audit_digest,
            },
        )?;
        replace_orchestration_checkpoint(&transaction, &previous_checkpoint, &checkpoint)?;
        transaction.commit()?;
        Ok(ProgramsPersistenceResult {
            projection,
            result: Some(result),
            checkpoint,
            idempotent_replay: false,
        })
    }
}

fn load_controlled_job_security_for_projection(
    connection: &Connection,
    projection: &ProgramsProjection,
) -> Result<Option<u16>, PersistenceError> {
    let Some(coach) = projection.controlled_coach.as_ref() else {
        return Ok(None);
    };
    let security = load_entity_by_id::<u16>(
        connection,
        "programs_security_state",
        "coach_id",
        "security",
        &coach.id,
    )?
    .ok_or(PersistenceError::ProgramsDigestMismatch)?;
    if security > 1_000 {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(Some(security))
}

pub(super) fn load_programs_projection_from_connection(
    connection: &Connection,
) -> Result<Option<ProgramsProjection>, PersistenceError> {
    let Some(index) = load_programs_index_row(connection)?
        .map(decode_programs_index)
        .transpose()?
    else {
        return Ok(None);
    };
    validate_programs_bucket_roots(connection, &index)?;
    validate_programs_journal(connection, Some(&index))?;
    Ok(Some(load_projection_from_shards(connection, &index)?))
}

pub(super) fn replace_programs_for_season_rollover(
    transaction: &Transaction<'_>,
    next_world: &WorldSnapshot,
    next_basketball: &BasketballSnapshot,
    next_season: &SeasonSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
    mut authority: ProgramsState,
) -> Result<ProgramsAuthorityIndex, PersistenceError> {
    if !authority.action_receipts.is_empty() {
        return Err(PersistenceError::InvalidProgramsState(
            "season rollover cannot import transient Programs action receipts".to_owned(),
        ));
    }
    authority
        .validate()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
    let authority_source_digest = authority
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
    let save = create_authoritative_save_snapshot(next_world.clone(), next_basketball.clone())?;
    validate_rollover_authority(&authority, &save, next_season)?;
    authority.action_receipts.clear();

    let refs = ProgramsOrchestrationRefs {
        world: ProgramsDomainRef {
            revision: next_world.revision,
            digest: authoritative_world_digest(next_world)?,
        },
        basketball: ProgramsDomainRef {
            revision: next_basketball.revision,
            digest: basketball_snapshot_digest(next_basketball, next_world)?,
        },
        season: ProgramsDomainRef {
            revision: next_season.revision,
            digest: season_snapshot_digest(next_season, next_world)?,
        },
        orchestration: ProgramsDomainRef {
            revision: checkpoint.sequence,
            digest: checkpoint.checkpoint_digest.clone(),
        },
        recruiting: None,
        careers: None,
        development: None,
        economy: None,
    };
    let buckets = insert_initial_entities(transaction, &authority)?;
    insert_bucket_roots(transaction, "program", &buckets.programs)?;
    insert_bucket_roots(transaction, "coach", &buckets.coaches)?;
    insert_bucket_roots(transaction, "contract", &buckets.contracts)?;
    insert_bucket_roots(transaction, "offer", &buckets.offers)?;
    insert_bucket_roots(transaction, "security", &buckets.security)?;
    insert_initial_season_evaluations(transaction, &authority)?;

    let mut index = build_index(&authority, &refs, &buckets, authority_source_digest.clone())?;
    let request_id = checkpoint.request_id.as_str();
    let operation = "season-rollover-initialize";
    let request_hash = domain_hash(
        b"cbb-game/programs-season-rollover-request/v1\0",
        request_id.as_bytes(),
    );
    index.audit_digest = journal_audit_digest(JournalAuditDigestInput {
        revision: 0,
        request_id,
        operation,
        request_hash: &request_hash,
        action_digest: &authority_source_digest,
        previous_state_digest: None,
        state_digest: &index.authoritative_digest,
        result_hash: &result_hash(None)?,
        refs_hash: &index.orchestration_refs_hash,
        previous_audit_digest: None,
    });
    index.journal_count = 1;
    let projection = build_projection(&index, &authority, next_basketball)?;
    insert_programs_index(transaction, &index)?;
    insert_programs_journal(
        transaction,
        JournalInsert {
            revision: 0,
            request_id,
            operation,
            request_hash: &request_hash,
            action_digest: &authority_source_digest,
            previous_state_digest: None,
            state_digest: &index.authoritative_digest,
            result: None,
            projection: &projection,
            refs: &refs,
            checkpoint,
            previous_audit_digest: None,
            audit_digest: &index.audit_digest,
        },
    )?;
    Ok(index)
}

pub(super) fn carry_programs_for_season_rollover(
    connection: &Connection,
    current_save: &AuthoritativeSaveSnapshot,
    current_season: &SeasonSnapshot,
    next_world: &WorldSnapshot,
    next_basketball: &BasketballSnapshot,
    next_season: &SeasonSnapshot,
) -> Result<ProgramsState, PersistenceError> {
    let index = decode_programs_index(
        load_programs_index_row(connection)?.ok_or(PersistenceError::ProgramsNotFound)?,
    )?;
    validate_programs_source_witness(&index.production_context, current_save, current_season)?;
    validate_programs_bucket_roots(connection, &index)?;
    validate_programs_journal(connection, Some(&index))?;
    let prior = load_and_validate_programs_state(connection, &index)?;
    rollover_production_programs(&prior, next_world, next_basketball, next_season)
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))
}

fn blocked_action_reason(action: &ProgramsAction) -> &'static str {
    match action {
        ProgramsAction::AddProgram { .. } | ProgramsAction::AddCoach { .. } => {
            "production identity authority cannot be changed through a runtime Programs command"
        }
        ProgramsAction::EmployCoach { .. } => {
            "employment requires atomic contract funding and cross-domain employment authority"
        }
        ProgramsAction::StartFacilityProject { .. } => {
            "starting a facility project requires an atomic Economy authorization"
        }
        ProgramsAction::AdvanceFacilityProject { .. } => {
            "facility advancement is available only for an already-authorized controlled project"
        }
        ProgramsAction::ResolveBoosterRequest { .. } => {
            "booster resolution requires an atomic Economy booking"
        }
        ProgramsAction::EvaluateSeason { .. } => {
            "season evaluation requires authoritative season, finance, recruiting, development, and Careers inputs"
        }
        ProgramsAction::FireCoach { .. } => {
            "firing requires atomic contract buyout, Economy, Careers, and employment updates"
        }
        ProgramsAction::CreateJobOffer { .. }
        | ProgramsAction::AcceptJobOffer { .. }
        | ProgramsAction::ResolveCarouselDecision { .. } => {
            "job carousel changes require atomic Economy, Careers, and multi-program employment authority"
        }
        ProgramsAction::AdvanceToDay { .. } => {
            "day advancement requires the authoritative World and Season clock"
        }
        ProgramsAction::SubmitBoosterRequest { .. } => {
            "booster submission is local and does not require external authority"
        }
    }
}

fn advance_programs_checkpoint(
    previous: &OrchestrationCheckpointRecord,
    request_id: &str,
    programs_revision: u64,
    programs_digest: &str,
    programs_state_version: &str,
) -> Result<OrchestrationCheckpointRecord, PersistenceError> {
    let sequence = previous.sequence.checked_add(1).ok_or_else(|| {
        PersistenceError::InvalidOrchestrationBoundary(
            "Programs checkpoint sequence overflow".to_owned(),
        )
    })?;
    let mut payload: serde_json::Value = serde_json::from_str(&previous.payload_json)?;
    let object = payload
        .as_object_mut()
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?;
    object.insert("sequence".to_owned(), serde_json::json!(sequence));
    object.insert(
        "previousCheckpointDigest".to_owned(),
        serde_json::json!(previous.checkpoint_digest),
    );
    let boundaries = object
        .get_mut("domainBoundaries")
        .and_then(serde_json::Value::as_array_mut)
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?;
    let programs_boundary = serde_json::json!({
        "domain": "programs",
        "stateReference": {
            "domain": "programs",
            "schemaVersion": PROGRAMS_SCHEMA_VERSION,
            "stateVersion": programs_state_version,
            "revision": programs_revision,
            "authoritativeDigest": programs_digest,
        },
        "blocker": null
    });
    if let Some(existing) = boundaries.iter_mut().find(|boundary| {
        boundary.get("domain").and_then(serde_json::Value::as_str) == Some("programs")
    }) {
        *existing = programs_boundary;
    } else {
        boundaries.push(programs_boundary);
    }
    let mut seen = BTreeSet::new();
    if boundaries.iter().any(|boundary| {
        boundary
            .get("domain")
            .and_then(serde_json::Value::as_str)
            .is_none_or(|domain| !seen.insert(domain.to_owned()))
    }) {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "orchestration domain boundaries contain duplicate or malformed domains".to_owned(),
        ));
    }
    // An in-season mutation changes the Programs reference even though the
    // clock stays on the same day. Keep its existing observation in sync.
    let mut clock: BoundaryClock = serde_json::from_value(payload["clock"].clone())?;
    if let Some(observation) = clock
        .observations
        .iter_mut()
        .find(|item| item.domain == "programs")
    {
        observation.source_revision = programs_revision;
        observation.source_digest = programs_digest.to_owned();
        let bytes = serde_json::to_vec(&(
            "cbb-dynasty/orchestrator-boundary/v1",
            (
                "season-clock",
                clock.schema_version,
                &clock.season_id,
                clock.season_year,
                clock.day,
                &clock.world_phase,
                &clock.workflow_phase,
                &clock.observations,
            ),
        ))?;
        clock.authoritative_digest = blake3::hash(&bytes).to_hex().to_string();
        payload["clock"] = serde_json::to_value(clock)?;
    }
    let checkpoint_digest = canonical_orchestration_boundary_digest(&payload)?;
    payload
        .as_object_mut()
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?
        .insert(
            "authoritativeDigest".to_owned(),
            serde_json::json!(checkpoint_digest),
        );
    let checkpoint = OrchestrationCheckpointRecord {
        boundary_schema_version: previous.boundary_schema_version,
        engine_version: previous.engine_version.clone(),
        sequence,
        request_id: request_id.to_owned(),
        world_revision: previous.world_revision,
        season_revision: previous.season_revision,
        world_digest: previous.world_digest.clone(),
        season_digest: previous.season_digest.clone(),
        previous_checkpoint_digest: Some(previous.checkpoint_digest.clone()),
        checkpoint_digest,
        payload_json: serde_json::to_string(&payload)?,
    };
    validate_orchestration_payload_projection(&checkpoint)?;
    Ok(checkpoint)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn advance_programs_and_economy_checkpoint(
    previous: &OrchestrationCheckpointRecord,
    request_id: &str,
    programs_revision: u64,
    programs_digest: &str,
    programs_state_version: &str,
    economy_schema_version: u16,
    economy_revision: u64,
    economy_digest: &str,
    economy_state_version: &str,
) -> Result<OrchestrationCheckpointRecord, PersistenceError> {
    let mut checkpoint = advance_programs_checkpoint(
        previous,
        request_id,
        programs_revision,
        programs_digest,
        programs_state_version,
    )?;
    let mut payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
    let boundaries = payload
        .as_object_mut()
        .and_then(|object| object.get_mut("domainBoundaries"))
        .and_then(serde_json::Value::as_array_mut)
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?;
    let economy_boundary = serde_json::json!({
        "domain": "economy",
        "stateReference": {
            "domain": "economy",
            "schemaVersion": economy_schema_version,
            "stateVersion": economy_state_version,
            "revision": economy_revision,
            "authoritativeDigest": economy_digest,
        },
        "blocker": null
    });
    if let Some(existing) = boundaries.iter_mut().find(|boundary| {
        boundary.get("domain").and_then(serde_json::Value::as_str) == Some("economy")
    }) {
        *existing = economy_boundary;
    } else {
        boundaries.push(economy_boundary);
    }
    let checkpoint_digest = canonical_orchestration_boundary_digest(&payload)?;
    payload
        .as_object_mut()
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?
        .insert(
            "authoritativeDigest".to_owned(),
            serde_json::json!(checkpoint_digest),
        );
    checkpoint.checkpoint_digest = checkpoint_digest;
    checkpoint.payload_json = serde_json::to_string(&payload)?;
    validate_orchestration_payload_projection(&checkpoint)?;
    Ok(checkpoint)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryDigestPayload {
    schema_version: u16,
    engine_version: String,
    sequence: u64,
    previous_checkpoint_digest: Option<String>,
    id_registry: BoundaryIdRegistry,
    clock: BoundaryClock,
    domain_boundaries: Vec<BoundaryResume>,
    source_world_revision: u64,
    source_season_revision: u64,
    source_world_digest: String,
    source_season_digest: String,
}

#[derive(Serialize, Deserialize)]
struct BoundaryIdRegistry {
    bindings: Vec<BoundaryIdBinding>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryIdBinding {
    source: BoundaryIdSource,
    canonical_id: BoundaryCanonicalId,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryIdSource {
    domain: String,
    namespace: String,
    raw_id: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryCanonicalId {
    entity_type: String,
    entity_id: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryClock {
    schema_version: u16,
    season_id: String,
    season_year: u16,
    day: u16,
    world_phase: String,
    workflow_phase: String,
    observations: Vec<BoundaryClockObservation>,
    authoritative_digest: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryClockObservation {
    domain: String,
    precision: String,
    observed_season_id: Option<String>,
    observed_season_year: Option<u16>,
    observed_day: Option<u16>,
    observed_week: Option<u16>,
    source_revision: u64,
    source_digest: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryResume {
    domain: String,
    state_reference: Option<BoundaryStateReference>,
    blocker: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryStateReference {
    domain: String,
    schema_version: u16,
    state_version: String,
    revision: u64,
    authoritative_digest: String,
}

fn canonical_orchestration_boundary_digest(
    payload: &serde_json::Value,
) -> Result<String, PersistenceError> {
    let boundary: BoundaryDigestPayload = serde_json::from_value(payload.clone())?;
    let digest_input = serde_json::to_vec(&(
        "cbb-dynasty/orchestrator-persisted-season-boundary/v1",
        boundary.schema_version,
        &boundary.engine_version,
        boundary.sequence,
        &boundary.previous_checkpoint_digest,
        &boundary.id_registry,
        &boundary.clock,
        &boundary.domain_boundaries,
        boundary.source_world_revision,
        boundary.source_season_revision,
        &boundary.source_world_digest,
        &boundary.source_season_digest,
    ))?;
    Ok(blake3::hash(&digest_input).to_hex().to_string())
}

fn load_programs_source_boundary(
    connection: &Connection,
    expected_checkpoint_digest: &str,
) -> Result<
    (
        AuthoritativeSaveSnapshot,
        SeasonSnapshot,
        OrchestrationCheckpointRecord,
        ProgramsOrchestrationRefs,
    ),
    PersistenceError,
> {
    let save = load_authoritative_save_snapshot(connection)?;
    let season_record = load_season_record(connection)?.ok_or(PersistenceError::SeasonNotFound)?;
    let season = decode_season_record(season_record, &save.world)?;
    let checkpoint =
        load_orchestration_record(connection)?.ok_or(PersistenceError::OrchestrationNotFound)?;
    validate_orchestration_record(&checkpoint, &save.world, &season)?;
    validate_orchestration_payload_projection(&checkpoint)?;
    if checkpoint.checkpoint_digest != expected_checkpoint_digest {
        return Err(PersistenceError::OrchestrationRevisionConflict);
    }
    let refs = build_orchestration_refs(connection, &save, &season, &checkpoint)?;
    Ok((save, season, checkpoint, refs))
}

fn build_orchestration_refs(
    connection: &Connection,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<ProgramsOrchestrationRefs, PersistenceError> {
    let recruiting = load_recruiting_record(connection, &save.world, season)?
        .map(|state| {
            Ok::<_, PersistenceError>(ProgramsDomainRef {
                revision: state.revision,
                digest: state
                    .authoritative_digest()
                    .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?,
            })
        })
        .transpose()?;
    let economy = load_economy_record(connection, &save.world, season)?
        .map(|state| {
            Ok::<_, PersistenceError>(ProgramsDomainRef {
                revision: state.revision,
                digest: state
                    .authoritative_digest()
                    .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?,
            })
        })
        .transpose()?;
    let development = development_persistence::load_development_index(
        connection,
        &save.world,
        season,
        &save.basketball,
    )?
    .map(|state| ProgramsDomainRef {
        revision: state.revision,
        digest: state.authoritative_digest,
    });
    let careers = careers_persistence::load_careers_index_for_backup(connection)?.map(|state| {
        ProgramsDomainRef {
            revision: state.revision,
            digest: state.authoritative_digest,
        }
    });
    Ok(ProgramsOrchestrationRefs {
        world: ProgramsDomainRef {
            revision: save.world.revision,
            digest: authoritative_world_digest(&save.world)?,
        },
        basketball: ProgramsDomainRef {
            revision: save.basketball.revision,
            digest: basketball_snapshot_digest(&save.basketball, &save.world)?,
        },
        season: ProgramsDomainRef {
            revision: season.revision,
            digest: season_snapshot_digest(season, &save.world)?,
        },
        orchestration: ProgramsDomainRef {
            revision: checkpoint.sequence,
            digest: checkpoint.checkpoint_digest.clone(),
        },
        recruiting,
        careers,
        development,
        economy,
    })
}

fn validate_initial_authority(
    authority: &ProgramsState,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    validate_production_authority(authority, save, season, true)
}

fn validate_rollover_authority(
    authority: &ProgramsState,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    validate_production_authority(authority, save, season, false)
}

fn validate_production_authority(
    authority: &ProgramsState,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    require_exact_contract_count: bool,
) -> Result<(), PersistenceError> {
    let expected = if save.world.ruleset.id.as_str() == crate::division_one::RULESET {
        crate::division_one::TEAM_COUNT
    } else {
        crate::DEFAULT_PROGRAM_COUNT
    };
    if authority.programs.len() != expected
        || save.world.universe.programs.len() != expected
        || authority.coaches.len() != expected
        || if require_exact_contract_count {
            authority.contracts.len() != expected
        } else {
            authority.contracts.len() < expected
        }
        || authority.coach_security.len() != expected
    {
        return Err(PersistenceError::InvalidProgramsState(format!(
            "production Programs authority requires exactly {expected} programs, coaches, and security records plus complete contract history"
        )));
    }
    let world_program_ids = save
        .world
        .universe
        .programs
        .iter()
        .map(|program| program.id.to_string())
        .collect::<BTreeSet<_>>();
    if authority.programs.keys().cloned().collect::<BTreeSet<_>>() != world_program_ids {
        return Err(PersistenceError::InvalidProgramsState(
            "Programs identities do not exactly match World authority".to_owned(),
        ));
    }
    // ProgramsState validation already enforces the exact relationship between a
    // program, its head coach, and its active contract. Vacant institutions are
    // valid production authority after a firing and must survive initialization
    // and season rollover so the coaching market can fill them.
    let context = authority.production_context.as_ref().ok_or_else(|| {
        PersistenceError::InvalidProgramsState(
            "production Programs context is required for durable initialization".to_owned(),
        )
    })?;
    validate_programs_source_witness(context, save, season)?;
    if authority.season != save.world.calendar.season_year
        || authority.day != save.world.calendar.day_of_season
    {
        return Err(PersistenceError::InvalidProgramsState(
            "Programs clock does not match World authority".to_owned(),
        ));
    }
    Ok(())
}

fn validate_programs_source_witness(
    context: &ProgramsProductionContext,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let world_witness = source_witness_digest(b"cbb-game/programs-source-world/v1\0", &save.world)?;
    let basketball_witness = source_witness_digest(
        b"cbb-game/programs-source-basketball/v1\0",
        &save.basketball,
    )?;
    if context.source_save_id != save.world.save_id.to_string()
        || context.source_world_revision != save.world.revision
        || context.source_basketball_revision != save.basketball.revision
        || context.source_world_digest != world_witness
        || context.source_basketball_digest != basketball_witness
        || context.season_id != save.world.calendar.season_id.to_string()
        || context.season_year != save.world.calendar.season_year
        || season.season_id != save.world.calendar.season_id
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(())
}

fn source_witness_digest(
    domain: &[u8],
    value: &impl Serialize,
) -> Result<String, PersistenceError> {
    Ok(domain_hash(domain, &serde_json::to_vec(value)?))
}

fn build_index(
    state: &ProgramsState,
    refs: &ProgramsOrchestrationRefs,
    buckets: &InitialBuckets,
    authoritative_digest: String,
) -> Result<ProgramsAuthorityIndex, PersistenceError> {
    let context = state.production_context.clone().ok_or_else(|| {
        PersistenceError::InvalidProgramsState("Programs production context is missing".to_owned())
    })?;
    let refs_hash = orchestration_refs_hash(refs)?;
    Ok(ProgramsAuthorityIndex {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        simulation_version: state.simulation_version.clone(),
        revision: 0,
        authoritative_digest,
        seed: state.seed,
        season: state.season,
        day: state.day,
        control: state.control.clone(),
        production_context: context,
        program_root_digest: top_root("program", &buckets.programs),
        coach_root_digest: top_root("coach", &buckets.coaches),
        contract_root_digest: top_root("contract", &buckets.contracts),
        offer_root_digest: top_root("offer", &buckets.offers),
        security_root_digest: top_root("security", &buckets.security),
        program_count: checked_count(state.programs.len())?,
        coach_count: checked_count(state.coaches.len())?,
        contract_count: checked_count(state.contracts.len())?,
        offer_count: checked_count(state.job_offers.len())?,
        security_count: checked_count(state.coach_security.len())?,
        orchestration_refs: refs.clone(),
        orchestration_refs_hash: refs_hash,
        journal_count: 0,
        audit_digest: empty_digest(),
    })
}

fn checked_count(value: usize) -> Result<u32, PersistenceError> {
    u32::try_from(value).map_err(|_| {
        PersistenceError::InvalidProgramsState("Programs entity count overflow".to_owned())
    })
}

fn build_projection(
    index: &ProgramsAuthorityIndex,
    state: &ProgramsState,
    basketball: &BasketballSnapshot,
) -> Result<ProgramsProjection, PersistenceError> {
    let controlled_program = state
        .programs
        .get(&index.production_context.controlled_program_id)
        .cloned()
        .ok_or(PersistenceError::ProgramsDigestMismatch)?;
    let controlled_coach = index
        .production_context
        .controlled_coach_id
        .as_ref()
        .map(|coach_id| {
            state
                .coaches
                .get(coach_id)
                .cloned()
                .ok_or(PersistenceError::ProgramsDigestMismatch)
        })
        .transpose()?
        .or_else(|| {
            controlled_program
                .head_coach_id
                .as_ref()
                .and_then(|coach_id| state.coaches.get(coach_id).cloned())
        });
    let controlled_contract = controlled_program
        .active_contract_id
        .as_ref()
        .map(|contract_id| {
            state
                .contracts
                .get(contract_id)
                .cloned()
                .ok_or(PersistenceError::ProgramsDigestMismatch)
        })
        .transpose()?;
    let relevant_job_offers = state
        .job_offers
        .values()
        .filter(|offer| {
            offer.program_id == controlled_program.id
                || controlled_coach
                    .as_ref()
                    .is_some_and(|coach| offer.coach_id == coach.id)
        })
        .cloned()
        .collect::<Vec<_>>();
    let eligible_coaches = state
        .coaches
        .values()
        .filter(|coach| coach.current_program_id.is_none())
        .cloned()
        .collect::<Vec<_>>();
    let coach_identities = build_coach_identity_projection(
        basketball,
        controlled_coach.as_ref(),
        &relevant_job_offers,
        &eligible_coaches,
    )?;
    Ok(ProgramsProjection {
        projection_version: PROGRAMS_PROJECTION_VERSION,
        index: index.clone(),
        controlled_program,
        controlled_coach,
        controlled_contract,
        relevant_job_offers,
        eligible_coaches,
        coach_identities,
    })
}

fn build_coach_identity_projection(
    basketball: &BasketballSnapshot,
    controlled_coach: Option<&CoachProfile>,
    relevant_job_offers: &[JobOffer],
    eligible_coaches: &[CoachProfile],
) -> Result<BTreeMap<String, CoachIdentityProjection>, PersistenceError> {
    let requested_ids = controlled_coach
        .into_iter()
        .map(|coach| coach.id.as_str())
        .chain(eligible_coaches.iter().map(|coach| coach.id.as_str()))
        .chain(
            relevant_job_offers
                .iter()
                .map(|offer| offer.coach_id.as_str()),
        )
        .collect::<BTreeSet<_>>();
    let basketball_coaches = basketball
        .coaches
        .iter()
        .map(|coach| (coach.id.as_str(), coach))
        .collect::<BTreeMap<_, _>>();
    requested_ids
        .into_iter()
        .map(|coach_id| {
            let coach = basketball_coaches
                .get(coach_id)
                .ok_or(PersistenceError::ProgramsDigestMismatch)?;
            Ok((
                coach_id.to_owned(),
                CoachIdentityProjection {
                    coach_id: coach_id.to_owned(),
                    first_name: coach.first_name.clone(),
                    last_name: coach.last_name.clone(),
                    display_name: format!("{} {}", coach.first_name, coach.last_name),
                },
            ))
        })
        .collect()
}

fn load_projection_from_shards(
    connection: &Connection,
    index: &ProgramsAuthorityIndex,
) -> Result<ProgramsProjection, PersistenceError> {
    let controlled_program = load_entity_by_id::<ProgramInstitution>(
        connection,
        "programs_program_state",
        "program_id",
        "program",
        &index.production_context.controlled_program_id,
    )?
    .ok_or(PersistenceError::ProgramsDigestMismatch)?;
    let coach_id = index
        .production_context
        .controlled_coach_id
        .as_ref()
        .or(controlled_program.head_coach_id.as_ref());
    let controlled_coach = coach_id
        .map(|coach_id| {
            load_entity_by_id::<CoachProfile>(
                connection,
                "programs_coach_state",
                "coach_id",
                "coach",
                coach_id,
            )?
            .ok_or(PersistenceError::ProgramsDigestMismatch)
        })
        .transpose()?;
    let controlled_contract = controlled_program
        .active_contract_id
        .as_ref()
        .map(|contract_id| {
            load_entity_by_id::<CoachContract>(
                connection,
                "programs_contract_state",
                "contract_id",
                "contract",
                contract_id,
            )?
            .ok_or(PersistenceError::ProgramsDigestMismatch)
        })
        .transpose()?;
    let relevant_job_offers = load_entity_map::<JobOffer>(
        connection,
        "programs_job_offer_state",
        "offer_id",
        "offer",
        index.offer_count,
    )?
    .into_values()
    .filter(|offer| {
        offer.program_id == controlled_program.id
            || controlled_coach
                .as_ref()
                .is_some_and(|coach| offer.coach_id == coach.id)
    })
    .collect::<Vec<_>>();
    let eligible_coaches = load_entity_map::<CoachProfile>(
        connection,
        "programs_coach_state",
        "coach_id",
        "coach",
        index.coach_count,
    )?
    .into_values()
    .filter(|coach| coach.current_program_id.is_none())
    .collect::<Vec<_>>();
    let save = load_authoritative_save_snapshot(connection)?;
    let coach_identities = build_coach_identity_projection(
        &save.basketball,
        controlled_coach.as_ref(),
        &relevant_job_offers,
        &eligible_coaches,
    )?;
    Ok(ProgramsProjection {
        projection_version: PROGRAMS_PROJECTION_VERSION,
        index: index.clone(),
        controlled_program,
        controlled_coach,
        controlled_contract,
        relevant_job_offers,
        eligible_coaches,
        coach_identities,
    })
}

fn load_entity_by_id<T: DeserializeOwned>(
    connection: &Connection,
    table: &str,
    id_column: &str,
    kind: &str,
    id: &str,
) -> Result<Option<T>, PersistenceError> {
    validate_programs_identifier(id)?;
    let sql = format!(
        "SELECT bucket, entity_revision, authoritative_digest, payload_hash, payload_json
         FROM {table} WHERE {id_column} = ?1"
    );
    let row = connection
        .query_row(&sql, [id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })
        .optional()?;
    let Some((bucket, revision, digest, stored_payload_hash, payload)) = row else {
        return Ok(None);
    };
    if revision < 0
        || bucket != i64::from(bucket_for_id(id))
        || stored_payload_hash != payload_hash(&payload)
        || digest != entity_digest(kind, id, &stored_payload_hash)
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(Some(serde_json::from_str(&payload)?))
}

fn insert_initial_entities(
    transaction: &Transaction<'_>,
    state: &ProgramsState,
) -> Result<InitialBuckets, PersistenceError> {
    Ok(InitialBuckets {
        programs: insert_entity_map(
            transaction,
            "programs_program_state",
            "program_id",
            "program",
            &state.programs,
        )?,
        coaches: insert_entity_map(
            transaction,
            "programs_coach_state",
            "coach_id",
            "coach",
            &state.coaches,
        )?,
        contracts: insert_entity_map(
            transaction,
            "programs_contract_state",
            "contract_id",
            "contract",
            &state.contracts,
        )?,
        offers: insert_entity_map(
            transaction,
            "programs_job_offer_state",
            "offer_id",
            "offer",
            &state.job_offers,
        )?,
        security: insert_entity_map(
            transaction,
            "programs_security_state",
            "coach_id",
            "security",
            &state.coach_security,
        )?,
    })
}

fn insert_entity_map<T: Serialize>(
    transaction: &Transaction<'_>,
    table: &str,
    id_column: &str,
    kind: &str,
    entities: &BTreeMap<String, T>,
) -> Result<EntityBuckets, PersistenceError> {
    let sql = format!(
        "INSERT INTO {table} (
            {id_column}, bucket, entity_revision, authoritative_digest, payload_hash, payload_json
         ) VALUES (?1, ?2, 0, ?3, ?4, ?5)"
    );
    let mut statement = transaction.prepare(&sql)?;
    let mut buckets = vec![Vec::new(); usize::from(PROGRAMS_BUCKET_COUNT)];
    for (id, entity) in entities {
        validate_programs_identifier(id)?;
        let payload = serde_json::to_string(entity)?;
        let payload_hash = payload_hash(&payload);
        let digest = entity_digest(kind, id, &payload_hash);
        let bucket = bucket_for_id(id);
        statement.execute(params![
            id,
            i64::from(bucket),
            digest,
            payload_hash,
            payload
        ])?;
        buckets[usize::from(bucket)].push((id.clone(), digest));
    }
    Ok(buckets)
}

fn insert_initial_season_evaluations(
    transaction: &Transaction<'_>,
    state: &ProgramsState,
) -> Result<(), PersistenceError> {
    let mut statement = transaction.prepare(
        "INSERT INTO programs_season_evaluation (
            program_id, season, request_id, input_hash, result_hash, payload_hash, payload_json
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    )?;
    for (program_id, program) in &state.programs {
        for (season, record) in &program.season_evaluations {
            let payload = serde_json::to_string(record)?;
            let input_hash = payload_hash(&serde_json::to_string(&(
                &record.outcome,
                record.base_plan_quality,
                record.user_override,
            ))?);
            let result_hash = payload_hash(&serde_json::to_string(&(
                &record.security,
                &record.execution,
            ))?);
            statement.execute(params![
                program_id,
                i64::from(*season),
                format!("initial-evaluation:{program_id}:{season}"),
                input_hash,
                result_hash,
                payload_hash(&payload),
                payload
            ])?;
        }
    }
    Ok(())
}

fn update_program_entity(
    transaction: &Transaction<'_>,
    program_id: &str,
    entity_revision: u64,
    program: &ProgramInstitution,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(program)?;
    let payload_hash = payload_hash(&payload);
    let digest = entity_digest("program", program_id, &payload_hash);
    let updated = transaction.execute(
        "UPDATE programs_program_state
         SET entity_revision = ?1,
             authoritative_digest = ?2,
             payload_hash = ?3,
             payload_json = ?4,
             updated_at = CURRENT_TIMESTAMP
         WHERE program_id = ?5",
        params![
            sqlite_programs_revision(entity_revision)?,
            digest,
            payload_hash,
            payload,
            program_id
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::ProgramsRevisionConflict);
    }
    Ok(())
}

fn update_offer_entity(
    transaction: &Transaction<'_>,
    offer_id: &str,
    entity_revision: u64,
    offer: &JobOffer,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(offer)?;
    let payload_hash = payload_hash(&payload);
    let digest = entity_digest("offer", offer_id, &payload_hash);
    let updated = transaction.execute(
        "UPDATE programs_job_offer_state
         SET entity_revision = ?1,
             authoritative_digest = ?2,
             payload_hash = ?3,
             payload_json = ?4,
             updated_at = CURRENT_TIMESTAMP
         WHERE offer_id = ?5",
        params![
            sqlite_programs_revision(entity_revision)?,
            digest,
            payload_hash,
            payload,
            offer_id
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::ProgramsRevisionConflict);
    }
    Ok(())
}

fn insert_bucket_roots(
    transaction: &Transaction<'_>,
    kind: &str,
    buckets: &EntityBuckets,
) -> Result<(), PersistenceError> {
    let mut statement = transaction.prepare(
        "INSERT INTO programs_merkle_bucket (
            shard_kind, bucket, leaf_count, root_digest
         ) VALUES (?1, ?2, ?3, ?4)",
    )?;
    for (bucket, leaves) in buckets.iter().enumerate() {
        statement.execute(params![
            kind,
            i64::try_from(bucket).map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
            i64::try_from(leaves.len()).map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
            bucket_root(
                kind,
                u16::try_from(bucket).map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
                leaves
            )
        ])?;
    }
    Ok(())
}

fn rebuild_bucket(
    transaction: &Transaction<'_>,
    kind: &str,
    bucket: u16,
) -> Result<(), PersistenceError> {
    let (table, id_column) = table_for_kind(kind)?;
    let sql = format!(
        "SELECT {id_column}, authoritative_digest FROM {table}
         WHERE bucket = ?1 ORDER BY {id_column}"
    );
    let mut statement = transaction.prepare(&sql)?;
    let leaves = statement
        .query_map([i64::from(bucket)], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let updated = transaction.execute(
        "UPDATE programs_merkle_bucket
         SET leaf_count = ?1, root_digest = ?2
         WHERE shard_kind = ?3 AND bucket = ?4",
        params![
            i64::try_from(leaves.len()).map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
            bucket_root(kind, bucket, &leaves),
            kind,
            i64::from(bucket)
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(())
}

fn table_for_kind(kind: &str) -> Result<(&'static str, &'static str), PersistenceError> {
    match kind {
        "program" => Ok(("programs_program_state", "program_id")),
        "coach" => Ok(("programs_coach_state", "coach_id")),
        "contract" => Ok(("programs_contract_state", "contract_id")),
        "offer" => Ok(("programs_job_offer_state", "offer_id")),
        "security" => Ok(("programs_security_state", "coach_id")),
        _ => Err(PersistenceError::ProgramsDigestMismatch),
    }
}

fn insert_programs_index(
    transaction: &Transaction<'_>,
    index: &ProgramsAuthorityIndex,
) -> Result<(), PersistenceError> {
    let payload = index_payload(index);
    let payload_json = serde_json::to_string(&payload)?;
    let refs_json = serde_json::to_string(&index.orchestration_refs)?;
    transaction.execute(
        "INSERT INTO programs_state (
            singleton, programs_schema_version, revision, authoritative_digest,
            payload_hash, payload_json,
            program_root_digest, coach_root_digest, contract_root_digest,
            offer_root_digest, security_root_digest,
            program_count, coach_count, contract_count, offer_count, security_count,
            source_save_id, season_id, source_world_revision, source_world_digest,
            source_basketball_revision, source_basketball_digest,
            controlled_program_id, controlled_coach_id, authority_mode,
            orchestration_refs_hash, orchestration_refs_json, journal_count, audit_digest
         ) VALUES (
            1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
            ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20,
            ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28
         )",
        params![
            i64::from(index.schema_version),
            sqlite_programs_revision(index.revision)?,
            index.authoritative_digest,
            payload_hash(&payload_json),
            payload_json,
            index.program_root_digest,
            index.coach_root_digest,
            index.contract_root_digest,
            index.offer_root_digest,
            index.security_root_digest,
            i64::from(index.program_count),
            i64::from(index.coach_count),
            i64::from(index.contract_count),
            i64::from(index.offer_count),
            i64::from(index.security_count),
            index.production_context.source_save_id,
            index.production_context.season_id,
            sqlite_programs_revision(index.production_context.source_world_revision)?,
            index.production_context.source_world_digest,
            sqlite_programs_revision(index.production_context.source_basketball_revision)?,
            index.production_context.source_basketball_digest,
            index.production_context.controlled_program_id,
            index.production_context.controlled_coach_id,
            mode_token(index.production_context.mode),
            index.orchestration_refs_hash,
            refs_json,
            sqlite_programs_revision(index.journal_count)?,
            index.audit_digest
        ],
    )?;
    Ok(())
}

fn update_programs_index(
    transaction: &Transaction<'_>,
    previous: &ProgramsAuthorityIndex,
    next: &ProgramsAuthorityIndex,
) -> Result<(), PersistenceError> {
    let payload_json = serde_json::to_string(&index_payload(next))?;
    let refs_json = serde_json::to_string(&next.orchestration_refs)?;
    let updated = transaction.execute(
        "UPDATE programs_state
         SET revision = ?1,
             authoritative_digest = ?2,
             payload_hash = ?3,
             payload_json = ?4,
             program_root_digest = ?5,
             coach_root_digest = ?6,
             contract_root_digest = ?7,
             offer_root_digest = ?8,
             security_root_digest = ?9,
             program_count = ?10,
             coach_count = ?11,
             contract_count = ?12,
             offer_count = ?13,
             security_count = ?14,
             source_save_id = ?15,
             season_id = ?16,
             source_world_revision = ?17,
             source_world_digest = ?18,
             source_basketball_revision = ?19,
             source_basketball_digest = ?20,
             controlled_program_id = ?21,
             controlled_coach_id = ?22,
             authority_mode = ?23,
             orchestration_refs_hash = ?24,
             orchestration_refs_json = ?25,
             journal_count = ?26,
             audit_digest = ?27,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1 AND revision = ?28 AND authoritative_digest = ?29",
        params![
            sqlite_programs_revision(next.revision)?,
            next.authoritative_digest,
            payload_hash(&payload_json),
            payload_json,
            next.program_root_digest,
            next.coach_root_digest,
            next.contract_root_digest,
            next.offer_root_digest,
            next.security_root_digest,
            i64::from(next.program_count),
            i64::from(next.coach_count),
            i64::from(next.contract_count),
            i64::from(next.offer_count),
            i64::from(next.security_count),
            next.production_context.source_save_id,
            next.production_context.season_id,
            sqlite_programs_revision(next.production_context.source_world_revision)?,
            next.production_context.source_world_digest,
            sqlite_programs_revision(next.production_context.source_basketball_revision)?,
            next.production_context.source_basketball_digest,
            next.production_context.controlled_program_id,
            next.production_context.controlled_coach_id,
            mode_token(next.production_context.mode),
            next.orchestration_refs_hash,
            refs_json,
            sqlite_programs_revision(next.journal_count)?,
            next.audit_digest,
            sqlite_programs_revision(previous.revision)?,
            previous.authoritative_digest
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::ProgramsRevisionConflict);
    }
    Ok(())
}

fn index_payload(index: &ProgramsAuthorityIndex) -> ProgramsIndexPayload {
    ProgramsIndexPayload {
        simulation_version: index.simulation_version.clone(),
        seed: index.seed,
        season: index.season,
        day: index.day,
        control: index.control.clone(),
        production_context: index.production_context.clone(),
    }
}

fn mode_token(mode: DynastyMode) -> &'static str {
    match mode {
        DynastyMode::Program => "program",
        DynastyMode::CoachCareer => "coach-career",
    }
}

fn load_programs_index_row(
    connection: &Connection,
) -> Result<Option<StoredProgramsIndex>, PersistenceError> {
    connection
        .query_row(
            "SELECT
                programs_schema_version, revision, authoritative_digest,
                payload_hash, payload_json,
                program_root_digest, coach_root_digest, contract_root_digest,
                offer_root_digest, security_root_digest,
                program_count, coach_count, contract_count, offer_count, security_count,
                source_save_id, season_id, source_world_revision, source_world_digest,
                source_basketball_revision, source_basketball_digest,
                controlled_program_id, controlled_coach_id, authority_mode,
                orchestration_refs_hash, orchestration_refs_json, journal_count, audit_digest
             FROM programs_state WHERE singleton = 1",
            [],
            |row| {
                Ok(StoredProgramsIndex {
                    schema_version: row.get(0)?,
                    revision: row.get(1)?,
                    authoritative_digest: row.get(2)?,
                    payload_hash: row.get(3)?,
                    payload_json: row.get(4)?,
                    roots: [
                        row.get(5)?,
                        row.get(6)?,
                        row.get(7)?,
                        row.get(8)?,
                        row.get(9)?,
                    ],
                    counts: [
                        row.get(10)?,
                        row.get(11)?,
                        row.get(12)?,
                        row.get(13)?,
                        row.get(14)?,
                    ],
                    source_save_id: row.get(15)?,
                    season_id: row.get(16)?,
                    source_world_revision: row.get(17)?,
                    source_world_digest: row.get(18)?,
                    source_basketball_revision: row.get(19)?,
                    source_basketball_digest: row.get(20)?,
                    controlled_program_id: row.get(21)?,
                    controlled_coach_id: row.get(22)?,
                    authority_mode: row.get(23)?,
                    orchestration_refs_hash: row.get(24)?,
                    orchestration_refs_json: row.get(25)?,
                    journal_count: row.get(26)?,
                    audit_digest: row.get(27)?,
                })
            },
        )
        .optional()
        .map_err(PersistenceError::from)
}

fn decode_programs_index(
    row: StoredProgramsIndex,
) -> Result<ProgramsAuthorityIndex, PersistenceError> {
    if row.schema_version != i64::from(PROGRAMS_SCHEMA_VERSION)
        || row.revision < 0
        || row.counts.iter().any(|count| *count < 0)
        || row.source_world_revision < 0
        || row.source_basketball_revision < 0
        || row.journal_count <= 0
        || row.payload_hash != payload_hash(&row.payload_json)
        || !valid_digest(&row.authoritative_digest)
        || row.roots.iter().any(|digest| !valid_digest(digest))
        || !valid_digest(&row.orchestration_refs_hash)
        || !valid_digest(&row.audit_digest)
        || row.authority_mode != "program" && row.authority_mode != "coach-career"
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    let payload: ProgramsIndexPayload = serde_json::from_str(&row.payload_json)?;
    let refs: ProgramsOrchestrationRefs = serde_json::from_str(&row.orchestration_refs_json)?;
    if orchestration_refs_hash(&refs)? != row.orchestration_refs_hash
        || payload.production_context.source_save_id != row.source_save_id
        || payload.production_context.season_id != row.season_id
        || payload.production_context.source_world_revision
            != u64::try_from(row.source_world_revision)
                .map_err(|_| PersistenceError::ProgramsDigestMismatch)?
        || payload.production_context.source_world_digest != row.source_world_digest
        || payload.production_context.source_basketball_revision
            != u64::try_from(row.source_basketball_revision)
                .map_err(|_| PersistenceError::ProgramsDigestMismatch)?
        || payload.production_context.source_basketball_digest != row.source_basketball_digest
        || payload.production_context.controlled_program_id != row.controlled_program_id
        || payload.production_context.controlled_coach_id != row.controlled_coach_id
        || mode_token(payload.production_context.mode) != row.authority_mode
        || payload.control
            != (UserControl {
                mode: payload.production_context.mode,
                anchor_program_id: payload.production_context.controlled_program_id.clone(),
                user_coach_id: payload.production_context.controlled_coach_id.clone(),
            })
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(ProgramsAuthorityIndex {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        simulation_version: payload.simulation_version,
        revision: u64::try_from(row.revision)
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
        authoritative_digest: row.authoritative_digest,
        seed: payload.seed,
        season: payload.season,
        day: payload.day,
        control: payload.control,
        production_context: payload.production_context,
        program_root_digest: row.roots[0].clone(),
        coach_root_digest: row.roots[1].clone(),
        contract_root_digest: row.roots[2].clone(),
        offer_root_digest: row.roots[3].clone(),
        security_root_digest: row.roots[4].clone(),
        program_count: u32::try_from(row.counts[0])
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
        coach_count: u32::try_from(row.counts[1])
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
        contract_count: u32::try_from(row.counts[2])
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
        offer_count: u32::try_from(row.counts[3])
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
        security_count: u32::try_from(row.counts[4])
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
        orchestration_refs: refs,
        orchestration_refs_hash: row.orchestration_refs_hash,
        journal_count: u64::try_from(row.journal_count)
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
        audit_digest: row.audit_digest,
    })
}

fn load_and_validate_programs_state(
    connection: &Connection,
    index: &ProgramsAuthorityIndex,
) -> Result<ProgramsState, PersistenceError> {
    let programs = load_entity_map::<ProgramInstitution>(
        connection,
        "programs_program_state",
        "program_id",
        "program",
        index.program_count,
    )?;
    let coaches = load_entity_map::<CoachProfile>(
        connection,
        "programs_coach_state",
        "coach_id",
        "coach",
        index.coach_count,
    )?;
    let contracts = load_entity_map::<CoachContract>(
        connection,
        "programs_contract_state",
        "contract_id",
        "contract",
        index.contract_count,
    )?;
    let job_offers = load_entity_map::<JobOffer>(
        connection,
        "programs_job_offer_state",
        "offer_id",
        "offer",
        index.offer_count,
    )?;
    let coach_security = load_entity_map::<u16>(
        connection,
        "programs_security_state",
        "coach_id",
        "security",
        index.security_count,
    )?;
    let state = ProgramsState {
        schema_version: index.schema_version,
        simulation_version: index.simulation_version.clone(),
        seed: index.seed,
        season: index.season,
        day: index.day,
        control: index.control.clone(),
        programs,
        coaches,
        contracts,
        job_offers,
        coach_security,
        action_receipts: BTreeMap::new(),
        production_context: Some(index.production_context.clone()),
    };
    state
        .validate()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
    if state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?
        != index.authoritative_digest
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    validate_season_evaluation_rows(connection, &state)?;
    Ok(state)
}

fn load_entity_map<T: DeserializeOwned + Serialize>(
    connection: &Connection,
    table: &str,
    id_column: &str,
    kind: &str,
    expected_count: u32,
) -> Result<BTreeMap<String, T>, PersistenceError> {
    let sql = format!(
        "SELECT {id_column}, bucket, entity_revision, authoritative_digest,
                payload_hash, payload_json
         FROM {table} ORDER BY {id_column}"
    );
    let mut statement = connection.prepare(&sql)?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
        ))
    })?;
    let mut entities = BTreeMap::new();
    for row in rows {
        let (id, bucket, revision, digest, stored_payload_hash, payload) = row?;
        if revision < 0
            || bucket != i64::from(bucket_for_id(&id))
            || stored_payload_hash != payload_hash(&payload)
            || digest != entity_digest(kind, &id, &stored_payload_hash)
        {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
        let entity = serde_json::from_str(&payload)?;
        if entities.insert(id, entity).is_some() {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
    }
    if entities.len()
        != usize::try_from(expected_count).map_err(|_| PersistenceError::ProgramsDigestMismatch)?
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(entities)
}

fn validate_season_evaluation_rows(
    connection: &Connection,
    state: &ProgramsState,
) -> Result<(), PersistenceError> {
    let mut expected = BTreeMap::new();
    for (program_id, program) in &state.programs {
        for (season, record) in &program.season_evaluations {
            expected.insert(
                (program_id.clone(), *season),
                serde_json::to_string(record)?,
            );
        }
    }
    let mut statement = connection.prepare(
        "SELECT program_id, season, request_id, input_hash, result_hash,
                payload_hash, payload_json
         FROM programs_season_evaluation ORDER BY program_id, season",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
        ))
    })?;
    let mut actual = BTreeMap::new();
    for row in rows {
        let (program_id, season, request_id, input_hash, result_hash, stored_hash, payload) = row?;
        if season < 0
            || request_id.is_empty()
            || !valid_digest(&input_hash)
            || !valid_digest(&result_hash)
            || stored_hash != payload_hash(&payload)
        {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
        actual.insert(
            (
                program_id,
                u16::try_from(season).map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
            ),
            payload,
        );
    }
    if actual != expected {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(())
}

fn validate_programs_bucket_roots(
    connection: &Connection,
    index: &ProgramsAuthorityIndex,
) -> Result<(), PersistenceError> {
    for (kind, expected_root, expected_count) in [
        ("program", &index.program_root_digest, index.program_count),
        ("coach", &index.coach_root_digest, index.coach_count),
        (
            "contract",
            &index.contract_root_digest,
            index.contract_count,
        ),
        ("offer", &index.offer_root_digest, index.offer_count),
        (
            "security",
            &index.security_root_digest,
            index.security_count,
        ),
    ] {
        let (table, id_column) = table_for_kind(kind)?;
        let sql = format!(
            "SELECT {id_column}, bucket, authoritative_digest FROM {table}
             ORDER BY bucket, {id_column}"
        );
        let mut statement = connection.prepare(&sql)?;
        let rows = statement.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        let mut buckets = vec![Vec::new(); usize::from(PROGRAMS_BUCKET_COUNT)];
        let mut count = 0_u32;
        for row in rows {
            let (id, bucket, digest) = row?;
            if bucket < 0
                || bucket >= i64::from(PROGRAMS_BUCKET_COUNT)
                || bucket != i64::from(bucket_for_id(&id))
                || !valid_digest(&digest)
            {
                return Err(PersistenceError::ProgramsDigestMismatch);
            }
            buckets
                [usize::try_from(bucket).map_err(|_| PersistenceError::ProgramsDigestMismatch)?]
            .push((id, digest));
            count = count
                .checked_add(1)
                .ok_or(PersistenceError::ProgramsDigestMismatch)?;
        }
        if count != expected_count || top_root(kind, &buckets) != *expected_root {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
        let mut root_statement = connection.prepare(
            "SELECT bucket, leaf_count, root_digest
             FROM programs_merkle_bucket
             WHERE shard_kind = ?1 ORDER BY bucket",
        )?;
        let stored_roots = root_statement
            .query_map([kind], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        if stored_roots.len() != usize::from(PROGRAMS_BUCKET_COUNT) {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
        for (bucket, (leaves, stored)) in buckets.iter().zip(stored_roots.iter()).enumerate() {
            if stored.0
                != i64::try_from(bucket).map_err(|_| PersistenceError::ProgramsDigestMismatch)?
            {
                return Err(PersistenceError::ProgramsDigestMismatch);
            }
            if stored.0
                != i64::try_from(bucket).map_err(|_| PersistenceError::ProgramsDigestMismatch)?
                || stored.1
                    != i64::try_from(leaves.len())
                        .map_err(|_| PersistenceError::ProgramsDigestMismatch)?
                || stored.2
                    != bucket_root(
                        kind,
                        u16::try_from(bucket)
                            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
                        leaves,
                    )
            {
                return Err(PersistenceError::ProgramsDigestMismatch);
            }
        }
    }
    Ok(())
}

fn load_top_root(connection: &Connection, kind: &str) -> Result<String, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT bucket, root_digest FROM programs_merkle_bucket
         WHERE shard_kind = ?1 ORDER BY bucket",
    )?;
    let rows = statement.query_map([kind], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut roots = Vec::with_capacity(usize::from(PROGRAMS_BUCKET_COUNT));
    for (expected_bucket, row) in rows.enumerate() {
        let (bucket, digest) = row?;
        if bucket
            != i64::try_from(expected_bucket)
                .map_err(|_| PersistenceError::ProgramsDigestMismatch)?
            || !valid_digest(&digest)
        {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
        roots.push(digest);
    }
    if roots.len() != usize::from(PROGRAMS_BUCKET_COUNT) {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(top_root_from_digests(kind, &roots))
}

struct JournalInsert<'a> {
    revision: u64,
    request_id: &'a str,
    operation: &'a str,
    request_hash: &'a str,
    action_digest: &'a str,
    previous_state_digest: Option<&'a str>,
    state_digest: &'a str,
    result: Option<&'a ProgramsActionResult>,
    projection: &'a ProgramsProjection,
    refs: &'a ProgramsOrchestrationRefs,
    checkpoint: &'a OrchestrationCheckpointRecord,
    previous_audit_digest: Option<&'a str>,
    audit_digest: &'a str,
}

fn insert_programs_journal(
    transaction: &Transaction<'_>,
    insert: JournalInsert<'_>,
) -> Result<(), PersistenceError> {
    let replay = ProgramsReplayResult {
        result: insert.result.cloned(),
        checkpoint: insert.checkpoint.into(),
    };
    let replay_payload = encode_replay(&replay)?;
    let projection_json = encode_replay(insert.projection)?;
    let result_hash = result_hash(insert.result)?;
    let refs_json = serde_json::to_string(insert.refs)?;
    transaction.execute(
        "INSERT INTO programs_journal (
            revision, request_id, operation, request_hash, action_digest,
            previous_state_digest, state_digest, result_hash,
            replay_envelope_version, replay_payload_hash, replay_payload_json,
            projection_version, projection_hash, projection_json,
            orchestration_refs_hash, orchestration_refs_json,
            previous_audit_digest, audit_digest
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11,
            ?12, ?13, ?14, ?15, ?16, ?17, ?18
         )",
        params![
            sqlite_programs_revision(insert.revision)?,
            insert.request_id,
            insert.operation,
            insert.request_hash,
            insert.action_digest,
            insert.previous_state_digest,
            insert.state_digest,
            result_hash,
            i64::from(PROGRAMS_REPLAY_ENVELOPE_VERSION),
            payload_hash(&replay_payload),
            replay_payload,
            i64::from(PROGRAMS_PROJECTION_VERSION),
            payload_hash(&projection_json),
            projection_json,
            orchestration_refs_hash(insert.refs)?,
            refs_json,
            insert.previous_audit_digest,
            insert.audit_digest
        ],
    )?;
    Ok(())
}

pub(super) fn load_programs_replay(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    action_digest: &str,
) -> Result<Option<ProgramsPersistenceResult>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT operation, request_hash, action_digest,
                    replay_payload_hash, replay_payload_json,
                    projection_version, projection_hash, projection_json
             FROM programs_journal WHERE request_id = ?1",
            [request_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, i64>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                ))
            },
        )
        .optional()?;
    let Some((
        stored_operation,
        stored_request_hash,
        stored_action_digest,
        stored_hash,
        payload,
        projection_version,
        projection_hash,
        projection_payload,
    )) = row
    else {
        return Ok(None);
    };
    if stored_operation != operation
        || stored_request_hash != request_hash
        || stored_action_digest != action_digest
    {
        return Err(PersistenceError::ProgramsRequestConflict);
    }
    if stored_hash != payload_hash(&payload) {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    if projection_version != i64::from(PROGRAMS_PROJECTION_VERSION)
        || projection_hash != payload_hash(&projection_payload)
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    let replay: ProgramsReplayResult = decode_replay(&payload)?;
    let checkpoint = hydrate_programs_replay_checkpoint(connection, &replay.checkpoint)?;
    let projection: ProgramsProjection = decode_replay(&projection_payload)?;
    if projection.projection_version != PROGRAMS_PROJECTION_VERSION {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(Some(ProgramsPersistenceResult {
        projection,
        result: replay.result,
        checkpoint,
        idempotent_replay: true,
    }))
}

fn hydrate_programs_replay_checkpoint(
    connection: &Connection,
    replay: &ProgramsReplayCheckpoint,
) -> Result<OrchestrationCheckpointRecord, PersistenceError> {
    let checkpoint = load_orchestration_journal_record(connection, replay.sequence)?;
    if checkpoint.boundary_schema_version != replay.boundary_schema_version
        || checkpoint.engine_version != replay.engine_version
        || checkpoint.request_id != replay.request_id
        || checkpoint.world_revision != replay.world_revision
        || checkpoint.season_revision != replay.season_revision
        || checkpoint.world_digest != replay.world_digest
        || checkpoint.season_digest != replay.season_digest
        || checkpoint.previous_checkpoint_digest != replay.previous_checkpoint_digest
        || checkpoint.checkpoint_digest != replay.checkpoint_digest
        || (!replay.payload_json.is_empty() && checkpoint.payload_json != replay.payload_json)
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    Ok(checkpoint)
}

fn encode_replay(value: &impl Serialize) -> Result<String, PersistenceError> {
    let uncompressed = serde_json::to_vec(value)?;
    if uncompressed.len() > MAX_PROGRAMS_REPLAY_UNCOMPRESSED_BYTES {
        return Err(PersistenceError::InvalidProgramsState(
            "Programs replay result exceeds the uncompressed payload limit".to_owned(),
        ));
    }
    let compressed =
        zstd::stream::encode_all(uncompressed.as_slice(), PROGRAMS_REPLAY_COMPRESSION_LEVEL)
            .map_err(|error| {
                PersistenceError::InvalidProgramsState(format!(
                    "Programs replay compression failed: {error}"
                ))
            })?;
    if compressed.len() > MAX_PROGRAMS_REPLAY_STORED_BYTES {
        return Err(PersistenceError::InvalidProgramsState(
            "Programs replay result exceeds the stored payload limit".to_owned(),
        ));
    }
    let envelope = ProgramsReplayEnvelope {
        envelope_version: PROGRAMS_REPLAY_ENVELOPE_VERSION,
        codec: PROGRAMS_REPLAY_CODEC.to_owned(),
        codec_version: PROGRAMS_REPLAY_CODEC_VERSION.to_owned(),
        uncompressed_length: u32::try_from(uncompressed.len()).map_err(|_| {
            PersistenceError::InvalidProgramsState("Programs replay length overflow".to_owned())
        })?,
        uncompressed_hash: bytes_hash(&uncompressed),
        stored_length: u32::try_from(compressed.len()).map_err(|_| {
            PersistenceError::InvalidProgramsState("Programs replay length overflow".to_owned())
        })?,
        stored_hash: bytes_hash(&compressed),
        data: BASE64_STANDARD.encode(compressed),
    };
    Ok(serde_json::to_string(&envelope)?)
}

fn decode_replay<T: DeserializeOwned>(payload: &str) -> Result<T, PersistenceError> {
    let envelope: ProgramsReplayEnvelope = serde_json::from_str(payload)?;
    if envelope.envelope_version != PROGRAMS_REPLAY_ENVELOPE_VERSION
        || envelope.codec != PROGRAMS_REPLAY_CODEC
        || envelope.codec_version != PROGRAMS_REPLAY_CODEC_VERSION
        || usize::try_from(envelope.uncompressed_length)
            .ok()
            .is_none_or(|length| length > MAX_PROGRAMS_REPLAY_UNCOMPRESSED_BYTES)
        || usize::try_from(envelope.stored_length)
            .ok()
            .is_none_or(|length| length > MAX_PROGRAMS_REPLAY_STORED_BYTES)
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    let compressed = BASE64_STANDARD
        .decode(envelope.data.as_bytes())
        .map_err(|_| PersistenceError::ProgramsDigestMismatch)?;
    if compressed.len()
        != usize::try_from(envelope.stored_length)
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?
        || bytes_hash(&compressed) != envelope.stored_hash
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    let uncompressed = zstd::stream::decode_all(compressed.as_slice())
        .map_err(|_| PersistenceError::ProgramsDigestMismatch)?;
    if uncompressed.len()
        != usize::try_from(envelope.uncompressed_length)
            .map_err(|_| PersistenceError::ProgramsDigestMismatch)?
        || bytes_hash(&uncompressed) != envelope.uncompressed_hash
    {
        return Err(PersistenceError::ProgramsDigestMismatch);
    }
    serde_json::from_slice(&uncompressed).map_err(PersistenceError::from)
}

pub(super) fn validate_programs_journal(
    connection: &Connection,
    current: Option<&ProgramsAuthorityIndex>,
) -> Result<Vec<(u64, String, String, String)>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT revision, request_id, operation, request_hash, action_digest,
                previous_state_digest, state_digest, result_hash,
                replay_envelope_version, replay_payload_hash, replay_payload_json,
                projection_version, projection_hash, projection_json,
                orchestration_refs_hash, orchestration_refs_json,
                previous_audit_digest, audit_digest
         FROM programs_journal ORDER BY revision",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, Option<String>>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, String>(7)?,
            row.get::<_, i64>(8)?,
            row.get::<_, String>(9)?,
            row.get::<_, String>(10)?,
            row.get::<_, i64>(11)?,
            row.get::<_, String>(12)?,
            row.get::<_, String>(13)?,
            row.get::<_, String>(14)?,
            row.get::<_, String>(15)?,
            row.get::<_, Option<String>>(16)?,
            row.get::<_, String>(17)?,
        ))
    })?;
    let mut chain = Vec::new();
    let mut previous_state: Option<String> = None;
    let mut previous_audit: Option<String> = None;
    for row in rows {
        let (
            revision,
            request_id,
            operation,
            request_hash,
            action_digest,
            stored_previous_state,
            state_digest,
            stored_result_hash,
            envelope_version,
            replay_hash,
            replay_payload,
            projection_version,
            projection_hash,
            projection_json,
            refs_hash,
            refs_json,
            stored_previous_audit,
            audit_digest,
        ) = row?;
        if revision < 0
            || usize::try_from(revision)
                .ok()
                .is_none_or(|revision| revision != chain.len())
            || validate_programs_request(&request_id, &operation, &request_hash).is_err()
            || !valid_digest(&action_digest)
            || stored_previous_state != previous_state
            || !valid_digest(&state_digest)
            || !valid_digest(&stored_result_hash)
            || envelope_version != i64::from(PROGRAMS_REPLAY_ENVELOPE_VERSION)
            || replay_hash != payload_hash(&replay_payload)
            || projection_version != i64::from(PROGRAMS_PROJECTION_VERSION)
            || projection_hash != payload_hash(&projection_json)
            || stored_previous_audit != previous_audit
            || !valid_digest(&audit_digest)
        {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
        let replay: ProgramsReplayResult = decode_replay(&replay_payload)?;
        hydrate_programs_replay_checkpoint(connection, &replay.checkpoint)?;
        let projection: ProgramsProjection = decode_replay(&projection_json)?;
        if result_hash(replay.result.as_ref())? != stored_result_hash
            || projection.projection_version != PROGRAMS_PROJECTION_VERSION
            || projection.index.revision
                != u64::try_from(revision).map_err(|_| PersistenceError::ProgramsDigestMismatch)?
            || projection.index.authoritative_digest != state_digest
        {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
        let refs: ProgramsOrchestrationRefs = serde_json::from_str(&refs_json)?;
        if orchestration_refs_hash(&refs)? != refs_hash
            || projection.index.orchestration_refs != refs
            || projection.index.orchestration_refs_hash != refs_hash
            || audit_digest
                != journal_audit_digest(JournalAuditDigestInput {
                    revision: u64::try_from(revision)
                        .map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
                    request_id: &request_id,
                    operation: &operation,
                    request_hash: &request_hash,
                    action_digest: &action_digest,
                    previous_state_digest: stored_previous_state.as_deref(),
                    state_digest: &state_digest,
                    result_hash: &stored_result_hash,
                    refs_hash: &refs_hash,
                    previous_audit_digest: stored_previous_audit.as_deref(),
                })
        {
            return Err(PersistenceError::ProgramsDigestMismatch);
        }
        previous_state = Some(state_digest.clone());
        previous_audit = Some(audit_digest.clone());
        chain.push((
            u64::try_from(revision).map_err(|_| PersistenceError::ProgramsDigestMismatch)?,
            request_id,
            state_digest,
            audit_digest,
        ));
    }
    match current {
        Some(index)
            if chain.len()
                == usize::try_from(index.journal_count)
                    .map_err(|_| PersistenceError::ProgramsDigestMismatch)?
                && chain.last().is_some_and(|(_, _, state, audit)| {
                    state == &index.authoritative_digest && audit == &index.audit_digest
                }) => {}
        None if chain.is_empty() => {}
        _ => return Err(PersistenceError::ProgramsDigestMismatch),
    }
    Ok(chain)
}

pub(super) fn load_programs_index_for_backup(
    connection: &Connection,
) -> Result<Option<ProgramsAuthorityIndex>, PersistenceError> {
    load_programs_index_row(connection)?
        .map(decode_programs_index)
        .transpose()
}

pub(super) fn validate_all_programs_shards(
    connection: &Connection,
    index: &ProgramsAuthorityIndex,
) -> Result<String, PersistenceError> {
    validate_programs_bucket_roots(connection, index)?;
    let state = load_and_validate_programs_state(connection, index)?;
    let bytes = serde_json::to_vec(&state)?;
    Ok(bytes_hash(&bytes))
}

fn validate_programs_request(
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<(), PersistenceError> {
    let token_valid = |value: &str, maximum: usize| {
        !value.is_empty()
            && value.len() <= maximum
            && value.bytes().all(|byte| {
                byte.is_ascii_lowercase()
                    || byte.is_ascii_digit()
                    || matches!(byte, b'.' | b'_' | b':' | b'-')
            })
    };
    if !token_valid(request_id, 128) || !token_valid(operation, 64) || !valid_digest(request_hash) {
        return Err(PersistenceError::InvalidProgramsState(
            "Programs request metadata is malformed".to_owned(),
        ));
    }
    Ok(())
}

fn orchestration_refs_hash(refs: &ProgramsOrchestrationRefs) -> Result<String, PersistenceError> {
    Ok(domain_hash(
        b"cbb-game/programs-orchestration-refs/v1\0",
        &serde_json::to_vec(refs)?,
    ))
}

struct JournalAuditDigestInput<'a> {
    revision: u64,
    request_id: &'a str,
    operation: &'a str,
    request_hash: &'a str,
    action_digest: &'a str,
    previous_state_digest: Option<&'a str>,
    state_digest: &'a str,
    result_hash: &'a str,
    refs_hash: &'a str,
    previous_audit_digest: Option<&'a str>,
}

fn journal_audit_digest(input: JournalAuditDigestInput<'_>) -> String {
    let bytes = serde_json::to_vec(&(
        input.revision,
        input.request_id,
        input.operation,
        input.request_hash,
        input.action_digest,
        input.previous_state_digest,
        input.state_digest,
        input.result_hash,
        input.refs_hash,
        input.previous_audit_digest,
    ))
    .expect("typed Programs audit payload serializes");
    domain_hash(b"cbb-game/programs-journal-audit/v1\0", &bytes)
}

fn result_hash(result: Option<&ProgramsActionResult>) -> Result<String, PersistenceError> {
    Ok(payload_hash(&serde_json::to_string(&result)?))
}

fn bucket_for_id(id: &str) -> u16 {
    u16::from(blake3::hash(id.as_bytes()).as_bytes()[0])
}

fn entity_digest(kind: &str, id: &str, payload_hash: &str) -> String {
    let bytes = serde_json::to_vec(&(kind, id, payload_hash))
        .expect("typed Programs entity digest serializes");
    domain_hash(b"cbb-game/programs-entity/v1\0", &bytes)
}

fn bucket_root(kind: &str, bucket: u16, leaves: &[(String, String)]) -> String {
    let bytes =
        serde_json::to_vec(&(kind, bucket, leaves)).expect("typed Programs bucket serializes");
    domain_hash(b"cbb-game/programs-bucket/v1\0", &bytes)
}

fn top_root(kind: &str, buckets: &EntityBuckets) -> String {
    let roots = buckets
        .iter()
        .enumerate()
        .map(|(bucket, leaves)| {
            bucket_root(
                kind,
                u16::try_from(bucket).expect("Programs bucket index is bounded"),
                leaves,
            )
        })
        .collect::<Vec<_>>();
    top_root_from_digests(kind, &roots)
}

fn top_root_from_digests(kind: &str, roots: &[String]) -> String {
    let bytes = serde_json::to_vec(&(kind, roots)).expect("typed Programs root serializes");
    domain_hash(b"cbb-game/programs-root/v1\0", &bytes)
}

fn payload_hash(payload: &str) -> String {
    bytes_hash(payload.as_bytes())
}

fn bytes_hash(bytes: &[u8]) -> String {
    blake3::hash(bytes).to_hex().to_string()
}

fn domain_hash(domain: &[u8], bytes: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(bytes);
    hasher.finalize().to_hex().to_string()
}

fn empty_digest() -> String {
    domain_hash(b"cbb-game/programs-empty/v1\0", &[])
}

fn sqlite_programs_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| {
        PersistenceError::InvalidProgramsState(
            "Programs revision exceeds the SQLite integer range".to_owned(),
        )
    })
}

fn validate_programs_identifier(id: &str) -> Result<(), PersistenceError> {
    if id.is_empty() || id.len() > 160 || id.bytes().any(|byte| byte.is_ascii_control()) {
        return Err(PersistenceError::InvalidProgramsState(
            "Programs entity identifier is malformed".to_owned(),
        ));
    }
    Ok(())
}

#[cfg(test)]
pub(super) mod tests {
    use std::collections::BTreeMap;
    use std::time::Instant;

    use rusqlite::Connection;
    use sim_programs::{
        AttachedExpectation, AuthorityActor, BoosterPurpose, BoosterRequest, ExpectationMetric,
        FacilityCategory, FacilityProject, JobOpportunityInput, ProjectStage, SeasonOutcome,
        canonical_resource_quote, initialize_production_programs,
    };

    use super::*;

    struct ProgramsTestSave {
        _directory: tempfile::TempDir,
        path: PathBuf,
        store: SaveStore,
        world: WorldSnapshot,
        basketball: BasketballSnapshot,
        root_checkpoint: OrchestrationCheckpointRecord,
    }

    fn test_save(seed: u64) -> ProgramsTestSave {
        let directory = tempfile::tempdir().expect("temporary save");
        let path = directory.path().join("programs-v12.sqlite");
        let mut store = SaveStore::open(&path).expect("open schema-v12 save");
        let world = store
            .create_generated_world(seed, 2026)
            .expect("generated world");
        let basketball = store
            .load_basketball_snapshot()
            .expect("load basketball")
            .expect("basketball");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let root_checkpoint = root_checkpoint(&world, &season);
        store
            .initialize_orchestration_checkpoint(root_checkpoint.clone())
            .expect("initialize orchestration");
        store
            .persist_dynasty_control(&DynastyControlRecord {
                mode: "program".to_owned(),
                program_id: world.universe.programs[0].id.to_string(),
            })
            .expect("persist dynasty control");
        ProgramsTestSave {
            _directory: directory,
            path,
            store,
            world,
            basketball,
            root_checkpoint,
        }
    }

    pub(in crate::persistence) fn root_checkpoint(
        world: &WorldSnapshot,
        season: &SeasonSnapshot,
    ) -> OrchestrationCheckpointRecord {
        let world_digest = authoritative_world_digest(world).expect("world digest");
        let season_digest = season_snapshot_digest(season, world).expect("season digest");
        let boundaries = [
            "world",
            "basketball",
            "recruiting",
            "economy",
            "careers",
            "development",
            "postseason",
            "ai",
            "editor",
        ]
        .into_iter()
        .enumerate()
        .map(|(revision, domain)| {
            serde_json::json!({
                "domain": domain,
                "stateReference": {
                    "domain": domain,
                    "schemaVersion": 1,
                    "stateVersion": "programs-test",
                    "revision": revision,
                    "authoritativeDigest": domain_hash(
                        b"cbb-game/programs-test-domain/v1\0",
                        domain.as_bytes()
                    ),
                },
                "blocker": null
            })
        })
        .collect::<Vec<_>>();
        let checkpoint_digest =
            domain_hash(b"cbb-game/programs-test-root/v1\0", world_digest.as_bytes());
        let payload_json = serde_json::json!({
            "schemaVersion": 1,
            "engineVersion": "programs-test",
            "sequence": 0,
            "previousCheckpointDigest": null,
            "idRegistry": {"bindings": []},
            "clock": {
                "schemaVersion": 1,
                "seasonId": season.season_id,
                "seasonYear": season.season_year,
                "day": season.current_day,
                "worldPhase": "offseason",
                "workflowPhase": "offseasonReview",
                "observations": [],
                "authoritativeDigest": domain_hash(
                    b"cbb-game/programs-test-clock/v1\0",
                    season.season_id.as_str().as_bytes()
                ),
            },
            "domainBoundaries": boundaries,
            "sourceWorldRevision": world.revision,
            "sourceSeasonRevision": season.revision,
            "sourceWorldDigest": world_digest,
            "sourceSeasonDigest": season_digest,
            "authoritativeDigest": checkpoint_digest,
        })
        .to_string();
        OrchestrationCheckpointRecord {
            boundary_schema_version: 1,
            engine_version: "programs-test".to_owned(),
            sequence: 0,
            request_id: "programs-root".to_owned(),
            world_revision: world.revision,
            season_revision: season.revision,
            world_digest,
            season_digest,
            previous_checkpoint_digest: None,
            checkpoint_digest,
            payload_json,
        }
    }

    fn initialize(
        fixture: &mut ProgramsTestSave,
        cancelled: bool,
    ) -> Result<ProgramsPersistenceResult, PersistenceError> {
        let authority = initialize_production_programs(
            &fixture.world,
            &fixture.basketball,
            &fixture.world.universe.programs[0].id,
            DynastyMode::Program,
        )
        .expect("production Programs authority");
        fixture.store.initialize_programs_with_orchestration(
            "programs-init",
            &"a".repeat(64),
            &fixture.root_checkpoint.checkpoint_digest,
            authority,
            cancelled,
        )
    }

    fn booster_action(
        fixture: &ProgramsTestSave,
        action_id: &str,
        request_id: &str,
    ) -> ProgramsAction {
        let projection = fixture
            .store
            .load_programs_projection()
            .expect("load Programs projection")
            .expect("Programs projection");
        let program = projection.controlled_program;
        let coach = projection.controlled_coach.expect("controlled coach");
        ProgramsAction::SubmitBoosterRequest {
            action_id: action_id.to_owned(),
            actor: AuthorityActor::Institution,
            request: BoosterRequest {
                schema_version: PROGRAMS_SCHEMA_VERSION,
                id: request_id.to_owned(),
                program_id: program.id,
                requesting_coach_id: Some(coach.id),
                requested_amount: 1_000_000,
                purpose: BoosterPurpose::PostseasonPush,
                coach_credibility: coach.donor_reputation,
                fundraising_ability: u16::from(coach.abilities.fundraising),
                estimated_probability_low_basis_points: 0,
                estimated_probability_high_basis_points: 10_000,
                expectation: AttachedExpectation {
                    metric: ExpectationMetric::Wins,
                    target: 20,
                    promise_weight: 500,
                    explanation: "Support the current program plan.".to_owned(),
                },
                submitted_day: projection.index.day,
                resolution_day: projection.index.day,
            },
        }
    }

    fn mutate(
        fixture: &mut ProgramsTestSave,
        action: ProgramsAction,
        cancelled: bool,
    ) -> Result<ProgramsPersistenceResult, PersistenceError> {
        let index = fixture
            .store
            .load_programs_index()
            .expect("load Programs index")
            .expect("Programs index");
        let checkpoint = fixture
            .store
            .load_orchestration_checkpoint()
            .expect("load checkpoint")
            .expect("checkpoint");
        let request_id = action.action_id().to_owned();
        fixture.store.apply_programs_action_with_orchestration(
            &request_id,
            &request_hash(&action),
            index.revision,
            &index.authoritative_digest,
            &index.orchestration_refs_hash,
            &checkpoint.checkpoint_digest,
            action,
            cancelled,
        )
    }

    fn request_hash(action: &ProgramsAction) -> String {
        payload_hash(&serde_json::to_string(action).expect("action JSON"))
    }

    fn boundaries(
        checkpoint: &OrchestrationCheckpointRecord,
    ) -> BTreeMap<String, serde_json::Value> {
        let payload: serde_json::Value =
            serde_json::from_str(&checkpoint.payload_json).expect("checkpoint JSON");
        payload["domainBoundaries"]
            .as_array()
            .expect("domain boundaries")
            .iter()
            .map(|boundary| {
                (
                    boundary["domain"]
                        .as_str()
                        .expect("boundary domain")
                        .to_owned(),
                    boundary.clone(),
                )
            })
            .collect()
    }

    fn logical_non_program_snapshot(connection: &Connection) -> BTreeMap<String, Vec<Vec<String>>> {
        let mut tables = connection
            .prepare(
                "SELECT name FROM sqlite_schema
                 WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
                 ORDER BY name",
            )
            .expect("table inventory")
            .query_map([], |row| row.get::<_, String>(0))
            .expect("query table inventory")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect table inventory");
        tables.retain(|table| {
            !table.starts_with("programs_")
                && table != "orchestration_state"
                && table != "orchestration_journal"
        });
        tables
            .into_iter()
            .map(|table| {
                let columns = connection
                    .prepare(&format!("PRAGMA table_info(\"{table}\")"))
                    .expect("table columns")
                    .query_map([], |row| row.get::<_, String>(1))
                    .expect("query table columns")
                    .collect::<Result<Vec<_>, _>>()
                    .expect("collect table columns");
                let expressions = columns
                    .iter()
                    .map(|column| format!("quote(\"{}\")", column.replace('"', "\"\"")))
                    .collect::<Vec<_>>()
                    .join(", ");
                let mut rows = connection
                    .prepare(&format!("SELECT {expressions} FROM \"{table}\""))
                    .expect("snapshot query")
                    .query_map([], |row| {
                        (0..columns.len())
                            .map(|column| row.get::<_, String>(column))
                            .collect::<Result<Vec<_>, _>>()
                    })
                    .expect("query snapshot")
                    .collect::<Result<Vec<_>, _>>()
                    .expect("collect snapshot");
                rows.sort();
                (table, rows)
            })
            .collect()
    }

    fn sqlite_file_bytes(fixture: &ProgramsTestSave) -> u64 {
        fixture
            .store
            .connection
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .expect("checkpoint WAL");
        std::fs::metadata(&fixture.path)
            .expect("database metadata")
            .len()
    }

    #[test]
    fn schema_v12_read_paths_never_initialize_and_v11_migration_is_empty() {
        let fixture = test_save(1201);
        assert!(
            fixture
                .store
                .load_programs_index()
                .expect("index read")
                .is_none()
        );
        assert!(
            fixture
                .store
                .load_programs_projection()
                .expect("projection read")
                .is_none()
        );
        assert_eq!(
            fixture
                .store
                .connection
                .query_row("SELECT count(*) FROM programs_state", [], |row| row
                    .get::<_, i64>(0))
                .expect("Programs count"),
            0
        );
        drop(fixture.store);
        let connection = Connection::open(&fixture.path).expect("open migration fixture");
        connection
            .execute_batch(
                "DROP TABLE game_plan_override_journal;
                 DROP TABLE game_plan_overrides;
                 DROP TABLE league_memory_events;
                 DROP TABLE league_memory_journal;
                 DROP TABLE league_memory_state;
                 DROP TABLE careers_completed_season_archive;
                 DROP TABLE postseason_progress_journal;
                 DROP TABLE postseason_progress;
                 DROP TABLE programs_journal;
                 DROP TABLE programs_season_evaluation;
                 DROP TABLE programs_merkle_bucket;
                 DROP TABLE programs_security_state;
                 DROP TABLE programs_job_offer_state;
                 DROP TABLE programs_contract_state;
                 DROP TABLE programs_coach_state;
                 DROP TABLE programs_program_state;
                 DROP TABLE programs_state;
                 DROP TABLE archived_detailed_game_results;
                 DROP TABLE archived_game_results;
                 DROP TABLE archived_season_game_context;
                 DROP TABLE dynasty_control;
                 DROP TABLE postseason_history;
                 DROP TABLE game_plan_journal;
                 DROP TABLE game_plans;
                 DROP TABLE live_game_session_checkpoint;
                 DELETE FROM schema_migrations WHERE version IN (12, 13, 14, 15, 16, 17, 18, 19, 20, 21);
                 UPDATE save_metadata SET schema_version = 11 WHERE singleton = 1;
                 PRAGMA user_version = 11;",
            )
            .expect("downgrade to v11");
        drop(connection);
        let migrated = SaveStore::open(&fixture.path).expect("migrate v11");
        assert!(
            migrated
                .load_programs_index()
                .expect("migrated read")
                .is_none()
        );
        assert_eq!(
            SaveStore::inspect_schema_version(&fixture.path).expect("schema version"),
            SAVE_SCHEMA_VERSION
        );
    }

    #[test]
    fn rotation_save_rebinds_programs_atomically_and_reopens() {
        let mut fixture = test_save(1298);
        initialize(&mut fixture, false).expect("initialize programs");
        let revision = fixture.basketball.revision;
        let plan = fixture.basketball.rotations[0].clone();
        let updated = fixture
            .store
            .update_program_rotation(revision, plan.clone())
            .expect("commit minutes");
        assert_eq!(updated.basketball.revision, revision + 1);
        assert!(matches!(
            fixture
                .store
                .update_program_rotation(revision, plan.clone()),
            Err(PersistenceError::BasketballRevisionConflict)
        ));
        drop(fixture.store);
        let mut store = SaveStore::open(&fixture.path).expect("reopen");
        let index = store
            .load_programs_projection()
            .expect("validate projection")
            .unwrap()
            .index;
        assert_eq!(
            index.production_context.source_basketball_revision,
            revision + 1
        );
        assert_eq!(index.orchestration_refs.basketball.revision, revision + 1);
        assert_eq!(index.revision, 1);
        assert_eq!(
            store
                .load_orchestration_checkpoint()
                .unwrap()
                .unwrap()
                .sequence,
            2
        );
        validate_programs_journal(&store.connection, Some(&index)).expect("audit");
        store.connection.execute_batch("CREATE TRIGGER fail_rotation BEFORE INSERT ON programs_journal BEGIN SELECT RAISE(ABORT, 'test rollback'); END;").unwrap();
        assert!(store.update_program_rotation(revision + 1, plan).is_err());
        assert_eq!(
            store.load_basketball_snapshot().unwrap().unwrap().revision,
            revision + 1
        );
        assert_eq!(store.load_programs_index().unwrap().unwrap().revision, 1);
    }

    #[test]
    fn initialization_persists_exact_364_authority_and_advances_only_programs_boundary() {
        let mut fixture = test_save(1202);
        let before_boundaries = boundaries(&fixture.root_checkpoint);
        let initialized = initialize(&mut fixture, false).expect("initialize Programs");
        assert_eq!(initialized.projection.index.program_count, 364);
        assert_eq!(initialized.projection.index.coach_count, 364);
        assert_eq!(initialized.projection.index.contract_count, 364);
        assert_eq!(initialized.projection.index.security_count, 364);
        assert_eq!(initialized.checkpoint.sequence, 1);
        let after_boundaries = boundaries(&initialized.checkpoint);
        for (domain, boundary) in &before_boundaries {
            assert_eq!(after_boundaries.get(domain), Some(boundary));
        }
        let programs = &after_boundaries["programs"]["stateReference"];
        assert_eq!(programs["revision"].as_u64(), Some(0));
        assert_eq!(
            programs["authoritativeDigest"].as_str(),
            Some(initialized.projection.index.authoritative_digest.as_str())
        );
        for (table, expected) in [
            ("programs_program_state", 364_i64),
            ("programs_coach_state", 364),
            ("programs_contract_state", 364),
            ("programs_security_state", 364),
        ] {
            assert_eq!(
                fixture
                    .store
                    .connection
                    .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("entity cardinality"),
                expected
            );
        }
        assert_eq!(
            initialized
                .projection
                .index
                .production_context
                .source_world_digest,
            source_witness_digest(b"cbb-game/programs-source-world/v1\0", &fixture.world)
                .expect("World witness")
        );
        assert_eq!(
            initialized
                .projection
                .index
                .production_context
                .source_basketball_digest,
            source_witness_digest(
                b"cbb-game/programs-source-basketball/v1\0",
                &fixture.basketball
            )
            .expect("Basketball witness")
        );
    }

    #[test]
    fn local_submission_changes_only_programs_and_one_checkpoint_then_replays_exactly() {
        let mut fixture = test_save(1203);
        let initialized = initialize(&mut fixture, false).expect("initialize Programs");
        let before_non_program = logical_non_program_snapshot(&fixture.store.connection);
        let before_boundaries = boundaries(&initialized.checkpoint);
        let action = booster_action(&fixture, "programs-local-1", "booster-local-1");
        let action_id = action.action_id().to_owned();
        let action_hash = request_hash(&action);
        let committed = mutate(&mut fixture, action.clone(), false).expect("local mutation");
        assert_eq!(
            committed.checkpoint.sequence,
            initialized.checkpoint.sequence + 1
        );
        assert_eq!(
            logical_non_program_snapshot(&fixture.store.connection),
            before_non_program
        );
        let after_boundaries = boundaries(&committed.checkpoint);
        for (domain, boundary) in &before_boundaries {
            if domain != "programs" {
                assert_eq!(after_boundaries.get(domain), Some(boundary));
            }
        }
        assert_eq!(
            after_boundaries["programs"]["stateReference"]["revision"].as_u64(),
            Some(1)
        );
        let checkpoint_count = fixture
            .store
            .connection
            .query_row("SELECT count(*) FROM orchestration_journal", [], |row| {
                row.get::<_, i64>(0)
            })
            .expect("checkpoint count");
        let replay = fixture
            .store
            .apply_programs_action_with_orchestration(
                &action_id,
                &action_hash,
                initialized.projection.index.revision,
                &initialized.projection.index.authoritative_digest,
                &initialized.projection.index.orchestration_refs_hash,
                &initialized.checkpoint.checkpoint_digest,
                action,
                false,
            )
            .expect("exact replay");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.projection, committed.projection);
        assert_eq!(replay.result, committed.result);
        assert_eq!(replay.checkpoint, committed.checkpoint);
        assert_eq!(
            fixture
                .store
                .connection
                .query_row("SELECT count(*) FROM orchestration_journal", [], |row| {
                    row.get::<_, i64>(0)
                })
                .expect("checkpoint count after replay"),
            checkpoint_count
        );
        let changed = ProgramsAction::SubmitBoosterRequest {
            action_id: "programs-local-1".to_owned(),
            actor: AuthorityActor::Institution,
            request: match booster_action(&fixture, "programs-local-1", "booster-local-changed") {
                ProgramsAction::SubmitBoosterRequest { request, .. } => request,
                _ => unreachable!(),
            },
        };
        let changed_id = changed.action_id().to_owned();
        assert!(matches!(
            fixture.store.apply_programs_action_with_orchestration(
                &changed_id,
                &request_hash(&changed),
                committed.projection.index.revision,
                &committed.projection.index.authoritative_digest,
                &committed.projection.index.orchestration_refs_hash,
                &committed.checkpoint.checkpoint_digest,
                changed,
                false,
            ),
            Err(PersistenceError::ProgramsRequestConflict)
        ));
    }

    #[test]
    fn programs_replay_compacts_checkpoint_and_hydrates_authoritative_boundary() {
        let mut fixture = test_save(8_675_310);
        let authority = initialize_production_programs(
            &fixture.world,
            &fixture.basketball,
            &fixture.world.universe.programs[0].id,
            DynastyMode::Program,
        )
        .expect("production Programs authority");
        let initialized = fixture
            .store
            .initialize_programs_with_orchestration(
                "programs-init",
                &"a".repeat(64),
                &fixture.root_checkpoint.checkpoint_digest,
                authority.clone(),
                false,
            )
            .expect("initialize Programs with downstream refs");
        let replay_payload: String = fixture
            .store
            .connection
            .query_row(
                "SELECT replay_payload_json FROM programs_journal WHERE revision = 0",
                [],
                |row| row.get(0),
            )
            .expect("Programs replay envelope");
        let replay: ProgramsReplayResult =
            decode_replay(&replay_payload).expect("decode Programs replay");
        assert!(replay.checkpoint.payload_json.is_empty());

        let replayed = fixture
            .store
            .initialize_programs_with_orchestration(
                "programs-init",
                &"a".repeat(64),
                &fixture.root_checkpoint.checkpoint_digest,
                authority,
                false,
            )
            .expect("hydrate idempotent Programs replay");
        assert!(replayed.idempotent_replay);
        assert_eq!(replayed.projection, initialized.projection);
        assert_eq!(replayed.result, initialized.result);
        assert_eq!(replayed.checkpoint, initialized.checkpoint);
    }

    #[test]
    fn programs_replay_hydration_fails_closed_for_missing_or_tampered_checkpoint() {
        for tamper in ["delete", "metadata"] {
            let mut fixture = test_save(if tamper == "delete" {
                8_675_311
            } else {
                8_675_312
            });
            let authority = initialize_production_programs(
                &fixture.world,
                &fixture.basketball,
                &fixture.world.universe.programs[0].id,
                DynastyMode::Program,
            )
            .expect("production Programs authority");
            let initialized = fixture
                .store
                .initialize_programs_with_orchestration(
                    "programs-init",
                    &"a".repeat(64),
                    &fixture.root_checkpoint.checkpoint_digest,
                    authority.clone(),
                    false,
                )
                .expect("initialize Programs");
            if tamper == "delete" {
                fixture
                    .store
                    .connection
                    .execute(
                        "DELETE FROM orchestration_journal WHERE sequence = ?1",
                        [i64::try_from(initialized.checkpoint.sequence)
                            .expect("checkpoint sequence")],
                    )
                    .expect("delete replay checkpoint");
            } else {
                fixture
                    .store
                    .connection
                    .execute(
                        "UPDATE orchestration_journal SET request_id = 'tampered-request'
                         WHERE sequence = ?1",
                        [i64::try_from(initialized.checkpoint.sequence)
                            .expect("checkpoint sequence")],
                    )
                    .expect("tamper replay checkpoint metadata");
            }
            assert!(matches!(
                fixture.store.initialize_programs_with_orchestration(
                    "programs-init",
                    &"a".repeat(64),
                    &fixture.root_checkpoint.checkpoint_digest,
                    authority,
                    false,
                ),
                Err(PersistenceError::OrchestrationDigestMismatch)
                    | Err(PersistenceError::ProgramsDigestMismatch)
            ));
        }
    }

    #[test]
    fn programs_replay_reads_legacy_nonempty_checkpoint_payload() {
        let mut fixture = test_save(8_675_313);
        let authority = initialize_production_programs(
            &fixture.world,
            &fixture.basketball,
            &fixture.world.universe.programs[0].id,
            DynastyMode::Program,
        )
        .expect("production Programs authority");
        let initialized = fixture
            .store
            .initialize_programs_with_orchestration(
                "programs-init",
                &"a".repeat(64),
                &fixture.root_checkpoint.checkpoint_digest,
                authority.clone(),
                false,
            )
            .expect("initialize Programs");
        let replay_payload: String = fixture
            .store
            .connection
            .query_row(
                "SELECT replay_payload_json FROM programs_journal WHERE revision = 0",
                [],
                |row| row.get(0),
            )
            .expect("Programs replay envelope");
        let mut replay: ProgramsReplayResult =
            decode_replay(&replay_payload).expect("decode Programs replay");
        replay.checkpoint.payload_json = initialized.checkpoint.payload_json.clone();
        let legacy_payload = encode_replay(&replay).expect("encode legacy Programs replay");
        fixture
            .store
            .connection
            .execute(
                "UPDATE programs_journal
                 SET replay_payload_hash = ?1, replay_payload_json = ?2
                 WHERE revision = 0",
                params![payload_hash(&legacy_payload), legacy_payload],
            )
            .expect("install legacy Programs replay");

        let replayed = fixture
            .store
            .initialize_programs_with_orchestration(
                "programs-init",
                &"a".repeat(64),
                &fixture.root_checkpoint.checkpoint_digest,
                authority,
                false,
            )
            .expect("read legacy nonempty Programs replay");
        assert!(replayed.idempotent_replay);
        assert_eq!(replayed.checkpoint, initialized.checkpoint);
        assert_eq!(replayed.projection, initialized.projection);
    }

    #[test]
    fn cancellation_and_checkpoint_phase_failure_roll_back_every_programs_write() {
        let mut fixture = test_save(1204);
        initialize(&mut fixture, false).expect("initialize Programs");
        let before = fixture
            .store
            .load_programs_projection()
            .expect("load projection")
            .expect("projection");
        let before_checkpoint = fixture
            .store
            .load_orchestration_checkpoint()
            .expect("load checkpoint")
            .expect("checkpoint");
        let cancelled_action = booster_action(&fixture, "programs-cancelled", "booster-cancelled");
        assert!(matches!(
            mutate(&mut fixture, cancelled_action, true),
            Err(PersistenceError::ProgramsCancelled)
        ));
        assert_eq!(
            fixture
                .store
                .load_programs_projection()
                .expect("load after cancel")
                .expect("projection"),
            before
        );
        assert_eq!(
            fixture
                .store
                .load_orchestration_checkpoint()
                .expect("load checkpoint after cancel")
                .expect("checkpoint"),
            before_checkpoint
        );

        fixture
            .store
            .connection
            .execute_batch(
                "CREATE TRIGGER fail_programs_checkpoint
                 BEFORE UPDATE ON orchestration_state
                 BEGIN
                     SELECT RAISE(ABORT, 'checkpoint phase failure');
                 END;",
            )
            .expect("failure trigger");
        let failing_action = booster_action(&fixture, "programs-fail", "booster-fail");
        assert!(matches!(
            mutate(&mut fixture, failing_action, false),
            Err(PersistenceError::Database(_))
        ));
        fixture
            .store
            .connection
            .execute_batch("DROP TRIGGER fail_programs_checkpoint;")
            .expect("drop failure trigger");
        assert_eq!(
            fixture
                .store
                .load_programs_projection()
                .expect("load after rollback")
                .expect("projection"),
            before
        );
        assert_eq!(
            fixture
                .store
                .load_orchestration_checkpoint()
                .expect("checkpoint after rollback")
                .expect("checkpoint"),
            before_checkpoint
        );
        assert_eq!(
            fixture
                .store
                .connection
                .query_row(
                    "SELECT count(*) FROM programs_journal WHERE request_id IN (
                        'programs-cancelled', 'programs-fail'
                     )",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .expect("journal reservations"),
            0
        );
    }

    #[test]
    fn blocked_actions_reject_before_write_or_request_reservation() {
        let mut fixture = test_save(1205);
        initialize(&mut fixture, false).expect("initialize Programs");
        let projection = fixture
            .store
            .load_programs_projection()
            .expect("load projection")
            .expect("projection");
        let program = projection.controlled_program.clone();
        let coach = projection.controlled_coach.clone().expect("coach");
        let contract = projection.controlled_contract.clone().expect("contract");
        let quote = canonical_resource_quote("blocked-quote", 1_000_000, "blocked", 300);
        let project = FacilityProject {
            schema_version: PROGRAMS_SCHEMA_VERSION,
            id: "blocked-project".to_owned(),
            program_id: program.id.clone(),
            category: FacilityCategory::TrainingStrength,
            from_level: 1,
            target_level: 2,
            stage: ProjectStage::Planning,
            authorization: quote.clone(),
            stage_started_day: projection.index.day,
            minimum_stage_days: 1,
            history: Vec::new(),
        };
        let offer_input = JobOpportunityInput {
            offer_id: "blocked-offer".to_owned(),
            coach_id: coach.id.clone(),
            program_id: program.id.clone(),
            contract: contract.clone(),
            resource_commitment: quote,
            style_fit: 500,
            region_fit: 500,
            program_reputation_fit: 500,
            coach_interest: 500,
            cost_fit: 500,
            valid_through_day: 300,
        };
        let actions = vec![
            ProgramsAction::AddProgram {
                action_id: "blocked-add-program".to_owned(),
                program: program.clone(),
            },
            ProgramsAction::AddCoach {
                action_id: "blocked-add-coach".to_owned(),
                coach: coach.clone(),
            },
            ProgramsAction::EmployCoach {
                action_id: "blocked-employ".to_owned(),
                actor: AuthorityActor::Institution,
                contract: contract.clone(),
            },
            ProgramsAction::StartFacilityProject {
                action_id: "blocked-start-facility".to_owned(),
                actor: AuthorityActor::Institution,
                project,
            },
            ProgramsAction::ResolveBoosterRequest {
                action_id: "blocked-resolve-booster".to_owned(),
                program_id: program.id.clone(),
                request_id: "blocked-request".to_owned(),
            },
            ProgramsAction::EvaluateSeason {
                action_id: "blocked-evaluate-season".to_owned(),
                program_id: program.id.clone(),
                outcome: SeasonOutcome {
                    season: projection.index.season,
                    wins: 20,
                    losses: 10,
                    postseason_round: 1,
                    rivalry_wins: 1,
                    rivalry_losses: 1,
                    recruiting_score: 500,
                    retention_score: 500,
                    development_score: 500,
                    conduct_score: 500,
                    financial_efficiency: 500,
                },
                base_plan_quality: 500,
                user_override: false,
            },
            ProgramsAction::FireCoach {
                action_id: "blocked-fire".to_owned(),
                actor: AuthorityActor::Institution,
                program_id: program.id.clone(),
                reason: "blocked".to_owned(),
            },
            ProgramsAction::CreateJobOffer {
                action_id: "blocked-create-offer".to_owned(),
                input: offer_input,
            },
            ProgramsAction::AcceptJobOffer {
                action_id: "blocked-accept-offer".to_owned(),
                actor: AuthorityActor::Institution,
                offer_id: "blocked-offer".to_owned(),
            },
            ProgramsAction::ResolveCarouselDecision {
                action_id: "blocked-resolve-carousel".to_owned(),
                offer_id: "blocked-offer".to_owned(),
            },
            ProgramsAction::AdvanceToDay {
                action_id: "blocked-advance-day".to_owned(),
                day: projection.index.day.saturating_add(1),
            },
        ];
        let before_changes = fixture.store.connection.total_changes();
        let before_checkpoint = fixture
            .store
            .load_orchestration_checkpoint()
            .expect("checkpoint")
            .expect("checkpoint");
        for action in actions {
            let request_id = action.action_id().to_owned();
            assert!(matches!(
                fixture.store.apply_programs_action_with_orchestration(
                    &request_id,
                    &request_hash(&action),
                    projection.index.revision,
                    &projection.index.authoritative_digest,
                    &projection.index.orchestration_refs_hash,
                    &before_checkpoint.checkpoint_digest,
                    action,
                    false,
                ),
                Err(PersistenceError::ProgramsAtomicAuthorityUnavailable(_))
            ));
        }
        assert_eq!(fixture.store.connection.total_changes(), before_changes);
        assert_eq!(
            fixture
                .store
                .connection
                .query_row(
                    "SELECT count(*) FROM programs_journal WHERE request_id LIKE 'blocked-%'",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .expect("blocked journal count"),
            0
        );
        assert_eq!(
            fixture
                .store
                .load_orchestration_checkpoint()
                .expect("checkpoint after blocks")
                .expect("checkpoint"),
            before_checkpoint
        );
    }

    #[test]
    fn concurrent_cas_reopen_backup_and_tamper_detection_are_strict() {
        let mut fixture = test_save(1206);
        initialize(&mut fixture, false).expect("initialize Programs");
        let stale_index = fixture
            .store
            .load_programs_index()
            .expect("stale index")
            .expect("index");
        let stale_checkpoint = fixture
            .store
            .load_orchestration_checkpoint()
            .expect("stale checkpoint")
            .expect("checkpoint");
        let action = booster_action(&fixture, "programs-cas-winner", "booster-cas-winner");
        mutate(&mut fixture, action, false).expect("CAS winner");
        let loser_action = booster_action(&fixture, "programs-cas-loser", "booster-cas-loser");
        let loser_action_id = loser_action.action_id().to_owned();
        assert!(matches!(
            fixture.store.apply_programs_action_with_orchestration(
                &loser_action_id,
                &request_hash(&loser_action),
                stale_index.revision,
                &stale_index.authoritative_digest,
                &stale_index.orchestration_refs_hash,
                &stale_checkpoint.checkpoint_digest,
                loser_action,
                false,
            ),
            Err(PersistenceError::ProgramsRevisionConflict)
        ));
        let expected = fixture
            .store
            .load_programs_projection()
            .expect("projection")
            .expect("projection");
        let stable_backup = SaveStore::backup_authoritative_digest(&fixture.store.connection, 12)
            .expect("backup digest");
        drop(fixture.store);
        let reopened = SaveStore::open(&fixture.path).expect("reopen");
        assert_eq!(
            reopened
                .load_programs_projection()
                .expect("reopened projection")
                .expect("projection"),
            expected
        );
        assert_eq!(
            SaveStore::backup_authoritative_digest(&reopened.connection, 12)
                .expect("reopened backup digest"),
            stable_backup
        );
        reopened
            .connection
            .execute(
                "UPDATE programs_program_state
                 SET payload_json = payload_json || ' '
                 WHERE program_id = ?1",
                [&expected.controlled_program.id],
            )
            .expect("tamper shard");
        assert!(matches!(
            reopened.load_programs_projection(),
            Err(PersistenceError::ProgramsDigestMismatch)
        ));
        assert!(matches!(
            SaveStore::backup_authoritative_digest(&reopened.connection, 12),
            Err(PersistenceError::ProgramsDigestMismatch)
        ));
    }

    #[test]
    fn persisted_rollover_preview_carries_authority_and_fails_closed_on_shard_tamper() {
        let mut fixture = test_save(1208);
        initialize(&mut fixture, false).expect("initialize Programs");
        let before = fixture
            .store
            .load_programs_projection()
            .expect("load prior projection")
            .expect("prior projection");
        let security_before = fixture
            .store
            .load_programs_controlled_job_security()
            .expect("load prior security")
            .expect("prior security");
        let next_world = crate::rollover_world_to_next_season(&fixture.world).expect("next world");
        let seed = fixture
            .world
            .save_seed
            .parse::<u64>()
            .expect("numeric save seed");
        let next_basketball = crate::rollover_basketball_snapshot(
            &fixture.basketball,
            &next_world.universe,
            &next_world.ruleset,
            seed,
            next_world.calendar.season_year,
            None,
        )
        .expect("next basketball");
        let next_season = generate_season_snapshot(&next_world).expect("next season");

        let candidate = fixture
            .store
            .preview_programs_season_rollover(&next_world, &next_basketball, &next_season)
            .expect("persisted Programs rollover preview");
        let candidate_program = &candidate.programs[&before.controlled_program.id];
        assert_eq!(
            candidate_program.facilities,
            before.controlled_program.facilities
        );
        assert_eq!(
            candidate.contracts[before
                .controlled_contract
                .as_ref()
                .expect("controlled contract")
                .id
                .as_str()],
            *before.controlled_contract.as_ref().expect("contract")
        );
        assert_eq!(
            candidate.coaches[before
                .controlled_coach
                .as_ref()
                .expect("controlled coach")
                .id
                .as_str()],
            *before.controlled_coach.as_ref().expect("coach")
        );
        assert_eq!(
            candidate.coach_security[before
                .controlled_coach
                .as_ref()
                .expect("controlled coach")
                .id
                .as_str()],
            security_before
        );

        fixture
            .store
            .connection
            .execute(
                "UPDATE programs_program_state
                 SET payload_json = payload_json || ' '
                 WHERE program_id = ?1",
                [&before.controlled_program.id],
            )
            .expect("tamper Programs shard");
        let changes_after_tamper = fixture.store.connection.total_changes();
        assert!(matches!(
            fixture.store.preview_programs_season_rollover(
                &next_world,
                &next_basketball,
                &next_season,
            ),
            Err(PersistenceError::ProgramsDigestMismatch)
        ));
        assert_eq!(
            fixture.store.connection.total_changes(),
            changes_after_tamper,
            "fail-closed preview must not mutate the save"
        );
    }

    #[test]
    #[ignore = "release-only Programs persistence latency and growth gate"]
    fn programs_projection_and_journal_release_profile_is_bounded() {
        if cfg!(debug_assertions) {
            panic!("run the Programs persistence profile with --release");
        }
        let mut fixture = test_save(1207);
        let before_bytes = sqlite_file_bytes(&fixture);
        let init_started = Instant::now();
        initialize(&mut fixture, false).expect("initialize Programs");
        let init_elapsed = init_started.elapsed();
        let initialized_bytes = sqlite_file_bytes(&fixture);
        let mut elapsed = Vec::new();
        for index in 0..20 {
            let action = booster_action(
                &fixture,
                &format!("programs-perf-{index}"),
                &format!("booster-perf-{index}"),
            );
            let started = Instant::now();
            mutate(&mut fixture, action, false).expect("performance mutation");
            elapsed.push(started.elapsed());
        }
        elapsed.sort();
        let p95 = elapsed[18];
        let final_bytes = sqlite_file_bytes(&fixture);
        let growth_per_action = final_bytes.saturating_sub(initialized_bytes) / 20;
        eprintln!(
            "Programs persistence gate: init={init_elapsed:?}, p95={p95:?}, initial_db_growth={} bytes, mutation_growth={} bytes/action",
            initialized_bytes.saturating_sub(before_bytes),
            growth_per_action
        );
        assert!(init_elapsed.as_secs_f32() < 8.0);
        assert!(p95.as_millis() < 750);
        assert!(initialized_bytes.saturating_sub(before_bytes) < 8 * 1024 * 1024);
        assert!(growth_per_action < 96 * 1024);
        let index = fixture
            .store
            .load_programs_index()
            .expect("final index")
            .expect("index");
        assert_eq!(index.program_count, 364);
        assert_eq!(index.coach_count, 364);
        assert_eq!(index.contract_count, 364);
        assert_eq!(index.security_count, 364);
        assert_eq!(index.journal_count, 21);
    }
}
