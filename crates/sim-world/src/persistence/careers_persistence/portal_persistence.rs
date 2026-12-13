use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use sim_careers::{
    CAREERS_SCHEMA_VERSION, CareersAction, CareersActionResult, CareersPlan, FinancialTermsQuote,
    PlayerCareer, PortalContact, PortalOffer, PortalState, RiskContribution,
};
use sim_economy::{
    EconomyAction, EconomyActionResult, EconomyState, PortalOfferAuthorizationReceipt,
    PortalOfferAuthorizationRequest, PortalOfferAuthorizationStatus, PortalOfferSettlementReceipt,
    PortalOfferSettlementRequest, portal_offer_authorization_digest,
    portal_offer_settlement_digest,
};
use sim_models::{BasketballSnapshot, PlayerId};

use super::super::*;
use super::*;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortalOfferPublication {
    pub player_id: String,
    pub contact: PortalContact,
    pub authorization_request: PortalOfferAuthorizationRequest,
    pub expected_careers_revision: u64,
    pub expected_careers_digest: String,
    pub expected_player_revision: u64,
    pub expected_player_digest: String,
    pub expected_economy_revision: u64,
    pub expected_economy_digest: String,
    pub expected_basketball_revision: u64,
    pub expected_basketball_digest: String,
    pub expected_checkpoint_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortalTransferAcceptance {
    pub player_id: String,
    pub offer_id: String,
    pub expected_careers_revision: u64,
    pub expected_careers_digest: String,
    pub expected_player_revision: u64,
    pub expected_player_digest: String,
    pub expected_economy_revision: u64,
    pub expected_economy_digest: String,
    pub expected_basketball_revision: u64,
    pub expected_basketball_digest: String,
    pub expected_checkpoint_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortalOfferPublicationPersistenceResult {
    pub careers: CareersPersistenceResult,
    pub economy: EconomyState,
    pub authorization: PortalOfferAuthorizationReceipt,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortalTransferPersistenceResult {
    pub careers: CareersPersistenceResult,
    pub economy: EconomyState,
    pub settlement: PortalOfferSettlementReceipt,
    pub idempotent_replay: bool,
}

impl SaveStore {
    #[allow(clippy::too_many_arguments)]
    pub fn publish_portal_offer_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        publication: PortalOfferPublication,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &CareersAuthorityIndex,
            &EconomyState,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<PortalOfferPublicationPersistenceResult, PersistenceError> {
        validate_careers_request(request_id, PUBLISH_PORTAL_OFFER_OPERATION, request_hash)?;
        validate_economy_request(request_id, PUBLISH_PORTAL_OFFER_OPERATION, request_hash)?;
        validate_publication_shape(&publication)?;

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let careers_replay = load_careers_idempotent_player_mutation(
            &transaction,
            request_id,
            PUBLISH_PORTAL_OFFER_OPERATION,
            request_hash,
        )?;
        let economy_replay = load_economy_idempotent_result(
            &transaction,
            request_id,
            PUBLISH_PORTAL_OFFER_OPERATION,
            request_hash,
        )?;
        match (careers_replay, economy_replay) {
            (Some(careers), Some(economy)) => {
                ensure_same_replay_checkpoint(&careers, &economy)?;
                let authorization = replay_publication_authorization(
                    &careers,
                    &economy.state,
                    &publication.player_id,
                )?;
                return Ok(PortalOfferPublicationPersistenceResult {
                    careers,
                    economy: economy.state,
                    authorization,
                    idempotent_replay: true,
                });
            }
            (None, None) => {}
            _ => return Err(PersistenceError::CareersDigestMismatch),
        }

        let save = load_authoritative_save_snapshot(&transaction)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &save.world)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &save.world, &season)?;
        if previous.checkpoint_digest != publication.expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }

        let (index, stored_player) = load_expected_careers_player(
            &transaction,
            &publication.player_id,
            publication.expected_careers_revision,
            &publication.expected_careers_digest,
            publication.expected_player_revision,
            &publication.expected_player_digest,
        )?;
        let (mut economy, stored_economy_revision, stored_economy_digest) = load_expected_economy(
            &transaction,
            &save.world,
            &season,
            publication.expected_economy_revision,
            &publication.expected_economy_digest,
        )?;
        validate_expected_basketball(
            &save,
            publication.expected_basketball_revision,
            &publication.expected_basketball_digest,
        )?;
        validate_publication_authority(
            &index,
            &stored_player.player,
            &save.basketball,
            &publication,
        )?;

        let previous_history_lengths =
            load_previous_history_lengths(&transaction, &index, &stored_player.player)?;
        let mut authority =
            build_careers_lifecycle_state(&transaction, &index, stored_player.player.clone())?;
        let mut results = authority
            .apply_plan(&CareersPlan {
                schema_version: CAREERS_SCHEMA_VERSION,
                actions: vec![
                    CareersAction::MakeContactable {
                        action_id: sub_action_id(request_id, "contactable"),
                        player_id: publication.player_id.clone(),
                    },
                    CareersAction::RegisterPortalContact {
                        action_id: sub_action_id(request_id, "contact"),
                        player_id: publication.player_id.clone(),
                        contact: publication.contact.clone(),
                    },
                ],
            })
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
        if results
            .drain(..)
            .any(|result| result != CareersActionResult::Applied)
        {
            return Err(PersistenceError::InvalidCareersState(
                "portal publication setup returned an unexpected Careers result".to_owned(),
            ));
        }

        let authorization = match economy
            .apply_action(EconomyAction::AuthorizePortalOffer {
                request: publication.authorization_request.clone(),
            })
            .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?
        {
            EconomyActionResult::PortalOfferAuthorization(receipt) => receipt,
            _ => {
                return Err(PersistenceError::InvalidEconomyState(
                    "portal publication did not produce an authorization receipt".to_owned(),
                ));
            }
        };
        let offer = portal_offer_from_authorization(&authorization, &publication.contact);
        let result = authority
            .apply_action(CareersAction::SubmitPortalOffer {
                action_id: sub_action_id(request_id, "offer"),
                player_id: publication.player_id.clone(),
                offer: offer.clone(),
            })
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
        let persisted_offer = match &result {
            CareersActionResult::PortalOffer(persisted_offer) => persisted_offer,
            _ => {
                return Err(PersistenceError::InvalidCareersState(
                    "Careers did not preserve the authorized portal offer".to_owned(),
                ));
            }
        };
        verify_offer_authorization(persisted_offer, &authorization, &publication.player_id)?;
        validate_economy_source(&economy, &save.world, &season)?;

        let next = prepare_careers_persistence(
            &transaction,
            &index,
            stored_player,
            authority,
            previous_history_lengths,
            result,
        )?;
        let next = write_prepared_careers_state(&transaction, &index, next)?;
        let checkpoint = build_checkpoint(&next.index, &economy, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_portal_checkpoint(&transaction, &checkpoint, &previous, &next.index, &economy)?;
        if cancel_before_persist {
            return Err(PersistenceError::CareersCancelled);
        }

        insert_prepared_careers_journal(
            &transaction,
            request_id,
            PUBLISH_PORTAL_OFFER_OPERATION,
            request_hash,
            &index.authoritative_digest,
            &next,
            &checkpoint,
            &[authorization.authorization_digest.as_str()],
        )?;
        update_economy_state(
            &transaction,
            &economy,
            &save.world,
            &season,
            stored_economy_revision,
            &stored_economy_digest,
        )?;
        insert_economy_journal(
            &transaction,
            request_id,
            PUBLISH_PORTAL_OFFER_OPERATION,
            request_hash,
            Some(&stored_economy_digest),
            &economy,
            &save.world,
            &season,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;

        let careers = replay_persisted_careers(
            &self.connection,
            request_id,
            PUBLISH_PORTAL_OFFER_OPERATION,
            request_hash,
            false,
        )?;
        Ok(PortalOfferPublicationPersistenceResult {
            careers,
            economy,
            authorization,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn accept_portal_offer_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        acceptance: PortalTransferAcceptance,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &CareersAuthorityIndex,
            &EconomyState,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<PortalTransferPersistenceResult, PersistenceError> {
        validate_careers_request(request_id, ACCEPT_PORTAL_OFFER_OPERATION, request_hash)?;
        validate_economy_request(request_id, ACCEPT_PORTAL_OFFER_OPERATION, request_hash)?;
        validate_acceptance_shape(&acceptance)?;

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let careers_replay = load_careers_idempotent_player_mutation(
            &transaction,
            request_id,
            ACCEPT_PORTAL_OFFER_OPERATION,
            request_hash,
        )?;
        let economy_replay = load_economy_idempotent_result(
            &transaction,
            request_id,
            ACCEPT_PORTAL_OFFER_OPERATION,
            request_hash,
        )?;
        match (careers_replay, economy_replay) {
            (Some(careers), Some(economy)) => {
                ensure_same_replay_checkpoint(&careers, &economy)?;
                let player = careers
                    .player
                    .as_ref()
                    .ok_or(PersistenceError::CareersDigestMismatch)?;
                let destination = match &player.portal_state {
                    PortalState::Enrolled { program_id, .. } => program_id,
                    _ => return Err(PersistenceError::CareersDigestMismatch),
                };
                let settlement = economy
                    .state
                    .programs
                    .get(destination)
                    .and_then(|program| {
                        program.portal_offer_settlements.values().find(|receipt| {
                            receipt.offer_id == acceptance.offer_id
                                && receipt.player_id == acceptance.player_id
                        })
                    })
                    .cloned()
                    .ok_or(PersistenceError::EconomyDigestMismatch)?;
                verify_settlement(&settlement, &acceptance.player_id, &acceptance.offer_id)?;
                return Ok(PortalTransferPersistenceResult {
                    careers,
                    economy: economy.state,
                    settlement,
                    idempotent_replay: true,
                });
            }
            (None, None) => {}
            _ => return Err(PersistenceError::CareersDigestMismatch),
        }

        let save = load_authoritative_save_snapshot(&transaction)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &save.world)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &save.world, &season)?;
        if previous.checkpoint_digest != acceptance.expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }

        let (index, stored_player) = load_expected_careers_player(
            &transaction,
            &acceptance.player_id,
            acceptance.expected_careers_revision,
            &acceptance.expected_careers_digest,
            acceptance.expected_player_revision,
            &acceptance.expected_player_digest,
        )?;
        let (mut economy, stored_economy_revision, stored_economy_digest) = load_expected_economy(
            &transaction,
            &save.world,
            &season,
            acceptance.expected_economy_revision,
            &acceptance.expected_economy_digest,
        )?;
        validate_expected_basketball(
            &save,
            acceptance.expected_basketball_revision,
            &acceptance.expected_basketball_digest,
        )?;

        let stored_offer = stored_player
            .player
            .offers
            .get(&acceptance.offer_id)
            .cloned()
            .ok_or_else(|| {
                PersistenceError::InvalidCareersState(
                    "portal acceptance requires a previously published authoritative offer"
                        .to_owned(),
                )
            })?;
        let authorization = find_authorization(
            &economy,
            &stored_offer.program_id,
            &stored_offer.quoted_terms.source_quote_id,
        )?
        .clone();
        verify_offer_authorization(&stored_offer, &authorization, &acceptance.player_id)?;
        if authorization.status != PortalOfferAuthorizationStatus::Open {
            return Err(PersistenceError::InvalidEconomyState(
                "portal acceptance authorization is no longer open".to_owned(),
            ));
        }
        validate_acceptance_authority(
            &index,
            &stored_player.player,
            &save.basketball,
            &stored_offer,
        )?;

        let previous_history_lengths =
            load_previous_history_lengths(&transaction, &index, &stored_player.player)?;
        let mut authority =
            build_careers_lifecycle_state(&transaction, &index, stored_player.player.clone())?;
        let results = authority
            .apply_plan(&CareersPlan {
                schema_version: CAREERS_SCHEMA_VERSION,
                actions: vec![
                    CareersAction::CommitToPortalOffer {
                        action_id: sub_action_id(request_id, "commit"),
                        player_id: acceptance.player_id.clone(),
                        offer_id: acceptance.offer_id.clone(),
                    },
                    CareersAction::EnrollAtNewProgram {
                        action_id: sub_action_id(request_id, "enroll"),
                        player_id: acceptance.player_id.clone(),
                    },
                ],
            })
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
        if results != vec![CareersActionResult::Applied, CareersActionResult::Applied] {
            return Err(PersistenceError::InvalidCareersState(
                "portal acceptance returned an unexpected Careers result".to_owned(),
            ));
        }
        let result = CareersActionResult::Applied;

        let settlement = match economy
            .apply_action(EconomyAction::SettlePortalOffer {
                request: PortalOfferSettlementRequest {
                    settlement_event_id: sub_action_id(request_id, "settlement"),
                    source_quote_id: authorization.source_quote_id.clone(),
                    settlement_day: index.day,
                },
            })
            .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?
        {
            EconomyActionResult::PortalOfferSettlement(receipt) => receipt,
            _ => {
                return Err(PersistenceError::InvalidEconomyState(
                    "portal acceptance did not produce a settlement receipt".to_owned(),
                ));
            }
        };
        verify_settlement(&settlement, &acceptance.player_id, &acceptance.offer_id)?;
        validate_economy_source(&economy, &save.world, &season)?;

        let basketball = move_player_between_rosters(
            save.basketball.clone(),
            &save.world,
            &acceptance.player_id,
            &stored_offer.program_id,
        )?;
        let basketball_digest = basketball_snapshot_digest(&basketball, &save.world)?;
        let next = prepare_careers_persistence(
            &transaction,
            &index,
            stored_player,
            authority,
            previous_history_lengths,
            result,
        )?;
        let next = write_prepared_careers_state(&transaction, &index, next)?;
        let checkpoint = build_checkpoint(&next.index, &economy, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_portal_checkpoint(&transaction, &checkpoint, &previous, &next.index, &economy)?;
        if cancel_before_persist {
            return Err(PersistenceError::CareersCancelled);
        }

        insert_prepared_careers_journal(
            &transaction,
            request_id,
            ACCEPT_PORTAL_OFFER_OPERATION,
            request_hash,
            &index.authoritative_digest,
            &next,
            &checkpoint,
            &[
                authorization.authorization_digest.as_str(),
                settlement.settlement_digest.as_str(),
                basketball_digest.as_str(),
            ],
        )?;
        update_economy_state(
            &transaction,
            &economy,
            &save.world,
            &season,
            stored_economy_revision,
            &stored_economy_digest,
        )?;
        insert_economy_journal(
            &transaction,
            request_id,
            ACCEPT_PORTAL_OFFER_OPERATION,
            request_hash,
            Some(&stored_economy_digest),
            &economy,
            &save.world,
            &season,
            &checkpoint,
        )?;
        update_basketball_snapshot(
            &transaction,
            &basketball,
            &basketball_digest,
            acceptance.expected_basketball_revision,
            &acceptance.expected_basketball_digest,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;

        let careers = replay_persisted_careers(
            &self.connection,
            request_id,
            ACCEPT_PORTAL_OFFER_OPERATION,
            request_hash,
            false,
        )?;
        Ok(PortalTransferPersistenceResult {
            careers,
            economy,
            settlement,
            idempotent_replay: false,
        })
    }
}

struct PreparedCareersMutation {
    index: CareersAuthorityIndex,
    player: PlayerCareer,
    player_revision: u64,
    result: CareersActionResult,
    program_history: BTreeMap<String, Vec<CareerHistoryRecord>>,
    previous_history_lengths: BTreeMap<String, usize>,
}

fn validate_publication_shape(
    publication: &PortalOfferPublication,
) -> Result<(), PersistenceError> {
    validate_careers_identifier(&publication.player_id)?;
    validate_careers_digest(&publication.expected_careers_digest)?;
    validate_careers_digest(&publication.expected_player_digest)?;
    validate_careers_digest(&publication.expected_economy_digest)?;
    validate_careers_digest(&publication.expected_basketball_digest)?;
    validate_careers_digest(&publication.expected_checkpoint_digest)?;
    if publication.contact.program_id != publication.authorization_request.destination_program_id
        || publication.player_id != publication.authorization_request.player_id
        || publication.contact.contacted_day != publication.authorization_request.authorization_day
    {
        return Err(PersistenceError::InvalidCareersState(
            "portal publication contact and Economy authorization do not identify the same offer"
                .to_owned(),
        ));
    }
    Ok(())
}

fn validate_acceptance_shape(
    acceptance: &PortalTransferAcceptance,
) -> Result<(), PersistenceError> {
    validate_careers_identifier(&acceptance.player_id)?;
    validate_careers_identifier(&acceptance.offer_id)?;
    validate_careers_digest(&acceptance.expected_careers_digest)?;
    validate_careers_digest(&acceptance.expected_player_digest)?;
    validate_careers_digest(&acceptance.expected_economy_digest)?;
    validate_careers_digest(&acceptance.expected_basketball_digest)?;
    validate_careers_digest(&acceptance.expected_checkpoint_digest)
}

fn load_expected_careers_player(
    transaction: &Transaction<'_>,
    player_id: &str,
    expected_revision: u64,
    expected_digest: &str,
    expected_player_revision: u64,
    expected_player_digest: &str,
) -> Result<(CareersAuthorityIndex, DecodedCareersPlayer), PersistenceError> {
    let index = decode_careers_index(
        load_careers_index_row(transaction)?.ok_or(PersistenceError::CareersNotFound)?,
    )?;
    validate_bucket_index_roots(transaction, &index)?;
    if index.revision != expected_revision || index.authoritative_digest != expected_digest {
        return Err(PersistenceError::CareersRevisionConflict);
    }
    let player = decode_careers_player(
        load_careers_player_row(transaction, player_id)?
            .ok_or(PersistenceError::CareersNotFound)?,
    )?;
    validate_player_bucket(transaction, bucket_for_id(player_id), &index)?;
    if player.revision != expected_player_revision
        || player.canonical_digest != expected_player_digest
    {
        return Err(PersistenceError::CareersRevisionConflict);
    }
    Ok((index, player))
}

fn load_expected_economy(
    transaction: &Transaction<'_>,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    expected_revision: u64,
    expected_digest: &str,
) -> Result<(EconomyState, i64, String), PersistenceError> {
    let row = load_economy_row(transaction)?.ok_or(PersistenceError::EconomyNotFound)?;
    let stored_revision = row.1;
    let stored_digest = row.2.clone();
    let economy = decode_economy_record(row, world, season)?;
    if economy.revision != expected_revision || stored_digest != expected_digest {
        return Err(PersistenceError::EconomyRevisionConflict);
    }
    Ok((economy, stored_revision, stored_digest))
}

fn validate_expected_basketball(
    save: &AuthoritativeSaveSnapshot,
    expected_revision: u64,
    expected_digest: &str,
) -> Result<(), PersistenceError> {
    if save.basketball.revision != expected_revision
        || basketball_snapshot_digest(&save.basketball, &save.world)? != expected_digest
    {
        return Err(PersistenceError::BasketballRevisionConflict);
    }
    Ok(())
}

fn validate_publication_authority(
    index: &CareersAuthorityIndex,
    player: &PlayerCareer,
    basketball: &BasketballSnapshot,
    publication: &PortalOfferPublication,
) -> Result<(), PersistenceError> {
    let controlled = index.production_context.controlled_program_id.as_str();
    if player.original_program_id != controlled
        || player.current_program_id.as_deref() != Some(controlled)
        || !matches!(player.portal_state, PortalState::Entered { .. })
        || publication.authorization_request.origin_program_id != controlled
        || publication.authorization_request.authorization_day != index.day
        || publication.authorization_request.valid_through_day > index.calendar.enrollment_deadline
        || publication.authorization_request.valid_through_day < index.day
        || publication.authorization_request.offer_id.is_empty()
        || publication.authorization_request.source_quote_id.is_empty()
    {
        return Err(PersistenceError::InvalidCareersState(
            "portal publication does not match the entered controlled-roster player".to_owned(),
        ));
    }
    verify_roster_origin(basketball, &publication.player_id, controlled)?;
    let destination = publication
        .authorization_request
        .destination_program_id
        .as_str();
    if destination == controlled
        || basketball
            .rosters
            .iter()
            .all(|roster| roster.program_id.as_str() != destination)
    {
        return Err(PersistenceError::BasketballDigestMismatch);
    }
    Ok(())
}

fn validate_acceptance_authority(
    index: &CareersAuthorityIndex,
    player: &PlayerCareer,
    basketball: &BasketballSnapshot,
    offer: &PortalOffer,
) -> Result<(), PersistenceError> {
    let controlled = index.production_context.controlled_program_id.as_str();
    if player.original_program_id != controlled
        || player.current_program_id.as_deref() != Some(controlled)
        || !matches!(player.portal_state, PortalState::Contactable { .. })
        || offer.program_id == controlled
    {
        return Err(PersistenceError::InvalidCareersState(
            "portal acceptance requires a published offer for the controlled-roster player"
                .to_owned(),
        ));
    }
    verify_roster_origin(basketball, &player.player_id, controlled)
}

fn portal_offer_from_authorization(
    receipt: &PortalOfferAuthorizationReceipt,
    contact: &PortalContact,
) -> PortalOffer {
    PortalOffer {
        schema_version: CAREERS_SCHEMA_VERSION,
        id: receipt.offer_id.clone(),
        program_id: receipt.destination_program_id.clone(),
        player_id: receipt.player_id.clone(),
        quoted_terms: quote_from_authorization(receipt),
        expected_role: "Rotation pathway".to_owned(),
        role_fit: contact.role_fit,
        system_fit: contact.system_fit,
        relationship_fit: contact.coach_relationship,
        explanation: Vec::<RiskContribution>::new(),
    }
}

fn quote_from_authorization(receipt: &PortalOfferAuthorizationReceipt) -> FinancialTermsQuote {
    FinancialTermsQuote {
        schema_version: receipt.schema_version,
        source_quote_id: receipt.source_quote_id.clone(),
        institutional_guarantee: receipt.institutional_guarantee,
        collective_guarantee: receipt.collective_guarantee,
        estimated_endorsement_opportunity: receipt.estimated_endorsement_opportunity,
        required_old_program_buyout: receipt.required_old_program_buyout,
        term_years: receipt.term_years,
        valid_through_day: receipt.valid_through_day,
    }
}

fn verify_offer_authorization(
    offer: &PortalOffer,
    receipt: &PortalOfferAuthorizationReceipt,
    player_id: &str,
) -> Result<(), PersistenceError> {
    if receipt.authorization_digest != portal_offer_authorization_digest(receipt)
        || receipt.status != PortalOfferAuthorizationStatus::Open
        || receipt.player_id != player_id
        || receipt.offer_id != offer.id
        || receipt.destination_program_id != offer.program_id
        || offer.player_id != player_id
        || offer.quoted_terms != quote_from_authorization(receipt)
    {
        return Err(PersistenceError::InvalidCareersState(
            "Careers portal offer is not the lossless projection of its Economy authorization"
                .to_owned(),
        ));
    }
    Ok(())
}

fn find_authorization<'a>(
    economy: &'a EconomyState,
    destination: &str,
    source_quote_id: &str,
) -> Result<&'a PortalOfferAuthorizationReceipt, PersistenceError> {
    economy
        .programs
        .get(destination)
        .and_then(|program| program.portal_offer_authorizations.get(source_quote_id))
        .ok_or(PersistenceError::EconomyDigestMismatch)
}

fn verify_settlement(
    receipt: &PortalOfferSettlementReceipt,
    player_id: &str,
    offer_id: &str,
) -> Result<(), PersistenceError> {
    if receipt.settlement_digest != portal_offer_settlement_digest(receipt)
        || receipt.player_id != player_id
        || receipt.offer_id != offer_id
    {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    Ok(())
}

fn load_previous_history_lengths(
    transaction: &Transaction<'_>,
    index: &CareersAuthorityIndex,
    player: &PlayerCareer,
) -> Result<BTreeMap<String, usize>, PersistenceError> {
    Ok(
        build_careers_lifecycle_state(transaction, index, player.clone())?
            .program_history
            .into_iter()
            .map(|(program_id, history)| (program_id, history.len()))
            .collect(),
    )
}

fn prepare_careers_persistence(
    transaction: &Transaction<'_>,
    index: &CareersAuthorityIndex,
    stored_player: DecodedCareersPlayer,
    mut authority: sim_careers::CareersState,
    previous_history_lengths: BTreeMap<String, usize>,
    result: CareersActionResult,
) -> Result<PreparedCareersMutation, PersistenceError> {
    authority
        .validate()
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    let player = authority
        .players
        .remove(&stored_player.player.player_id)
        .ok_or(PersistenceError::CareersNotFound)?;
    let player_revision = stored_player
        .revision
        .checked_add(1)
        .ok_or(PersistenceError::CareersRevisionConflict)?;
    let mut next_index = index.clone();
    next_index.day = authority.day;
    next_index.revision = index
        .revision
        .checked_add(1)
        .ok_or(PersistenceError::CareersRevisionConflict)?;
    // Roots and the index digest are finalized after the shard writes execute.
    next_index.player_root_digest.clear();
    next_index.program_root_digest.clear();
    next_index.authoritative_digest.clear();
    let _ = transaction;
    Ok(PreparedCareersMutation {
        index: next_index,
        player,
        player_revision,
        result,
        program_history: authority.program_history,
        previous_history_lengths,
    })
}

#[allow(clippy::too_many_arguments)]
fn write_prepared_careers_state(
    transaction: &Transaction<'_>,
    previous_index: &CareersAuthorityIndex,
    mut next: PreparedCareersMutation,
) -> Result<PreparedCareersMutation, PersistenceError> {
    let stored_player = decode_careers_player(
        load_careers_player_row(transaction, &next.player.player_id)?
            .ok_or(PersistenceError::CareersNotFound)?,
    )?;
    update_careers_player(
        transaction,
        &next.player,
        next.player_revision,
        stored_player.revision,
        &stored_player.row_digest,
    )?;
    persist_careers_program_history_appends(
        transaction,
        &next.program_history,
        &next.previous_history_lengths,
    )?;
    recompute_and_store_bucket(transaction, "player", bucket_for_id(&next.player.player_id))?;
    let changed_program_buckets = next
        .program_history
        .iter()
        .filter(|(program_id, history)| {
            next.previous_history_lengths
                .get(*program_id)
                .is_some_and(|length| history.len() > *length)
        })
        .map(|(program_id, _)| bucket_for_id(program_id))
        .collect::<BTreeSet<_>>();
    for bucket in changed_program_buckets {
        recompute_and_store_bucket(transaction, "program", bucket)?;
    }
    next.index.player_root_digest = load_top_root(transaction, "player")?;
    next.index.program_root_digest = load_top_root(transaction, "program")?;
    next.index.authoritative_digest = careers_index_digest(&next.index)?;
    update_careers_index(transaction, &next.index, previous_index)?;
    Ok(next)
}

#[allow(clippy::too_many_arguments)]
fn insert_prepared_careers_journal(
    transaction: &Transaction<'_>,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: &str,
    next: &PreparedCareersMutation,
    checkpoint: &OrchestrationCheckpointRecord,
    external_refs: &[&str],
) -> Result<(), PersistenceError> {
    insert_careers_player_mutation_journal(
        transaction,
        request_id,
        operation,
        request_hash,
        previous_state_digest,
        &next.index,
        &next.player,
        next.player_revision,
        &next.result,
        checkpoint,
        external_refs,
    )
}

fn replay_persisted_careers(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    idempotent_replay: bool,
) -> Result<CareersPersistenceResult, PersistenceError> {
    let mut result =
        load_careers_idempotent_player_mutation(connection, request_id, operation, request_hash)?
            .ok_or(PersistenceError::CareersDigestMismatch)?;
    result.idempotent_replay = idempotent_replay;
    Ok(result)
}

fn validate_portal_checkpoint(
    transaction: &Transaction<'_>,
    checkpoint: &OrchestrationCheckpointRecord,
    previous: &OrchestrationCheckpointRecord,
    careers: &CareersAuthorityIndex,
    economy: &EconomyState,
) -> Result<(), PersistenceError> {
    // The compact validator owns exact source refs and one-step sequence rules.
    validate_next_careers_checkpoint_compact(transaction, checkpoint, previous, careers)?;
    let payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
    let boundaries = payload
        .get("domainBoundaries")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| {
            PersistenceError::InvalidOrchestrationBoundary(
                "portal checkpoint omits domain boundaries".to_owned(),
            )
        })?;
    validate_checkpoint_reference(
        boundaries,
        "careers",
        careers.schema_version,
        &careers.simulation_version,
        careers.revision,
        &careers.authoritative_digest,
    )?;
    let economy_digest = economy
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
    validate_checkpoint_reference(
        boundaries,
        "economy",
        economy.schema_version,
        &economy.simulation_version,
        economy.revision,
        &economy_digest,
    )
}

fn validate_checkpoint_reference(
    boundaries: &[serde_json::Value],
    domain: &str,
    schema_version: u16,
    state_version: &str,
    revision: u64,
    digest: &str,
) -> Result<(), PersistenceError> {
    let mut matching = boundaries.iter().filter(|boundary| {
        boundary.get("domain").and_then(serde_json::Value::as_str) == Some(domain)
    });
    let boundary = matching.next().ok_or_else(|| {
        PersistenceError::InvalidOrchestrationBoundary(format!(
            "portal checkpoint omits exact {domain} reference"
        ))
    })?;
    if matching.next().is_some()
        || !boundary
            .get("blocker")
            .is_some_and(serde_json::Value::is_null)
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(format!(
            "portal checkpoint duplicates or blocks {domain} authority"
        )));
    }
    let reference = boundary
        .get("stateReference")
        .and_then(serde_json::Value::as_object)
        .ok_or_else(|| {
            PersistenceError::InvalidOrchestrationBoundary(format!(
                "portal checkpoint omits {domain} state reference"
            ))
        })?;
    if reference.get("domain").and_then(serde_json::Value::as_str) != Some(domain)
        || reference
            .get("schemaVersion")
            .and_then(serde_json::Value::as_u64)
            != Some(u64::from(schema_version))
        || reference
            .get("stateVersion")
            .and_then(serde_json::Value::as_str)
            != Some(state_version)
        || reference
            .get("revision")
            .and_then(serde_json::Value::as_u64)
            != Some(revision)
        || reference
            .get("authoritativeDigest")
            .and_then(serde_json::Value::as_str)
            != Some(digest)
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(format!(
            "portal checkpoint {domain} reference is not exact"
        )));
    }
    Ok(())
}

fn ensure_same_replay_checkpoint(
    careers: &CareersPersistenceResult,
    economy: &EconomyPersistenceResult,
) -> Result<(), PersistenceError> {
    if careers.checkpoint != economy.checkpoint {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    Ok(())
}

fn replay_publication_authorization(
    careers: &CareersPersistenceResult,
    economy: &EconomyState,
    player_id: &str,
) -> Result<PortalOfferAuthorizationReceipt, PersistenceError> {
    let player = careers
        .player
        .as_ref()
        .filter(|player| player.player_id == player_id)
        .ok_or(PersistenceError::CareersDigestMismatch)?;
    let mut matches = player.offers.values().filter_map(|offer| {
        let authorization = find_authorization(
            economy,
            &offer.program_id,
            &offer.quoted_terms.source_quote_id,
        )
        .ok()?;
        verify_offer_authorization(offer, authorization, player_id)
            .ok()
            .map(|()| authorization.clone())
    });
    let authorization = matches
        .next()
        .ok_or(PersistenceError::EconomyDigestMismatch)?;
    if matches.next().is_some() {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    Ok(authorization)
}

fn update_basketball_snapshot(
    transaction: &Transaction<'_>,
    basketball: &BasketballSnapshot,
    basketball_digest: &str,
    previous_revision: u64,
    previous_digest: &str,
) -> Result<(), PersistenceError> {
    let updated = transaction.execute(
        "UPDATE basketball_state
         SET basketball_schema_version = ?1, revision = ?2, authoritative_digest = ?3,
             payload_json = ?4, updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1 AND revision = ?5 AND authoritative_digest = ?6",
        params![
            BASKETBALL_SCHEMA_VERSION,
            sqlite_basketball_revision(basketball.revision)?,
            basketball_digest,
            serde_json::to_string(basketball)?,
            sqlite_basketball_revision(previous_revision)?,
            previous_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::BasketballRevisionConflict);
    }
    Ok(())
}

fn move_player_between_rosters(
    mut basketball: BasketballSnapshot,
    world: &WorldSnapshot,
    player_id: &str,
    destination_program_id: &str,
) -> Result<BasketballSnapshot, PersistenceError> {
    let player_id = PlayerId::new(player_id.to_owned())
        .map_err(|_| PersistenceError::BasketballDigestMismatch)?;
    let origin_index = basketball
        .rosters
        .iter()
        .position(|roster| roster.player_ids.contains(&player_id))
        .ok_or(PersistenceError::BasketballDigestMismatch)?;
    let destination_index = basketball
        .rosters
        .iter()
        .position(|roster| roster.program_id.as_str() == destination_program_id)
        .ok_or(PersistenceError::BasketballDigestMismatch)?;
    if origin_index == destination_index
        || basketball.rosters[destination_index]
            .player_ids
            .contains(&player_id)
    {
        return Err(PersistenceError::BasketballDigestMismatch);
    }
    basketball.rosters[origin_index]
        .player_ids
        .retain(|candidate| candidate != &player_id);
    basketball.rosters[destination_index]
        .player_ids
        .push(player_id.clone());
    basketball.rosters[destination_index].player_ids.sort();

    let affected_programs = [
        basketball.rosters[origin_index].program_id.clone(),
        basketball.rosters[destination_index].program_id.clone(),
    ];
    for program_id in affected_programs {
        let roster = basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id == program_id)
            .expect("affected roster exists")
            .clone();
        let rotation_index = basketball
            .rotations
            .iter()
            .position(|rotation| rotation.program_id == program_id)
            .ok_or(PersistenceError::BasketballDigestMismatch)?;
        if basketball.rotations[rotation_index]
            .validate(&roster, &basketball.players, &world.ruleset)
            .is_err()
        {
            basketball.rotations[rotation_index] = crate::rotation::repair_rotation(
                &basketball.rotations[rotation_index],
                &roster,
                &basketball.players,
                &world.ruleset,
            )
            .map_err(|_| PersistenceError::BasketballDigestMismatch)?;
        }
    }
    basketball.revision = basketball
        .revision
        .checked_add(1)
        .ok_or(PersistenceError::BasketballRevisionConflict)?;
    basketball = basketball.canonicalize();
    crate::basketball_state::validate_basketball_state(&basketball, world)?;
    Ok(basketball)
}

fn verify_roster_origin(
    basketball: &BasketballSnapshot,
    player_id: &str,
    origin: &str,
) -> Result<(), PersistenceError> {
    let owners = basketball
        .rosters
        .iter()
        .filter(|roster| {
            roster.program_id.as_str() == origin
                && roster
                    .player_ids
                    .iter()
                    .any(|candidate| candidate.as_str() == player_id)
        })
        .count();
    if owners != 1 {
        return Err(PersistenceError::BasketballDigestMismatch);
    }
    Ok(())
}

fn sub_action_id(request_id: &str, suffix: &str) -> String {
    format!("{request_id}-{suffix}")
}
