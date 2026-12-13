use std::{env, error::Error, path::PathBuf};

use serde::Serialize;
use sim_economy::{BudgetPurpose, ResourceSource};
use sim_programs::{
    AuthorityActor, CoachContractStatus, DynastyMode, JobOpportunityInput, ProgramsAction,
    canonical_resource_quote, initialize_production_programs,
};
use sim_world::{DynastyControlRecord, SaveStore};

const OFFER_ID: &str = "fnd003-coach-career-offer";
const CONTRACT_ID: &str = "fnd003-coach-career-contract";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ResultView {
    anchor_program_id: String,
    controlled_coach_id: String,
    destination_program_id: String,
    displaced_coach_id: String,
    offer_id: &'static str,
    contract_id: &'static str,
    programs_revision: u64,
    programs_digest: String,
    orchestration_refs_hash: String,
    checkpoint_digest: String,
}

fn main() -> Result<(), Box<dyn Error>> {
    let database_path = env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("usage: shape_canonical_coach_offer_fixture <database-path>")?;

    let mut store = SaveStore::open(&database_path)?;
    if store.load_programs_projection()?.is_some() {
        return Err("coach offer shaper requires a save without Programs authority".into());
    }
    let world = store
        .load_world_snapshot()?
        .ok_or("generated world is missing")?;
    let basketball = store
        .load_basketball_snapshot()?
        .ok_or("generated basketball authority is missing")?;
    let checkpoint = store
        .load_orchestration_checkpoint()?
        .ok_or("orchestration checkpoint is missing")?;
    let economy = store
        .load_economy_state()?
        .ok_or("Economy authority is missing")?;
    let anchor_program_id = world
        .universe
        .programs
        .first()
        .ok_or("generated world has no programs")?
        .id
        .clone();
    let mut programs = initialize_production_programs(
        &world,
        &basketball,
        &anchor_program_id,
        DynastyMode::CoachCareer,
    )?;
    let controlled_coach_id = programs
        .control
        .user_coach_id
        .clone()
        .ok_or("Coach Career authority has no controlled coach")?;
    let destination_program_id = programs
        .programs
        .keys()
        .find(|program_id| *program_id != anchor_program_id.as_ref())
        .cloned()
        .ok_or("generated Programs authority has no destination program")?;
    let displaced_coach_id = programs
        .programs
        .get(&destination_program_id)
        .and_then(|program| program.head_coach_id.clone())
        .ok_or("destination program has no incumbent coach")?;

    programs.apply_action(ProgramsAction::FireCoach {
        action_id: "fnd003-shape-destination-vacancy".to_owned(),
        actor: AuthorityActor::Institution,
        program_id: destination_program_id.clone(),
        reason: "Create the deterministic test-owned vacancy for FND-003 offer acceptance."
            .to_owned(),
    })?;

    let source_contract_id = programs
        .programs
        .get(anchor_program_id.as_ref())
        .and_then(|program| program.active_contract_id.clone())
        .ok_or("controlled coach has no active source contract")?;
    let source_contract = programs
        .contracts
        .get_mut(&source_contract_id)
        .ok_or("controlled coach source contract is missing")?;
    source_contract.start_season = programs.season;
    source_contract.term_years = 2;
    source_contract.annual_salary_quote = 100_000;
    source_contract.buyout_quote = 0;
    source_contract.resource_commitments.clear();
    source_contract.status = CoachContractStatus::Active;
    let mut offered_contract = source_contract.clone();
    offered_contract.id = CONTRACT_ID.to_owned();
    offered_contract.program_id = destination_program_id.clone();
    offered_contract.start_season = programs.season;
    offered_contract.term_years = 2;
    offered_contract.annual_salary_quote = 100_000;
    offered_contract.buyout_quote = 0;
    offered_contract.resource_commitments.clear();
    offered_contract.status = CoachContractStatus::Offered;
    for program_id in [anchor_program_id.as_ref(), destination_program_id.as_str()] {
        let affordability = economy.affordability(
            program_id,
            programs.season,
            ResourceSource::Institutional,
            BudgetPurpose::ExistingObligation,
            100_000,
        )?;
        if !affordability.affordable {
            return Err(format!(
                "program {program_id} cannot afford the deterministic 100000-unit coach obligation"
            )
            .into());
        }
        let cash = economy
            .programs
            .get(program_id)
            .ok_or("Economy is missing a program")?
            .cash_balance(ResourceSource::Institutional)?;
        if cash < 100_000 {
            return Err(format!(
                "program {program_id} lacks cash for the deterministic coach obligation"
            )
            .into());
        }
    }
    let valid_through_day = programs.day.saturating_add(30);
    programs.apply_action(ProgramsAction::CreateJobOffer {
        action_id: "fnd003-shape-coach-career-offer".to_owned(),
        input: JobOpportunityInput {
            offer_id: OFFER_ID.to_owned(),
            coach_id: controlled_coach_id.clone(),
            program_id: destination_program_id.clone(),
            contract: offered_contract,
            resource_commitment: canonical_resource_quote(
                "fnd003-shaped-offer-resource",
                200_000,
                "coach-employment",
                valid_through_day,
            ),
            style_fit: 800,
            region_fit: 800,
            program_reputation_fit: 800,
            coach_interest: 800,
            cost_fit: 800,
            valid_through_day,
        },
    })?;
    programs.action_receipts.clear();
    programs.validate()?;

    store.persist_dynasty_control(&DynastyControlRecord {
        mode: "coach-career".to_owned(),
        program_id: anchor_program_id.to_string(),
    })?;
    let initialized = store.initialize_programs_with_orchestration(
        "fnd003-shape-programs-initialize",
        &"c".repeat(64),
        &checkpoint.checkpoint_digest,
        programs,
        false,
    )?;
    let offer = initialized
        .projection
        .relevant_job_offers
        .iter()
        .find(|offer| offer.id == OFFER_ID)
        .ok_or("persisted Programs projection omitted shaped offer")?;
    if offer.program_id != destination_program_id
        || offer.coach_id != controlled_coach_id
        || offer.contract.id != CONTRACT_ID
        || !matches!(offer.status, sim_programs::JobOfferStatus::Open)
    {
        return Err("persisted shaped offer does not match the exact vacancy".into());
    }
    if initialized.projection.controlled_program.id.as_str() != anchor_program_id.as_ref() {
        return Err("Programs projection moved control before public acceptance".into());
    }

    println!(
        "{}",
        serde_json::to_string(&ResultView {
            anchor_program_id: anchor_program_id.to_string(),
            controlled_coach_id,
            destination_program_id,
            displaced_coach_id,
            offer_id: OFFER_ID,
            contract_id: CONTRACT_ID,
            programs_revision: initialized.projection.index.revision,
            programs_digest: initialized.projection.index.authoritative_digest,
            orchestration_refs_hash: initialized.projection.index.orchestration_refs_hash,
            checkpoint_digest: initialized.checkpoint.checkpoint_digest,
        })?
    );
    Ok(())
}
