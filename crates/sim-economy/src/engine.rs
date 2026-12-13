use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use sim_models::ProgramId;
use thiserror::Error;

use crate::ECONOMY_SCHEMA_VERSION;
use crate::models::{
    AccountClass, AffordabilityBreakdown, AgreementStatus, BudgetPurpose, BuyoutClause,
    BuyoutQuote, CapCharge, CapChargeKind, CoachChangeClause, CoachEmploymentAuthorizationReceipt,
    CoachEmploymentAuthorizationRequest, CoachEmploymentPaymentReceipt,
    CoachEmploymentPaymentRequest, CoachEmploymentStatus, CoachSeparationSettlementReceipt,
    CoachSeparationSettlementRequest, ContractExitOutcome, ContractHistoryEntry, EconomyRules,
    EconomyState, EndorsementDeal, EndorsementDrivers, EndorsementMarketCheckpoint,
    EndorsementOpportunityEstimate, FacilityCapitalAuthorizationReceipt,
    FacilityCapitalAuthorizationRequest, JournalEntry, Ledger, LedgerAccount, Money,
    MoneyContribution, PlayerCompensationAgreement, PlayerMarketability,
    PortalOfferAuthorizationReceipt, PortalOfferAuthorizationRequest,
    PortalOfferAuthorizationStatus, PortalOfferSettlementReceipt, PortalOfferSettlementRequest,
    Posting, PostingSide, ProgramEndorsementMarket, ProgramFinance, ResourceSource, Season,
    SeasonBudget, TransferAcquisitionQuote, TransferOutcome, TransferRequest, TransferRiskSignal,
};

const BASIS_POINTS: i128 = 10_000;

const CASH_OPERATING: &str = "cash:operating";
const CASH_INSTITUTIONAL: &str = "cash:institutional";
const CASH_COLLECTIVE: &str = "cash:collective";
const OPENING_EQUITY: &str = "equity:opening";
const GUARANTEE_EXPENSE: &str = "expense:guarantees";
const GUARANTEE_LIABILITY_INSTITUTIONAL: &str = "liability:institutional-guarantees";
const GUARANTEE_LIABILITY_COLLECTIVE: &str = "liability:collective-guarantees";
const BUYOUT_EXPENSE: &str = "expense:buyouts";
const BUYOUT_INCOME: &str = "income:buyouts";
const COLLECTIVE_INCOME: &str = "income:collective";
const FACILITY_CAPITAL_EXPENSE: &str = "expense:facility-capital";
const FACILITY_MAINTENANCE_EXPENSE: &str = "expense:facility-maintenance";
const FACILITY_CAPITAL_PURPOSE: &str = "capital-project";
const FACILITY_MAINTENANCE_PURPOSE: &str = "facility-maintenance";
const FACILITY_CAPITAL_EVENT_PREFIX: &str = "facility-capital:";
const FACILITY_MAINTENANCE_EVENT_PREFIX: &str = "facility-maintenance:";
const COACH_EMPLOYMENT_EXPENSE: &str = "expense:coach-employment";
const COACH_EMPLOYMENT_PURPOSE: &str = "coach-employment";
const COACH_EMPLOYMENT_EVENT_PREFIX: &str = "coach-employment:";
const COACH_SALARY_EVENT_PREFIX: &str = "coach-salary:";
const COACH_SEPARATION_EXPENSE: &str = "expense:coach-separation";
const COACH_SEPARATION_PURPOSE: &str = "coach-separation-buyout";
const COACH_SEPARATION_EVENT_PREFIX: &str = "coach-separation:";
const PORTAL_GUARANTEE_RESERVE_ASSET: &str = "asset:portal-guarantee-reserve";
const PORTAL_GUARANTEE_RESERVE_INSTITUTIONAL: &str =
    "liability:portal-guarantee-reserve-institutional";
const PORTAL_GUARANTEE_RESERVE_COLLECTIVE: &str = "liability:portal-guarantee-reserve-collective";
const PORTAL_BUYOUT_ESCROW_ASSET: &str = "asset:portal-buyout-escrow";
const PORTAL_OFFER_RESERVE_EVENT_PREFIX: &str = "portal-offer-reserve:";
const PORTAL_OFFER_SETTLE_EVENT_PREFIX: &str = "portal-offer-settle:";
const PORTAL_OFFER_EXPIRE_EVENT_PREFIX: &str = "portal-offer-expire:";

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum EconomyError {
    #[error("schema version {actual} is not supported; expected {expected}")]
    SchemaMismatch { expected: u16, actual: u16 },
    #[error("invalid economy model: {0}")]
    InvalidModel(String),
    #[error("duplicate {kind} id: {id}")]
    Duplicate { kind: &'static str, id: String },
    #[error("program not found: {0}")]
    ProgramNotFound(String),
    #[error("agreement not found: {0}")]
    AgreementNotFound(String),
    #[error("account not found: {0}")]
    AccountNotFound(String),
    #[error("journal entry is not balanced: debits {debits}, credits {credits}")]
    UnbalancedEntry { debits: Money, credits: Money },
    #[error("journal event was already posted: {0}")]
    DuplicateJournalEvent(String),
    #[error(
        "insufficient {resource_source:?} affordability for program {program_id} in {season}: requested {requested}, available {available}"
    )]
    Unaffordable {
        program_id: String,
        season: Season,
        resource_source: ResourceSource,
        requested: Money,
        available: Money,
    },
    #[error(
        "insufficient {resource_source:?} cash for program {program_id}: requested {requested}, available {available}"
    )]
    InsufficientCash {
        program_id: String,
        resource_source: ResourceSource,
        requested: Money,
        available: Money,
    },
    #[error("invalid contract transition: {0}")]
    InvalidTransition(String),
    #[error("money arithmetic overflow")]
    MoneyOverflow,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "action")]
pub enum EconomyAction {
    AddProgram {
        program: ProgramFinance,
    },
    AdvanceSeason {
        season: Season,
    },
    ReserveRecruitingOffer {
        agreement: PlayerCompensationAgreement,
    },
    WithdrawRecruitingOffer {
        program_id: String,
        player_id: String,
    },
    SignAgreement {
        agreement: PlayerCompensationAgreement,
        purpose: BudgetPurpose,
    },
    PayAgreementYear {
        agreement_id: String,
        year_index: u8,
    },
    SignEndorsementDeal {
        program_id: String,
        deal: EndorsementDeal,
    },
    AdvanceEndorsementMarket {
        program_id: String,
        drivers: EndorsementDrivers,
    },
    CompleteTransfer {
        request: TransferRequest,
    },
    CutPlayer {
        agreement_id: String,
    },
    RecordCoachDeparture {
        program_id: String,
        coach_id: String,
    },
    AuthorizeFacilityCapital {
        request: FacilityCapitalAuthorizationRequest,
    },
    AuthorizeCoachEmployment {
        request: CoachEmploymentAuthorizationRequest,
    },
    SettleCoachSeparation {
        request: CoachSeparationSettlementRequest,
    },
    AdoptAndSettleCoachSeparation {
        employment_request: CoachEmploymentAuthorizationRequest,
        settlement_request: CoachSeparationSettlementRequest,
    },
    ChangeCoachEmployment {
        departure_program_id: String,
        departure_contract_id: String,
        departure_employment_source_quote_id: Option<String>,
        legacy_departure_request: Option<CoachEmploymentAuthorizationRequest>,
        destination_request: CoachEmploymentAuthorizationRequest,
    },
    PayCoachContractSeason {
        request: CoachEmploymentPaymentRequest,
    },
    AuthorizePortalOffer {
        request: PortalOfferAuthorizationRequest,
    },
    SettlePortalOffer {
        request: PortalOfferSettlementRequest,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EconomyPlan {
    pub schema_version: u16,
    pub actions: Vec<EconomyAction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "result")]
pub enum EconomyActionResult {
    Applied,
    MarketCheckpoint(EndorsementMarketCheckpoint),
    Transfer(TransferOutcome),
    ContractExit(ContractExitOutcome),
    CoachDeparture { signals: Vec<TransferRiskSignal> },
    FacilityCapitalAuthorization(FacilityCapitalAuthorizationReceipt),
    CoachEmploymentAuthorization(CoachEmploymentAuthorizationReceipt),
    CoachEmploymentPayment(CoachEmploymentPaymentReceipt),
    CoachSeparationSettlement(CoachSeparationSettlementReceipt),
    PortalOfferAuthorization(PortalOfferAuthorizationReceipt),
    PortalOfferSettlement(PortalOfferSettlementReceipt),
}

impl Ledger {
    pub fn account_balance(&self, account_id: &str) -> Result<Money, EconomyError> {
        let account = self
            .accounts
            .get(account_id)
            .ok_or_else(|| EconomyError::AccountNotFound(account_id.to_owned()))?;
        let mut debit_total = 0_i128;
        let mut credit_total = 0_i128;
        for posting in self
            .entries
            .iter()
            .flat_map(|entry| &entry.postings)
            .filter(|posting| posting.account_id == account_id)
        {
            match posting.side {
                PostingSide::Debit => debit_total += i128::from(posting.amount),
                PostingSide::Credit => credit_total += i128::from(posting.amount),
            }
        }
        let balance = match account.class {
            AccountClass::Asset | AccountClass::Expense => debit_total - credit_total,
            AccountClass::Liability | AccountClass::Income | AccountClass::Equity => {
                credit_total - debit_total
            }
        };
        Money::try_from(balance).map_err(|_| EconomyError::MoneyOverflow)
    }

    pub fn validate(&self) -> Result<(), EconomyError> {
        validate_schema(self.schema_version)?;
        let mut event_keys = BTreeSet::new();
        for (account_id, account) in &self.accounts {
            if account_id != &account.id || account.id.is_empty() || account.name.is_empty() {
                return Err(EconomyError::InvalidModel(
                    "ledger account keys and embedded ids must match and be non-empty".to_owned(),
                ));
            }
        }
        for entry in &self.entries {
            if entry.id.is_empty()
                || entry.event_key.is_empty()
                || entry.narrative.is_empty()
                || entry.postings.len() < 2
                || !event_keys.insert(entry.event_key.clone())
            {
                return Err(EconomyError::InvalidModel(
                    "journal entries require unique event keys, narratives, and postings"
                        .to_owned(),
                ));
            }
            let (debits, credits) = posting_totals(&entry.postings, &self.accounts)?;
            if debits != credits {
                return Err(EconomyError::UnbalancedEntry { debits, credits });
            }
        }
        if event_keys != self.event_keys {
            return Err(EconomyError::InvalidModel(
                "ledger event-key index does not match journal entries".to_owned(),
            ));
        }
        for account in self.accounts.values() {
            if account.class == AccountClass::Asset && self.account_balance(&account.id)? < 0 {
                return Err(EconomyError::InvalidModel(format!(
                    "asset account {} has a negative balance",
                    account.id
                )));
            }
        }
        Ok(())
    }

    fn post(&mut self, entry: JournalEntry) -> Result<(), EconomyError> {
        if self.event_keys.contains(&entry.event_key) {
            return Err(EconomyError::DuplicateJournalEvent(entry.event_key));
        }
        let (debits, credits) = posting_totals(&entry.postings, &self.accounts)?;
        if debits != credits {
            return Err(EconomyError::UnbalancedEntry { debits, credits });
        }
        self.event_keys.insert(entry.event_key.clone());
        self.entries.push(entry);
        Ok(())
    }
}

impl ProgramFinance {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        program_id: impl Into<String>,
        opening_season: Season,
        operating_cash: Money,
        institutional_cash: Money,
        collective_cash: Money,
        budgets: Vec<SeasonBudget>,
        base_endorsement_potential: Money,
        endorsement_drivers: EndorsementDrivers,
    ) -> Result<Self, EconomyError> {
        let program_id = program_id.into();
        if program_id.is_empty()
            || [operating_cash, institutional_cash, collective_cash]
                .into_iter()
                .any(|amount| amount < 0)
            || base_endorsement_potential < 0
        {
            return Err(EconomyError::InvalidModel(
                "program id and opening balances must be valid".to_owned(),
            ));
        }
        validate_drivers(&endorsement_drivers)?;
        let mut ledger = standard_ledger();
        let opening_total = checked_sum([operating_cash, institutional_cash, collective_cash])?;
        if opening_total > 0 {
            let mut postings = Vec::new();
            for (source, amount) in [
                (ResourceSource::Operating, operating_cash),
                (ResourceSource::Institutional, institutional_cash),
                (ResourceSource::Collective, collective_cash),
            ] {
                if amount > 0 {
                    postings.push(Posting {
                        account_id: cash_account(source)?.to_owned(),
                        side: PostingSide::Debit,
                        amount,
                    });
                }
            }
            postings.push(Posting {
                account_id: OPENING_EQUITY.to_owned(),
                side: PostingSide::Credit,
                amount: opening_total,
            });
            ledger.post(JournalEntry {
                id: format!("opening:{program_id}"),
                event_key: format!("opening:{program_id}"),
                season: opening_season,
                narrative: "Restricted opening balances established.".to_owned(),
                postings,
            })?;
        }
        let budgets = budgets
            .into_iter()
            .map(|budget| (budget.season, budget))
            .collect::<BTreeMap<_, _>>();
        let program = Self {
            schema_version: ECONOMY_SCHEMA_VERSION,
            program_id,
            ledger,
            budgets,
            cap_charges: Vec::new(),
            endorsement_market: ProgramEndorsementMarket {
                schema_version: ECONOMY_SCHEMA_VERSION,
                base_annual_potential: base_endorsement_potential,
                current_annual_potential: base_endorsement_potential,
                drivers: endorsement_drivers,
                signed_deals: BTreeMap::new(),
                history: Vec::new(),
            },
            transfer_risk_signals: Vec::new(),
            facility_capital_authorizations: BTreeMap::new(),
            coach_employment_authorizations: BTreeMap::new(),
            coach_employment_payments: BTreeMap::new(),
            coach_separation_settlements: BTreeMap::new(),
            portal_offer_authorizations: BTreeMap::new(),
            portal_offer_settlements: BTreeMap::new(),
        };
        validate_program(&program)?;
        Ok(program)
    }

    pub fn cash_balance(&self, source: ResourceSource) -> Result<Money, EconomyError> {
        self.ledger.account_balance(cash_account(source)?)
    }

    pub fn liability_balance(&self, source: ResourceSource) -> Result<Money, EconomyError> {
        self.ledger.account_balance(liability_account(source)?)
    }

    pub(crate) fn fund_collective_budgets(
        &mut self,
        season: Season,
        amount: Money,
    ) -> Result<(), EconomyError> {
        let key = format!("collective-funding:{}:{season}", self.program_id);
        self.ledger
            .accounts
            .entry(COLLECTIVE_INCOME.to_owned())
            .or_insert_with(|| {
                ledger_account(
                    COLLECTIVE_INCOME,
                    "Restricted collective contributions",
                    AccountClass::Income,
                    Some(ResourceSource::Collective),
                )
            });
        self.ledger.post(JournalEntry {
            id: key.clone(),
            event_key: key,
            season,
            narrative: "Collective contributions received for newly approved NIL allocations."
                .to_owned(),
            postings: vec![
                Posting {
                    account_id: CASH_COLLECTIVE.to_owned(),
                    side: PostingSide::Debit,
                    amount,
                },
                Posting {
                    account_id: COLLECTIVE_INCOME.to_owned(),
                    side: PostingSide::Credit,
                    amount,
                },
            ],
        })
    }
}

impl EconomyState {
    pub fn new(
        simulation_version: impl Into<String>,
        seed: u64,
        current_season: Season,
        rules: EconomyRules,
    ) -> Self {
        Self {
            schema_version: ECONOMY_SCHEMA_VERSION,
            simulation_version: simulation_version.into(),
            seed,
            revision: 0,
            current_season,
            production_context: None,
            rules,
            programs: BTreeMap::new(),
            agreements: BTreeMap::new(),
        }
    }

    pub fn validate(&self) -> Result<(), EconomyError> {
        validate_schema(self.schema_version)?;
        if self.simulation_version.is_empty() {
            return Err(EconomyError::InvalidModel(
                "simulation version must be non-empty".to_owned(),
            ));
        }
        if let Some(context) = &self.production_context
            && (context.season_year != self.current_season
                || !self.programs.contains_key(context.user_program_id.as_str()))
        {
            return Err(EconomyError::InvalidModel(
                "production economy context does not match its season or user program".to_owned(),
            ));
        }
        let mut resource_quote_ids = BTreeSet::new();
        let mut employment_contract_ids = BTreeSet::new();
        let mut separation_contract_ids = BTreeSet::new();
        let mut separation_event_ids = BTreeSet::new();
        let mut salary_payment_seasons = BTreeSet::new();
        let mut portal_offer_ids = BTreeSet::new();
        let mut portal_destination_agreement_ids = BTreeSet::new();
        for (program_id, program) in &self.programs {
            if program_id != &program.program_id {
                return Err(EconomyError::InvalidModel(format!(
                    "program map key {program_id} does not match embedded id {}",
                    program.program_id
                )));
            }
            validate_program(program)?;
            for (source_quote_id, receipt) in &program.facility_capital_authorizations {
                if receipt.source_revision > self.revision {
                    return Err(EconomyError::InvalidModel(format!(
                        "facility authorization {source_quote_id} references a future Economy revision"
                    )));
                }
                if !resource_quote_ids.insert(source_quote_id.clone()) {
                    return Err(EconomyError::InvalidModel(format!(
                        "resource authorization identity {source_quote_id} is claimed more than once"
                    )));
                }
            }
            for (source_quote_id, receipt) in &program.coach_employment_authorizations {
                if receipt.source_revision > self.revision
                    || receipt.season > self.current_season
                    || !resource_quote_ids.insert(source_quote_id.clone())
                    || !employment_contract_ids.insert(receipt.contract_id.clone())
                {
                    return Err(EconomyError::InvalidModel(format!(
                        "coach employment authorization {source_quote_id} has future or duplicate authority"
                    )));
                }
            }
            for (event_id, receipt) in &program.coach_employment_payments {
                if receipt.source_revision > self.revision
                    || receipt.season > self.current_season
                    || !separation_event_ids.insert(event_id.clone())
                    || !salary_payment_seasons
                        .insert((receipt.employment_source_quote_id.clone(), receipt.season))
                {
                    return Err(EconomyError::InvalidModel(format!(
                        "coach salary payment {event_id} has future or duplicate authority"
                    )));
                }
            }
            for (event_id, receipt) in &program.coach_separation_settlements {
                if receipt.source_revision > self.revision
                    || receipt.season > self.current_season
                    || !resource_quote_ids.insert(receipt.source_quote_id.clone())
                    || !separation_event_ids.insert(event_id.clone())
                    || !separation_contract_ids.insert(receipt.contract_id.clone())
                {
                    return Err(EconomyError::InvalidModel(format!(
                        "coach separation settlement {event_id} has future or duplicate authority"
                    )));
                }
            }
            for (source_quote_id, receipt) in &program.portal_offer_authorizations {
                let destination_agreement = self.agreements.get(&receipt.destination_agreement_id);
                let destination_agreement_valid = match receipt.status {
                    PortalOfferAuthorizationStatus::Open
                    | PortalOfferAuthorizationStatus::Expired => destination_agreement.is_none(),
                    PortalOfferAuthorizationStatus::Settled => {
                        destination_agreement.is_some_and(|agreement| {
                            agreement_contract_terms_match(
                                agreement,
                                &receipt.destination_agreement,
                            )
                        })
                    }
                };
                let old_agreement_valid = match (&receipt.old_agreement_id, receipt.completed_years)
                {
                    (Some(agreement_id), Some(completed_years)) => {
                        self.agreements.get(agreement_id).is_some_and(|agreement| {
                            agreement.player_id == receipt.player_id
                                && agreement.program_id == receipt.origin_program_id
                                && (0..completed_years)
                                    .all(|year| agreement.paid_year_indices.contains(&year))
                        }) && self
                            .quote_buyout(agreement_id, completed_years)
                            .is_ok_and(|quote| {
                                quote.effective_buyout == receipt.required_old_program_buyout
                            })
                    }
                    (None, None) => receipt.required_old_program_buyout == 0,
                    _ => false,
                };
                if receipt.source_revision > self.revision
                    || receipt.season > self.current_season
                    || !self.programs.contains_key(&receipt.origin_program_id)
                    || !self.programs.contains_key(&receipt.destination_program_id)
                    || !destination_agreement_valid
                    || !old_agreement_valid
                    || !resource_quote_ids.insert(source_quote_id.clone())
                    || !portal_offer_ids.insert(receipt.offer_id.clone())
                    || !portal_destination_agreement_ids
                        .insert(receipt.destination_agreement_id.clone())
                {
                    return Err(EconomyError::InvalidModel(format!(
                        "portal offer authorization {source_quote_id} has future or duplicate authority"
                    )));
                }
            }
            for (event_id, receipt) in &program.portal_offer_settlements {
                if receipt.source_revision > self.revision
                    || receipt.season > self.current_season
                    || !separation_event_ids.insert(event_id.clone())
                {
                    return Err(EconomyError::InvalidModel(format!(
                        "portal offer settlement {event_id} has future or duplicate authority"
                    )));
                }
            }
        }
        for (agreement_id, agreement) in &self.agreements {
            if agreement_id != &agreement.id || !self.programs.contains_key(&agreement.program_id) {
                return Err(EconomyError::InvalidModel(format!(
                    "agreement {agreement_id} has invalid ownership"
                )));
            }
            validate_agreement(agreement)?;
        }
        self.validate_liability_reconciliation()?;
        self.validate_cap_reconciliation()?;
        Ok(())
    }

    pub fn authoritative_digest(&self) -> Result<String, EconomyError> {
        self.validate()?;
        let bytes = serde_json::to_vec(self)
            .map_err(|error| EconomyError::InvalidModel(error.to_string()))?;
        let mut hasher = blake3::Hasher::new();
        hasher.update(b"cbb-game/economy-state/v1\0");
        hasher.update(&bytes);
        Ok(hasher.finalize().to_hex().to_string())
    }

    pub fn apply_action(
        &mut self,
        action: EconomyAction,
    ) -> Result<EconomyActionResult, EconomyError> {
        let mut candidate = self.clone();
        let result = candidate.apply_action_in_place(action)?;
        if candidate.production_context.is_some() {
            candidate.revision = candidate
                .revision
                .checked_add(1)
                .ok_or(EconomyError::MoneyOverflow)?;
        }
        candidate.validate()?;
        *self = candidate;
        Ok(result)
    }

    pub fn apply_plan(
        &mut self,
        plan: &EconomyPlan,
    ) -> Result<Vec<EconomyActionResult>, EconomyError> {
        validate_schema(plan.schema_version)?;
        if plan.actions.iter().any(|action| {
            matches!(
                action,
                EconomyAction::AuthorizeFacilityCapital { .. }
                    | EconomyAction::AuthorizeCoachEmployment { .. }
                    | EconomyAction::SettleCoachSeparation { .. }
                    | EconomyAction::AdoptAndSettleCoachSeparation { .. }
                    | EconomyAction::ChangeCoachEmployment { .. }
                    | EconomyAction::PayCoachContractSeason { .. }
                    | EconomyAction::AuthorizePortalOffer { .. }
                    | EconomyAction::SettlePortalOffer { .. }
            )
        }) {
            return Err(EconomyError::InvalidTransition(
                "external resource authorization and settlement must be standalone actions so their source revision and digest identify a persisted Economy authority"
                    .to_owned(),
            ));
        }
        let mut candidate = self.clone();
        let mut results = Vec::with_capacity(plan.actions.len());
        for action in plan.actions.iter().cloned() {
            results.push(candidate.apply_action_in_place(action)?);
        }
        if candidate.production_context.is_some() {
            candidate.revision = candidate
                .revision
                .checked_add(1)
                .ok_or(EconomyError::MoneyOverflow)?;
        }
        candidate.validate()?;
        *self = candidate;
        Ok(results)
    }

    /// Spendable collective funds and outstanding offers for the incoming class, in cents.
    pub fn recruiting_budget(&self, program_id: &str) -> Result<(Money, Money), EconomyError> {
        let incoming = self
            .current_season
            .checked_add(1)
            .ok_or(EconomyError::MoneyOverflow)?;
        let available = self
            .affordability(
                program_id,
                incoming,
                ResourceSource::Collective,
                BudgetPurpose::Acquisition,
                0,
            )?
            .available;
        Ok((
            available,
            self.recruiting_reserved(program_id, incoming, ResourceSource::Collective)?,
        ))
    }

    fn recruiting_reserved(
        &self,
        program_id: &str,
        season: Season,
        source: ResourceSource,
    ) -> Result<Money, EconomyError> {
        self.agreements
            .values()
            .filter(|offer| {
                offer.status == AgreementStatus::Offered && offer.program_id == program_id
            })
            .filter_map(|offer| {
                let year = usize::from(season.checked_sub(offer.start_season)?);
                match source {
                    ResourceSource::Institutional => offer.terms.institutional_annual.get(year),
                    ResourceSource::Collective => offer.terms.collective_annual.get(year),
                    ResourceSource::Operating => None,
                }
            })
            .try_fold(0, |total, amount| checked_add(total, *amount))
    }

    pub fn affordability(
        &self,
        program_id: &str,
        season: Season,
        source: ResourceSource,
        purpose: BudgetPurpose,
        requested: Money,
    ) -> Result<AffordabilityBreakdown, EconomyError> {
        if requested < 0 || source == ResourceSource::Operating {
            return Err(EconomyError::InvalidModel(
                "player compensation affordability requires a non-negative institutional or collective amount"
                    .to_owned(),
            ));
        }
        let program = self
            .programs
            .get(program_id)
            .ok_or_else(|| EconomyError::ProgramNotFound(program_id.to_owned()))?;
        let budget = program.budgets.get(&season).ok_or_else(|| {
            EconomyError::InvalidModel(format!(
                "program {program_id} has no compensation budget for {season}"
            ))
        })?;
        let allocation = match source {
            ResourceSource::Institutional => budget.institutional_allocation,
            ResourceSource::Collective => budget.collective_allocation,
            ResourceSource::Operating => unreachable!("checked above"),
        };
        let player_charged = program
            .cap_charges
            .iter()
            .filter(|charge| charge.season == season && charge.source == source)
            .try_fold(0, |total, charge| checked_add(total, charge.amount))?;
        let charged = checked_add(
            checked_add(
                player_charged,
                staff_finance_charged(program, season, source)?,
            )?,
            portal_offer_reserved_charged(
                program,
                season,
                source,
                self.rules.incoming_buyout_counts_against_institutional_cap,
            )?,
        )?;
        let charged = checked_add(
            charged,
            self.recruiting_reserved(program_id, season, source)?,
        )?;
        let protected_reserve = match purpose {
            BudgetPurpose::Acquisition => budget.retention_reserve.min(allocation),
            BudgetPurpose::Retention => budget.recruiting_reserve.min(allocation),
            BudgetPurpose::ExistingObligation => 0,
        };
        let available = allocation
            .checked_sub(charged)
            .and_then(|value| value.checked_sub(protected_reserve))
            .unwrap_or(i64::MIN)
            .max(0);
        Ok(AffordabilityBreakdown {
            program_id: program_id.to_owned(),
            season,
            source,
            allocation,
            charged,
            protected_reserve,
            available,
            requested,
            affordable: requested <= available,
        })
    }

    pub fn quote_buyout(
        &self,
        agreement_id: &str,
        completed_years: u8,
    ) -> Result<BuyoutQuote, EconomyError> {
        let agreement = self
            .agreements
            .get(agreement_id)
            .ok_or_else(|| EconomyError::AgreementNotFound(agreement_id.to_owned()))?;
        if usize::from(completed_years) > agreement.terms.term_years() {
            return Err(EconomyError::InvalidModel(
                "completed years exceed agreement term".to_owned(),
            ));
        }
        let remaining = agreement
            .terms
            .remaining_guarantee(usize::from(completed_years));
        let base_buyout = clause_buyout(&agreement.buyout, remaining)?;
        let coach_change_activated = agreement
            .history
            .iter()
            .any(|entry| entry.event == "coach-change-clause-activated");
        let (effective_buyout, clause_explanation) = if coach_change_activated {
            match &agreement.coach_change_clause {
                CoachChangeClause::EliminateIfNamedCoachLeaves { .. } => (
                    0,
                    "Named-coach departure eliminated the transfer buyout.".to_owned(),
                ),
                CoachChangeClause::SetPercentIfNamedCoachLeaves { basis_points, .. } => (
                    mul_basis_points(remaining, *basis_points)?,
                    format!(
                        "Named-coach departure changed the buyout to {basis_points} basis points of remaining guarantee."
                    ),
                ),
                CoachChangeClause::None => (
                    base_buyout,
                    "No coach-change adjustment applies.".to_owned(),
                ),
            }
        } else {
            (
                base_buyout,
                "The negotiated base buyout clause applies.".to_owned(),
            )
        };
        Ok(BuyoutQuote {
            agreement_id: agreement_id.to_owned(),
            completed_years,
            remaining_guaranteed_value: remaining,
            base_buyout,
            effective_buyout,
            clause_explanation,
        })
    }

    pub fn estimate_endorsement_opportunity(
        &self,
        program_id: &str,
        player_id: &str,
        marketability: &PlayerMarketability,
    ) -> Result<EndorsementOpportunityEstimate, EconomyError> {
        validate_marketability(marketability)?;
        let market = &self
            .programs
            .get(program_id)
            .ok_or_else(|| EconomyError::ProgramNotFound(program_id.to_owned()))?
            .endorsement_market;
        let factor_sum = [
            marketability.performance,
            marketability.projected_role,
            marketability.popularity,
            marketability.media_appeal,
            marketability.draft_attention,
            marketability.local_connection,
        ]
        .into_iter()
        .map(u32::from)
        .sum::<u32>();
        let factor_average = factor_sum / 6;
        let market_share_basis_points =
            u16::try_from(factor_average.saturating_mul(6).min(6_000)).unwrap_or(6_000);
        let conversion_basis_points = marketability.conversion_confidence.saturating_mul(10);
        let category_occupied = market
            .signed_deals
            .values()
            .filter(|deal| marketability.categories.contains(&deal.category))
            .try_fold(0, |total, deal| checked_add(total, deal.annual_value))?;
        let category_capacity = checked_mul_div(
            market.current_annual_potential,
            i128::try_from(marketability.categories.len())
                .map_err(|_| EconomyError::MoneyOverflow)?,
            3,
        )?
        .max(1);
        let saturation_basis_points = u16::try_from(
            (i128::from(category_occupied) * BASIS_POINTS / i128::from(category_capacity))
                .clamp(0, BASIS_POINTS),
        )
        .unwrap_or(10_000);
        let saturation_multiplier =
            10_000_u16.saturating_sub(saturation_basis_points.saturating_mul(8) / 10);
        let available = market.unused_opportunity();
        let before_saturation = mul_basis_points(
            mul_basis_points(available, market_share_basis_points)?,
            conversion_basis_points,
        )?;
        let estimate = mul_basis_points(before_saturation, saturation_multiplier)?;
        Ok(EndorsementOpportunityEstimate {
            player_id: player_id.to_owned(),
            program_id: program_id.to_owned(),
            available_opportunity: available,
            market_share_basis_points,
            conversion_basis_points,
            saturation_basis_points,
            estimated_annual_opportunity: estimate,
            explanations: vec![
                money_factor(
                    "available-opportunity",
                    available,
                    "Unsigned program-linked opportunity is finite and is not a cash balance.",
                ),
                money_factor(
                    "player-market-share",
                    before_saturation,
                    "Performance, role, popularity, appeal, draft attention, and local connection determine prospective share.",
                ),
                money_factor(
                    "market-saturation",
                    estimate.saturating_sub(before_saturation),
                    "Signed deals in overlapping sponsor categories reduce marginal opportunity.",
                ),
            ],
        })
    }

    fn apply_action_in_place(
        &mut self,
        action: EconomyAction,
    ) -> Result<EconomyActionResult, EconomyError> {
        match action {
            EconomyAction::AddProgram { program } => {
                self.add_program(program)?;
                Ok(EconomyActionResult::Applied)
            }
            EconomyAction::AdvanceSeason { season } => {
                self.advance_season(season)?;
                Ok(EconomyActionResult::Applied)
            }
            EconomyAction::ReserveRecruitingOffer { agreement } => {
                if self.current_season.checked_add(1) != Some(agreement.start_season)
                    || self.agreements.values().any(|existing| {
                        existing.status == AgreementStatus::Offered
                            && existing.player_id == agreement.player_id
                            && existing.program_id == agreement.program_id
                    })
                {
                    return Err(EconomyError::InvalidTransition(
                        "recruiting requires one pending offer per school for the incoming class"
                            .to_owned(),
                    ));
                }
                self.validate_new_agreement(&agreement, BudgetPurpose::Acquisition)?;
                // Offered terms reduce spendable funds, but only signing creates a liability.
                self.agreements.insert(agreement.id.clone(), agreement);
                Ok(EconomyActionResult::Applied)
            }
            EconomyAction::WithdrawRecruitingOffer {
                program_id,
                player_id,
            } => {
                let id = self
                    .agreements
                    .values()
                    .find(|agreement| {
                        agreement.status == AgreementStatus::Offered
                            && agreement.player_id == player_id
                            && agreement.program_id == program_id
                    })
                    .ok_or_else(|| {
                        EconomyError::InvalidTransition(
                            "no pending recruiting offer for this program and player".to_owned(),
                        )
                    })?
                    .id
                    .clone();
                self.agreements.remove(&id);
                Ok(EconomyActionResult::Applied)
            }
            EconomyAction::SignAgreement { agreement, purpose } => {
                self.sign_agreement(agreement, purpose)?;
                Ok(EconomyActionResult::Applied)
            }
            EconomyAction::PayAgreementYear {
                agreement_id,
                year_index,
            } => {
                self.pay_agreement_year(&agreement_id, year_index)?;
                Ok(EconomyActionResult::Applied)
            }
            EconomyAction::SignEndorsementDeal { program_id, deal } => {
                self.sign_endorsement_deal(&program_id, deal)?;
                Ok(EconomyActionResult::Applied)
            }
            EconomyAction::AdvanceEndorsementMarket {
                program_id,
                drivers,
            } => self
                .advance_endorsement_market(&program_id, drivers)
                .map(EconomyActionResult::MarketCheckpoint),
            EconomyAction::CompleteTransfer { request } => self
                .complete_transfer(request)
                .map(EconomyActionResult::Transfer),
            EconomyAction::CutPlayer { agreement_id } => self
                .cut_player(&agreement_id)
                .map(EconomyActionResult::ContractExit),
            EconomyAction::RecordCoachDeparture {
                program_id,
                coach_id,
            } => self
                .record_coach_departure(&program_id, &coach_id)
                .map(|signals| EconomyActionResult::CoachDeparture { signals }),
            EconomyAction::AuthorizeFacilityCapital { request } => self
                .authorize_facility_capital(request)
                .map(EconomyActionResult::FacilityCapitalAuthorization),
            EconomyAction::AuthorizeCoachEmployment { request } => self
                .authorize_coach_employment(request)
                .map(EconomyActionResult::CoachEmploymentAuthorization),
            EconomyAction::SettleCoachSeparation { request } => self
                .settle_coach_separation(request)
                .map(EconomyActionResult::CoachSeparationSettlement),
            EconomyAction::AdoptAndSettleCoachSeparation {
                employment_request,
                settlement_request,
            } => {
                if settlement_request.employment_source_quote_id
                    != employment_request.source_quote_id
                    || settlement_request.program_id != employment_request.program_id
                    || settlement_request.coach_id != employment_request.coach_id
                    || settlement_request.contract_id != employment_request.contract_id
                    || settlement_request.resource_source != employment_request.resource_source
                    || settlement_request.contract_start_season
                        != employment_request.contract_start_season
                    || settlement_request.term_years != employment_request.term_years
                    || settlement_request.annual_salary_quote
                        != employment_request.annual_salary_quote
                    || settlement_request.buyout_quote != employment_request.buyout_quote
                {
                    return Err(EconomyError::InvalidTransition(
                        "legacy coach adoption and separation terms must match exactly".to_owned(),
                    ));
                }
                self.authorize_coach_employment(employment_request)?;
                self.settle_coach_separation(settlement_request)
                    .map(EconomyActionResult::CoachSeparationSettlement)
            }
            EconomyAction::ChangeCoachEmployment {
                departure_program_id,
                departure_contract_id,
                departure_employment_source_quote_id,
                legacy_departure_request,
                destination_request,
            } => self
                .change_coach_employment(
                    &departure_program_id,
                    &departure_contract_id,
                    departure_employment_source_quote_id.as_deref(),
                    legacy_departure_request,
                    destination_request,
                )
                .map(EconomyActionResult::CoachEmploymentAuthorization),
            EconomyAction::PayCoachContractSeason { request } => self
                .pay_coach_contract_season(request)
                .map(EconomyActionResult::CoachEmploymentPayment),
            EconomyAction::AuthorizePortalOffer { request } => self
                .authorize_portal_offer(request)
                .map(EconomyActionResult::PortalOfferAuthorization),
            EconomyAction::SettlePortalOffer { request } => self
                .settle_portal_offer(request)
                .map(EconomyActionResult::PortalOfferSettlement),
        }
    }

    fn add_program(&mut self, program: ProgramFinance) -> Result<(), EconomyError> {
        validate_program(&program)?;
        if self.programs.contains_key(&program.program_id) {
            return Err(EconomyError::Duplicate {
                kind: "program",
                id: program.program_id,
            });
        }
        self.programs.insert(program.program_id.clone(), program);
        Ok(())
    }

    fn advance_season(&mut self, season: Season) -> Result<(), EconomyError> {
        let expected = self
            .current_season
            .checked_add(1)
            .ok_or(EconomyError::MoneyOverflow)?;
        if season != expected {
            return Err(EconomyError::InvalidTransition(format!(
                "economy season must advance exactly once from {} to {expected}, received {season}",
                self.current_season
            )));
        }
        if let Some(program) = self
            .programs
            .values()
            .find(|program| !program.budgets.contains_key(&season))
        {
            return Err(EconomyError::InvalidTransition(format!(
                "program {} has no approved budget for season {season}",
                program.program_id
            )));
        }
        self.current_season = season;
        expire_portal_offer_authorizations(self, season)?;
        Ok(())
    }

    fn validate_new_agreement(
        &self,
        agreement: &PlayerCompensationAgreement,
        purpose: BudgetPurpose,
    ) -> Result<(), EconomyError> {
        validate_agreement(agreement)?;
        if self.agreements.contains_key(&agreement.id) {
            return Err(EconomyError::Duplicate {
                kind: "agreement",
                id: agreement.id.clone(),
            });
        }
        if agreement.status != AgreementStatus::Offered {
            return Err(EconomyError::InvalidTransition(
                "only an offered agreement can be signed".to_owned(),
            ));
        }
        if self.agreements.values().any(|existing| {
            existing.player_id == agreement.player_id
                && matches!(
                    existing.status,
                    AgreementStatus::Active | AgreementStatus::Released
                )
        }) {
            return Err(EconomyError::InvalidTransition(format!(
                "player {} already has an active guaranteed obligation",
                agreement.player_id
            )));
        }
        if !self.programs.contains_key(&agreement.program_id) {
            return Err(EconomyError::ProgramNotFound(agreement.program_id.clone()));
        }
        for year_index in 0..agreement.terms.term_years() {
            let season = agreement
                .start_season
                .checked_add(u16::try_from(year_index).map_err(|_| EconomyError::MoneyOverflow)?)
                .ok_or(EconomyError::MoneyOverflow)?;
            for (source, amount) in [
                (
                    ResourceSource::Institutional,
                    agreement.terms.institutional_annual[year_index],
                ),
                (
                    ResourceSource::Collective,
                    agreement.terms.collective_annual[year_index],
                ),
            ] {
                self.require_affordable(&agreement.program_id, season, source, purpose, amount)?;
            }
        }

        Ok(())
    }

    fn sign_agreement(
        &mut self,
        mut agreement: PlayerCompensationAgreement,
        purpose: BudgetPurpose,
    ) -> Result<(), EconomyError> {
        self.validate_new_agreement(&agreement, purpose)?;
        let institutional_total =
            checked_sum(agreement.terms.institutional_annual.iter().copied())?;
        let collective_total = checked_sum(agreement.terms.collective_annual.iter().copied())?;
        let total = checked_add(institutional_total, collective_total)?;
        let program = self
            .programs
            .get_mut(&agreement.program_id)
            .expect("program checked above");
        if total > 0 {
            let mut postings = vec![Posting {
                account_id: GUARANTEE_EXPENSE.to_owned(),
                side: PostingSide::Debit,
                amount: total,
            }];
            for (source, amount) in [
                (ResourceSource::Institutional, institutional_total),
                (ResourceSource::Collective, collective_total),
            ] {
                if amount > 0 {
                    postings.push(Posting {
                        account_id: liability_account(source)?.to_owned(),
                        side: PostingSide::Credit,
                        amount,
                    });
                }
            }
            program.ledger.post(JournalEntry {
                id: format!("agreement-sign:{}", agreement.id),
                event_key: format!("agreement-sign:{}", agreement.id),
                season: agreement.start_season,
                narrative: format!(
                    "Guaranteed agreement {} recognized as a liability.",
                    agreement.id
                ),
                postings,
            })?;
        }
        for year_index in 0..agreement.terms.term_years() {
            let season = agreement
                .start_season
                .checked_add(u16::try_from(year_index).map_err(|_| EconomyError::MoneyOverflow)?)
                .ok_or(EconomyError::MoneyOverflow)?;
            for (source, amount) in [
                (
                    ResourceSource::Institutional,
                    agreement.terms.institutional_annual[year_index],
                ),
                (
                    ResourceSource::Collective,
                    agreement.terms.collective_annual[year_index],
                ),
            ] {
                if amount > 0 {
                    program.cap_charges.push(CapCharge {
                        id: format!(
                            "agreement:{}:{year_index}:{}",
                            agreement.id,
                            source_label(source)
                        ),
                        season,
                        source,
                        amount,
                        kind: CapChargeKind::AgreementGuarantee,
                        agreement_id: Some(agreement.id.clone()),
                        locked: true,
                        explanation:
                            "Guaranteed annual amount consumes source-specific flexibility."
                                .to_owned(),
                    });
                }
            }
        }
        agreement.status = AgreementStatus::Active;
        agreement.history.push(ContractHistoryEntry {
            sequence: next_history_sequence(&agreement),
            season: agreement.start_season,
            event: "agreement-signed".to_owned(),
            amount: total,
            explanation:
                "Institutional and collective guarantees were recorded as separate obligations."
                    .to_owned(),
        });
        self.agreements.insert(agreement.id.clone(), agreement);
        Ok(())
    }

    fn pay_agreement_year(
        &mut self,
        agreement_id: &str,
        year_index: u8,
    ) -> Result<(), EconomyError> {
        let agreement = self
            .agreements
            .get(agreement_id)
            .ok_or_else(|| EconomyError::AgreementNotFound(agreement_id.to_owned()))?;
        if agreement.status != AgreementStatus::Active
            || usize::from(year_index) >= agreement.terms.term_years()
        {
            return Err(EconomyError::InvalidTransition(
                "payment requires an active agreement year inside the term".to_owned(),
            ));
        }
        if agreement.paid_year_indices.contains(&year_index) {
            return Err(EconomyError::DuplicateJournalEvent(format!(
                "agreement-pay:{agreement_id}:{year_index}"
            )));
        }
        let program_id = agreement.program_id.clone();
        let season = agreement
            .start_season
            .checked_add(u16::from(year_index))
            .ok_or(EconomyError::MoneyOverflow)?;
        let amounts = [
            (
                ResourceSource::Institutional,
                agreement.terms.institutional_annual[usize::from(year_index)],
            ),
            (
                ResourceSource::Collective,
                agreement.terms.collective_annual[usize::from(year_index)],
            ),
        ];
        for (source, amount) in amounts {
            self.require_cash(&program_id, source, amount)?;
        }
        let total = checked_sum(amounts.into_iter().map(|(_, amount)| amount))?;
        let program = self
            .programs
            .get_mut(&program_id)
            .expect("program belongs to validated agreement");
        if total > 0 {
            let mut postings = Vec::new();
            for (source, amount) in amounts {
                if amount > 0 {
                    postings.extend([
                        Posting {
                            account_id: liability_account(source)?.to_owned(),
                            side: PostingSide::Debit,
                            amount,
                        },
                        Posting {
                            account_id: cash_account(source)?.to_owned(),
                            side: PostingSide::Credit,
                            amount,
                        },
                    ]);
                }
            }
            program.ledger.post(JournalEntry {
                id: format!("agreement-pay:{agreement_id}:{year_index}"),
                event_key: format!("agreement-pay:{agreement_id}:{year_index}"),
                season,
                narrative: format!(
                    "Agreement {agreement_id} year {year_index} guarantee paid by source."
                ),
                postings,
            })?;
        }
        let agreement = self
            .agreements
            .get_mut(agreement_id)
            .expect("agreement checked above");
        agreement.paid_year_indices.insert(year_index);
        agreement.history.push(ContractHistoryEntry {
            sequence: next_history_sequence(agreement),
            season,
            event: "guarantee-paid".to_owned(),
            amount: total,
            explanation: format!("Guaranteed year {year_index} was paid exactly once."),
        });
        if agreement.paid_year_indices.len() == agreement.terms.term_years() {
            agreement.status = AgreementStatus::Completed;
        }
        Ok(())
    }

    fn sign_endorsement_deal(
        &mut self,
        program_id: &str,
        deal: EndorsementDeal,
    ) -> Result<(), EconomyError> {
        validate_deal(&deal)?;
        let program = self
            .programs
            .get_mut(program_id)
            .ok_or_else(|| EconomyError::ProgramNotFound(program_id.to_owned()))?;
        if program
            .endorsement_market
            .signed_deals
            .contains_key(&deal.id)
        {
            return Err(EconomyError::Duplicate {
                kind: "endorsement deal",
                id: deal.id,
            });
        }
        program
            .endorsement_market
            .signed_deals
            .insert(deal.id.clone(), deal);
        Ok(())
    }

    fn advance_endorsement_market(
        &mut self,
        program_id: &str,
        drivers: EndorsementDrivers,
    ) -> Result<EndorsementMarketCheckpoint, EconomyError> {
        validate_drivers(&drivers)?;
        let program = self
            .programs
            .get_mut(program_id)
            .ok_or_else(|| EconomyError::ProgramNotFound(program_id.to_owned()))?;
        let market = &mut program.endorsement_market;
        let base = market.base_annual_potential;
        let mut contributions = Vec::new();
        for (factor, score, weight_bps, explanation) in [
            (
                "fan-engagement",
                drivers.fan_engagement,
                1_500,
                "Fan engagement changes local and regional sponsor demand.",
            ),
            (
                "exposure",
                drivers.exposure,
                2_000,
                "National broadcasts and visibility expand opportunity.",
            ),
            (
                "recent-success",
                drivers.recent_success,
                2_000,
                "Recent winning changes current relevance without rewriting historical prestige.",
            ),
            (
                "marketing",
                drivers.marketing_quality,
                1_000,
                "Marketing quality improves deal conversion and reach.",
            ),
            (
                "reputation",
                drivers.reputation,
                1_500,
                "Program reputation changes sponsor confidence.",
            ),
        ] {
            let centered = i32::from(score) - 500;
            let amount = checked_mul_div(
                base,
                i128::from(centered) * i128::from(weight_bps),
                500 * BASIS_POINTS,
            )?;
            contributions.push(money_factor(factor, amount, explanation));
        }
        let star_amount = checked_mul_div(
            base,
            i128::from(drivers.star_power) * 2_500,
            1_000 * BASIS_POINTS,
        )?;
        contributions.push(money_factor(
            "star-power",
            star_amount,
            "Player star emergence creates incremental program-linked demand.",
        ));
        let occupied = market.signed_occupied();
        let saturation_penalty = mul_basis_points(occupied, 1_000)?;
        contributions.push(money_factor(
            "signed-market-saturation",
            -saturation_penalty,
            "Existing signed deals occupy finite sponsor demand but are not reduced.",
        ));
        let target = contributions
            .iter()
            .try_fold(base, |total, item| checked_add(total, item.amount))?
            .max(0);
        let previous = market.current_annual_potential;
        let gap = target
            .checked_sub(previous)
            .ok_or(EconomyError::MoneyOverflow)?;
        let maximum_step = (base / 20).max(1);
        let desired_step = gap / 4;
        let step = if gap > 0 {
            desired_step.max(1).min(maximum_step)
        } else if gap < 0 {
            desired_step.min(-1).max(-maximum_step)
        } else {
            0
        };
        let resulting = checked_add(previous, step)?.max(0);
        market.current_annual_potential = resulting;
        market.drivers = drivers;
        let unused = resulting.saturating_sub(occupied).max(0);
        let checkpoint = EndorsementMarketCheckpoint {
            sequence: u32::try_from(market.history.len())
                .map_err(|_| EconomyError::MoneyOverflow)?,
            previous_potential: previous,
            target_potential: target,
            resulting_potential: resulting,
            occupied_signed_deals: occupied,
            unused_opportunity: unused,
            contributions,
        };
        market.history.push(checkpoint.clone());
        Ok(checkpoint)
    }

    fn complete_transfer(
        &mut self,
        request: TransferRequest,
    ) -> Result<TransferOutcome, EconomyError> {
        if matches!(request.payer_source, ResourceSource::Operating)
            || matches!(request.recipient_source, ResourceSource::Operating)
        {
            return Err(EconomyError::InvalidModel(
                "player buyouts require institutional or collective resources".to_owned(),
            ));
        }
        let old = self
            .agreements
            .get(&request.old_agreement_id)
            .ok_or_else(|| EconomyError::AgreementNotFound(request.old_agreement_id.clone()))?;
        if old.status != AgreementStatus::Active {
            return Err(EconomyError::InvalidTransition(
                "only an active agreement can transfer".to_owned(),
            ));
        }
        for year in 0..request.completed_years {
            if !old.paid_year_indices.contains(&year) {
                return Err(EconomyError::InvalidTransition(format!(
                    "completed agreement year {year} must be paid before transfer"
                )));
            }
        }
        if request.new_agreement.player_id != old.player_id
            || request.new_agreement.program_id == old.program_id
            || request.new_agreement.id == old.id
        {
            return Err(EconomyError::InvalidTransition(
                "transfer requires a separate agreement for the same player at a new program"
                    .to_owned(),
            ));
        }
        let old_program_id = old.program_id.clone();
        let new_program_id = request.new_agreement.program_id.clone();
        let old_player_id = old.player_id.clone();
        let quote = self.quote_buyout(&request.old_agreement_id, request.completed_years)?;
        let buyout = quote.effective_buyout;
        self.require_cash(&new_program_id, request.payer_source, buyout)?;
        if request.payer_source == ResourceSource::Collective
            || self.rules.incoming_buyout_counts_against_institutional_cap
        {
            self.require_affordable(
                &new_program_id,
                self.current_season,
                request.payer_source,
                BudgetPurpose::Acquisition,
                buyout,
            )?;
        }

        let old_institutional_remaining =
            unpaid_source_after(&old.terms.institutional_annual, request.completed_years);
        let old_collective_remaining =
            unpaid_source_after(&old.terms.collective_annual, request.completed_years);
        let liability_suspended =
            checked_add(old_institutional_remaining, old_collective_remaining)?;

        {
            let new_program = self
                .programs
                .get_mut(&new_program_id)
                .ok_or_else(|| EconomyError::ProgramNotFound(new_program_id.clone()))?;
            if buyout > 0 {
                new_program.ledger.post(JournalEntry {
                    id: format!("buyout-paid:{}", request.old_agreement_id),
                    event_key: format!("buyout-paid:{}", request.old_agreement_id),
                    season: self.current_season,
                    narrative: format!(
                        "Transfer buyout paid for player {old_player_id}; new agreement remains separate."
                    ),
                    postings: vec![
                        Posting {
                            account_id: BUYOUT_EXPENSE.to_owned(),
                            side: PostingSide::Debit,
                            amount: buyout,
                        },
                        Posting {
                            account_id: cash_account(request.payer_source)?.to_owned(),
                            side: PostingSide::Credit,
                            amount: buyout,
                        },
                    ],
                })?;
                if request.payer_source == ResourceSource::Collective
                    || self.rules.incoming_buyout_counts_against_institutional_cap
                {
                    new_program.cap_charges.push(CapCharge {
                        id: format!("incoming-buyout:{}", request.old_agreement_id),
                        season: self.current_season,
                        source: request.payer_source,
                        amount: buyout,
                        kind: CapChargeKind::IncomingBuyout,
                        agreement_id: Some(request.new_agreement.id.clone()),
                        locked: true,
                        explanation:
                            "Incoming buyout consumes acquiring-program flexibility under the active ruleset."
                                .to_owned(),
                    });
                }
            }
        }
        {
            let old_program = self
                .programs
                .get_mut(&old_program_id)
                .expect("old agreement belongs to validated program");
            if buyout > 0 {
                old_program.ledger.post(JournalEntry {
                    id: format!("buyout-received:{}", request.old_agreement_id),
                    event_key: format!("buyout-received:{}", request.old_agreement_id),
                    season: self.current_season,
                    narrative: format!(
                        "Transfer buyout received for player {old_player_id}; cap charges remain locked."
                    ),
                    postings: vec![
                        Posting {
                            account_id: cash_account(request.recipient_source)?.to_owned(),
                            side: PostingSide::Debit,
                            amount: buyout,
                        },
                        Posting {
                            account_id: BUYOUT_INCOME.to_owned(),
                            side: PostingSide::Credit,
                            amount: buyout,
                        },
                    ],
                })?;
            }
            if liability_suspended > 0 {
                let mut postings = Vec::new();
                for (source, amount) in [
                    (ResourceSource::Institutional, old_institutional_remaining),
                    (ResourceSource::Collective, old_collective_remaining),
                ] {
                    if amount > 0 {
                        postings.push(Posting {
                            account_id: liability_account(source)?.to_owned(),
                            side: PostingSide::Debit,
                            amount,
                        });
                    }
                }
                postings.push(Posting {
                    account_id: GUARANTEE_EXPENSE.to_owned(),
                    side: PostingSide::Credit,
                    amount: liability_suspended,
                });
                old_program.ledger.post(JournalEntry {
                    id: format!("transfer-liability:{}", request.old_agreement_id),
                    event_key: format!("transfer-liability:{}", request.old_agreement_id),
                    season: self.current_season,
                    narrative:
                        "Future old-program guarantee liability suspended by completed transfer."
                            .to_owned(),
                    postings,
                })?;
            }
        }
        {
            let old_agreement = self
                .agreements
                .get_mut(&request.old_agreement_id)
                .expect("old agreement checked above");
            old_agreement.status = AgreementStatus::Transferred;
            old_agreement.liability_suspended_on_transfer = liability_suspended;
            old_agreement.history.push(ContractHistoryEntry {
                sequence: next_history_sequence(old_agreement),
                season: self.current_season,
                event: "player-transferred".to_owned(),
                amount: buyout,
                explanation: format!(
                    "Remaining guarantee {}, buyout {}, and suspended liability {} were recorded separately.",
                    quote.remaining_guaranteed_value, buyout, liability_suspended
                ),
            });
        }
        let new_agreement_id = request.new_agreement.id.clone();
        let new_guarantee = request.new_agreement.terms.total_guarantee();
        self.sign_agreement(request.new_agreement, BudgetPurpose::Acquisition)?;
        Ok(TransferOutcome {
            old_agreement_id: request.old_agreement_id,
            new_agreement_id,
            remaining_old_guarantee: quote.remaining_guaranteed_value,
            required_buyout: buyout,
            old_liability_suspended: liability_suspended,
            old_program_cap_restored: 0,
            new_guarantee,
            explanations: vec![
                money_factor(
                    "remaining-old-guarantee",
                    quote.remaining_guaranteed_value,
                    "Remaining institutional and collective guarantee determines the base clause.",
                ),
                money_factor("required-buyout", buyout, &quote.clause_explanation),
                money_factor(
                    "new-agreement",
                    new_guarantee,
                    "The acquiring program's new agreement is a separate obligation.",
                ),
                money_factor(
                    "old-cap-restoration",
                    0,
                    "Buyout cash received does not silently restore institutional cap room.",
                ),
            ],
        })
    }

    fn cut_player(&mut self, agreement_id: &str) -> Result<ContractExitOutcome, EconomyError> {
        let agreement = self
            .agreements
            .get_mut(agreement_id)
            .ok_or_else(|| EconomyError::AgreementNotFound(agreement_id.to_owned()))?;
        if agreement.status != AgreementStatus::Active {
            return Err(EconomyError::InvalidTransition(
                "only an active agreement can release a player".to_owned(),
            ));
        }
        let remaining = remaining_unpaid(agreement)?;
        agreement.status = AgreementStatus::Released;
        agreement.history.push(ContractHistoryEntry {
            sequence: next_history_sequence(agreement),
            season: self.current_season,
            event: "player-cut-guarantee-remains".to_owned(),
            amount: remaining,
            explanation:
                "Program release creates no player-owed transfer buyout and leaves guarantees owed."
                    .to_owned(),
        });
        Ok(ContractExitOutcome {
            agreement_id: agreement_id.to_owned(),
            player_owed_buyout: 0,
            remaining_program_liability: remaining,
            flexibility_restored: 0,
            explanations: vec![
                money_factor(
                    "player-owed-buyout",
                    0,
                    "A program cut is not a player transfer and creates no player-owed buyout.",
                ),
                money_factor(
                    "remaining-guarantee",
                    remaining,
                    "The guaranteed agreement remains a program liability.",
                ),
                money_factor(
                    "restored-flexibility",
                    0,
                    "Release does not silently remove guaranteed cap charges.",
                ),
            ],
        })
    }

    fn record_coach_departure(
        &mut self,
        program_id: &str,
        coach_id: &str,
    ) -> Result<Vec<TransferRiskSignal>, EconomyError> {
        if !self.programs.contains_key(program_id) {
            return Err(EconomyError::ProgramNotFound(program_id.to_owned()));
        }
        let agreement_ids = self
            .agreements
            .values()
            .filter(|agreement| {
                agreement.program_id == program_id
                    && agreement.status == AgreementStatus::Active
                    && coach_clause_matches(&agreement.coach_change_clause, coach_id)
                    && !agreement
                        .history
                        .iter()
                        .any(|entry| entry.event == "coach-change-clause-activated")
            })
            .map(|agreement| agreement.id.clone())
            .collect::<Vec<_>>();
        let mut signals = Vec::with_capacity(agreement_ids.len());
        for agreement_id in agreement_ids {
            let agreement = self
                .agreements
                .get_mut(&agreement_id)
                .expect("agreement id collected above");
            agreement.history.push(ContractHistoryEntry {
                sequence: next_history_sequence(agreement),
                season: self.current_season,
                event: "coach-change-clause-activated".to_owned(),
                amount: 0,
                explanation: format!(
                    "Named head coach {coach_id} departed; negotiated buyout protection activated."
                ),
            });
            let signal = TransferRiskSignal {
                player_id: agreement.player_id.clone(),
                agreement_id: agreement.id.clone(),
                factor: "named-coach-departure".to_owned(),
                contribution: 700,
                explanation:
                    "Named-coach departure weakens relationship continuity and improves transfer mobility."
                        .to_owned(),
            };
            self.programs
                .get_mut(program_id)
                .expect("program checked above")
                .transfer_risk_signals
                .push(signal.clone());
            signals.push(signal);
        }
        Ok(signals)
    }

    fn authorize_facility_capital(
        &mut self,
        request: FacilityCapitalAuthorizationRequest,
    ) -> Result<FacilityCapitalAuthorizationReceipt, EconomyError> {
        validate_facility_capital_request(&request)?;
        if resource_quote_identity_is_claimed(self, &request.source_quote_id) {
            return Err(EconomyError::DuplicateJournalEvent(format!(
                "{FACILITY_CAPITAL_EVENT_PREFIX}{}",
                request.source_quote_id
            )));
        }
        let source_revision = self.revision;
        let source_state_digest = self.authoritative_digest()?;
        self.require_cash(&request.program_id, request.resource_source, request.amount)?;
        let mut receipt = FacilityCapitalAuthorizationReceipt {
            schema_version: ECONOMY_SCHEMA_VERSION,
            source_quote_id: request.source_quote_id,
            source_revision,
            source_state_digest,
            payload_hash: String::new(),
            amount: request.amount,
            purpose: request.purpose,
            valid_through_day: request.valid_through_day,
            program_id: request.program_id,
            resource_source: request.resource_source,
            season: self.current_season,
            authorization_digest: String::new(),
        };
        receipt.payload_hash = facility_capital_quote_payload_hash(&receipt);
        receipt.authorization_digest = facility_capital_authorization_digest(&receipt);
        let event_key =
            facility_authorization_event_key(&receipt.source_quote_id, &receipt.purpose)?;
        let expense_account = facility_expense_account(&receipt.purpose)?;
        let program = self
            .programs
            .get_mut(&receipt.program_id)
            .expect("facility authorization program checked above");
        program
            .ledger
            .accounts
            .entry(expense_account.to_owned())
            .or_insert_with(|| {
                ledger_account(
                    expense_account,
                    if receipt.purpose == FACILITY_CAPITAL_PURPOSE {
                        "Authorized facility capital"
                    } else {
                        "Authorized facility maintenance"
                    },
                    AccountClass::Expense,
                    None,
                )
            });
        program.ledger.post(JournalEntry {
            id: event_key.clone(),
            event_key,
            season: receipt.season,
            narrative: format!(
                "Facility {} authorization {} spent {} cents from the exact {} cash source.",
                if receipt.purpose == FACILITY_CAPITAL_PURPOSE {
                    "capital"
                } else {
                    "maintenance"
                },
                receipt.source_quote_id,
                receipt.amount,
                source_label(receipt.resource_source)
            ),
            postings: vec![
                Posting {
                    account_id: expense_account.to_owned(),
                    side: PostingSide::Debit,
                    amount: receipt.amount,
                },
                Posting {
                    account_id: cash_account(receipt.resource_source)?.to_owned(),
                    side: PostingSide::Credit,
                    amount: receipt.amount,
                },
            ],
        })?;
        program
            .facility_capital_authorizations
            .insert(receipt.source_quote_id.clone(), receipt.clone());
        Ok(receipt)
    }

    fn authorize_coach_employment(
        &mut self,
        request: CoachEmploymentAuthorizationRequest,
    ) -> Result<CoachEmploymentAuthorizationReceipt, EconomyError> {
        validate_coach_employment_request(&request)?;
        if request.contract_start_season != self.current_season {
            return Err(EconomyError::InvalidTransition(
                "coach employment must be authorized in its exact contract start season".to_owned(),
            ));
        }
        if request.authorization_day > request.valid_through_day {
            return Err(EconomyError::InvalidTransition(
                "coach employment authorization is expired".to_owned(),
            ));
        }
        if resource_quote_identity_is_claimed(self, &request.source_quote_id) {
            return Err(EconomyError::DuplicateJournalEvent(
                coach_employment_event_key(&request.source_quote_id),
            ));
        }
        if self.programs.values().any(|program| {
            program
                .coach_employment_authorizations
                .values()
                .any(|receipt| receipt.contract_id == request.contract_id)
        }) {
            return Err(EconomyError::Duplicate {
                kind: "coach contract authorization",
                id: request.contract_id,
            });
        }
        let source_revision = self.revision;
        let source_state_digest = self.authoritative_digest()?;
        self.require_affordable(
            &request.program_id,
            self.current_season,
            request.resource_source,
            BudgetPurpose::ExistingObligation,
            request.annual_salary_quote,
        )?;
        self.require_cash(
            &request.program_id,
            request.resource_source,
            request.annual_salary_quote,
        )?;
        let mut receipt = CoachEmploymentAuthorizationReceipt {
            schema_version: ECONOMY_SCHEMA_VERSION,
            source_quote_id: request.source_quote_id,
            source_revision,
            source_state_digest,
            payload_hash: String::new(),
            amount: request.annual_salary_quote,
            purpose: request.purpose,
            valid_through_day: request.valid_through_day,
            program_id: request.program_id,
            coach_id: request.coach_id,
            contract_id: request.contract_id,
            resource_source: request.resource_source,
            season: self.current_season,
            authorization_day: request.authorization_day,
            contract_start_season: request.contract_start_season,
            term_years: request.term_years,
            annual_salary_quote: request.annual_salary_quote,
            buyout_quote: request.buyout_quote,
            paid_seasons: BTreeSet::from([request.contract_start_season]),
            status: if request.term_years == 1 {
                CoachEmploymentStatus::Completed
            } else {
                CoachEmploymentStatus::Active
            },
            authorization_digest: String::new(),
        };
        receipt.payload_hash = coach_employment_quote_payload_hash(&receipt);
        receipt.authorization_digest = coach_employment_authorization_digest(&receipt);
        let event_key = coach_employment_event_key(&receipt.source_quote_id);
        let program = self
            .programs
            .get_mut(&receipt.program_id)
            .expect("coach employment program checked above");
        program
            .ledger
            .accounts
            .entry(COACH_EMPLOYMENT_EXPENSE.to_owned())
            .or_insert_with(|| {
                ledger_account(
                    COACH_EMPLOYMENT_EXPENSE,
                    "Coach employment compensation",
                    AccountClass::Expense,
                    None,
                )
            });
        program.ledger.post(JournalEntry {
            id: event_key.clone(),
            event_key,
            season: receipt.season,
            narrative: coach_employment_narrative(&receipt),
            postings: vec![
                Posting {
                    account_id: COACH_EMPLOYMENT_EXPENSE.to_owned(),
                    side: PostingSide::Debit,
                    amount: receipt.amount,
                },
                Posting {
                    account_id: cash_account(receipt.resource_source)?.to_owned(),
                    side: PostingSide::Credit,
                    amount: receipt.amount,
                },
            ],
        })?;
        program
            .coach_employment_authorizations
            .insert(receipt.source_quote_id.clone(), receipt.clone());
        Ok(receipt)
    }

    fn change_coach_employment(
        &mut self,
        departure_program_id: &str,
        departure_contract_id: &str,
        departure_employment_source_quote_id: Option<&str>,
        legacy_departure_request: Option<CoachEmploymentAuthorizationRequest>,
        destination_request: CoachEmploymentAuthorizationRequest,
    ) -> Result<CoachEmploymentAuthorizationReceipt, EconomyError> {
        if !valid_external_id(departure_program_id)
            || !valid_external_id(departure_contract_id)
            || departure_program_id == destination_request.program_id
            || self
                .production_context
                .as_ref()
                .is_none_or(|context| context.user_program_id.as_str() != departure_program_id)
        {
            return Err(EconomyError::InvalidTransition(
                "coach career employment change must depart the controlled program for a different institution"
                    .to_owned(),
            ));
        }
        let active_match = self
            .programs
            .get(departure_program_id)
            .ok_or_else(|| EconomyError::ProgramNotFound(departure_program_id.to_owned()))?
            .coach_employment_authorizations
            .iter()
            .find(|(_, receipt)| {
                receipt.coach_id == destination_request.coach_id
                    && receipt.contract_id == departure_contract_id
                    && receipt.status == CoachEmploymentStatus::Active
            })
            .map(|(source_quote_id, _)| source_quote_id.clone());
        match (departure_employment_source_quote_id, active_match) {
            (Some(expected), Some(actual))
                if expected == actual && legacy_departure_request.is_none() =>
            {
                self.programs
                    .get_mut(departure_program_id)
                    .expect("departure program checked above")
                    .coach_employment_authorizations
                    .get_mut(expected)
                    .expect("active departure employment checked above")
                    .status = CoachEmploymentStatus::Departed;
            }
            (None, None) => {
                let legacy_request = legacy_departure_request.ok_or_else(|| {
                    EconomyError::InvalidTransition(
                        "legacy coach departure requires an exact employment adoption request"
                            .to_owned(),
                    )
                })?;
                if legacy_request.program_id != departure_program_id
                    || legacy_request.contract_id != departure_contract_id
                    || legacy_request.coach_id != destination_request.coach_id
                {
                    return Err(EconomyError::InvalidTransition(
                        "legacy coach departure adoption does not match the departing employment"
                            .to_owned(),
                    ));
                }
                let legacy_authorization = self.authorize_coach_employment(legacy_request)?;
                self.programs
                    .get_mut(departure_program_id)
                    .expect("departure program checked above")
                    .coach_employment_authorizations
                    .get_mut(&legacy_authorization.source_quote_id)
                    .expect("legacy departure authorization was just inserted")
                    .status = CoachEmploymentStatus::Departed;
            }
            _ => {
                return Err(EconomyError::InvalidTransition(
                    "coach career departure does not match its active Economy employment authorization"
                        .to_owned(),
                ));
            }
        }
        let destination_program_id = destination_request.program_id.clone();
        let authorization = self.authorize_coach_employment(destination_request)?;
        let destination_program_id = ProgramId::new(destination_program_id)
            .map_err(|error| EconomyError::InvalidModel(error.to_string()))?;
        self.production_context
            .as_mut()
            .expect("production context checked above")
            .user_program_id = destination_program_id;
        Ok(authorization)
    }

    fn settle_coach_separation(
        &mut self,
        request: CoachSeparationSettlementRequest,
    ) -> Result<CoachSeparationSettlementReceipt, EconomyError> {
        validate_coach_separation_request(&request)?;
        let contract_end_season = request
            .contract_start_season
            .checked_add(u16::from(request.term_years))
            .ok_or(EconomyError::MoneyOverflow)?;
        if request.settlement_day > request.valid_through_day
            || self.current_season < request.contract_start_season
            || self.current_season >= contract_end_season
        {
            return Err(EconomyError::InvalidTransition(
                "coach separation must settle before quote expiry and within the contract term"
                    .to_owned(),
            ));
        }
        if resource_quote_identity_is_claimed(self, &request.source_quote_id) {
            return Err(EconomyError::DuplicateJournalEvent(
                coach_separation_event_key(&request.settlement_event_id),
            ));
        }
        if financial_event_identity_is_claimed(self, &request.settlement_event_id) {
            return Err(EconomyError::DuplicateJournalEvent(
                coach_separation_event_key(&request.settlement_event_id),
            ));
        }
        if self.programs.values().any(|program| {
            program
                .coach_separation_settlements
                .values()
                .any(|receipt| receipt.contract_id == request.contract_id)
        }) {
            return Err(EconomyError::Duplicate {
                kind: "coach separation settlement",
                id: request.contract_id,
            });
        }
        let employment = self
            .programs
            .get(&request.program_id)
            .ok_or_else(|| EconomyError::ProgramNotFound(request.program_id.clone()))?
            .coach_employment_authorizations
            .get(&request.employment_source_quote_id)
            .ok_or_else(|| {
                EconomyError::InvalidTransition(
                    "coach separation lacks its authenticated employment authorization".to_owned(),
                )
            })?;
        if employment.program_id != request.program_id
            || employment.coach_id != request.coach_id
            || employment.contract_id != request.contract_id
            || employment.resource_source != request.resource_source
            || employment.contract_start_season != request.contract_start_season
            || employment.term_years != request.term_years
            || employment.annual_salary_quote != request.annual_salary_quote
            || employment.buyout_quote != request.buyout_quote
            || employment.status != CoachEmploymentStatus::Active
        {
            return Err(EconomyError::InvalidTransition(
                "coach separation terms do not match the authenticated employment contract"
                    .to_owned(),
            ));
        }
        let source_revision = self.revision;
        let source_state_digest = self.authoritative_digest()?;
        self.require_affordable(
            &request.program_id,
            self.current_season,
            request.resource_source,
            BudgetPurpose::ExistingObligation,
            request.buyout_quote,
        )?;
        self.require_cash(
            &request.program_id,
            request.resource_source,
            request.buyout_quote,
        )?;
        let mut receipt = CoachSeparationSettlementReceipt {
            schema_version: ECONOMY_SCHEMA_VERSION,
            source_quote_id: request.source_quote_id,
            source_revision,
            source_state_digest,
            payload_hash: String::new(),
            amount: request.buyout_quote,
            purpose: request.purpose,
            valid_through_day: request.valid_through_day,
            settlement_event_id: request.settlement_event_id,
            employment_source_quote_id: request.employment_source_quote_id,
            program_id: request.program_id,
            coach_id: request.coach_id,
            contract_id: request.contract_id,
            resource_source: request.resource_source,
            season: self.current_season,
            settlement_day: request.settlement_day,
            contract_start_season: request.contract_start_season,
            term_years: request.term_years,
            annual_salary_quote: request.annual_salary_quote,
            buyout_quote: request.buyout_quote,
            settlement_digest: String::new(),
        };
        receipt.payload_hash = coach_separation_quote_payload_hash(&receipt);
        receipt.settlement_digest = coach_separation_settlement_digest(&receipt);
        let event_key = coach_separation_event_key(&receipt.settlement_event_id);
        let program = self
            .programs
            .get_mut(&receipt.program_id)
            .expect("coach separation program checked above");
        if receipt.amount > 0 {
            program
                .ledger
                .accounts
                .entry(COACH_SEPARATION_EXPENSE.to_owned())
                .or_insert_with(|| {
                    ledger_account(
                        COACH_SEPARATION_EXPENSE,
                        "Coach separation buyouts",
                        AccountClass::Expense,
                        None,
                    )
                });
            program.ledger.post(JournalEntry {
                id: event_key.clone(),
                event_key,
                season: receipt.season,
                narrative: coach_separation_narrative(&receipt),
                postings: vec![
                    Posting {
                        account_id: COACH_SEPARATION_EXPENSE.to_owned(),
                        side: PostingSide::Debit,
                        amount: receipt.amount,
                    },
                    Posting {
                        account_id: cash_account(receipt.resource_source)?.to_owned(),
                        side: PostingSide::Credit,
                        amount: receipt.amount,
                    },
                ],
            })?;
        }
        program
            .coach_separation_settlements
            .insert(receipt.settlement_event_id.clone(), receipt.clone());
        program
            .coach_employment_authorizations
            .get_mut(&receipt.employment_source_quote_id)
            .expect("coach employment authorization checked above")
            .status = CoachEmploymentStatus::Separated;
        Ok(receipt)
    }

    fn pay_coach_contract_season(
        &mut self,
        request: CoachEmploymentPaymentRequest,
    ) -> Result<CoachEmploymentPaymentReceipt, EconomyError> {
        if !valid_external_id(&request.payment_event_id)
            || !valid_external_id(&request.employment_source_quote_id)
            || request.program_id.is_empty()
            || request.coach_id.is_empty()
            || request.contract_id.is_empty()
        {
            return Err(EconomyError::InvalidModel(
                "coach salary payment identities must be canonical and non-empty".to_owned(),
            ));
        }
        if financial_event_identity_is_claimed(self, &request.payment_event_id) {
            return Err(EconomyError::DuplicateJournalEvent(coach_salary_event_key(
                &request.payment_event_id,
            )));
        }
        let employment = self
            .programs
            .get(&request.program_id)
            .ok_or_else(|| EconomyError::ProgramNotFound(request.program_id.clone()))?
            .coach_employment_authorizations
            .get(&request.employment_source_quote_id)
            .cloned()
            .ok_or_else(|| {
                EconomyError::InvalidTransition(
                    "coach salary payment lacks its employment authorization".to_owned(),
                )
            })?;
        let contract_end_season = employment
            .contract_start_season
            .checked_add(u16::from(employment.term_years))
            .ok_or(EconomyError::MoneyOverflow)?;
        let paid_count = u16::try_from(employment.paid_seasons.len())
            .map_err(|_| EconomyError::MoneyOverflow)?;
        let expected_season = employment
            .contract_start_season
            .checked_add(paid_count)
            .ok_or(EconomyError::MoneyOverflow)?;
        if employment.program_id != request.program_id
            || employment.coach_id != request.coach_id
            || employment.contract_id != request.contract_id
            || employment.status != CoachEmploymentStatus::Active
            || request.season != self.current_season
            || request.season != expected_season
            || request.season >= contract_end_season
            || employment.paid_seasons.contains(&request.season)
        {
            return Err(EconomyError::InvalidTransition(
                "coach salary must pay the exact next unpaid active contract season once"
                    .to_owned(),
            ));
        }
        let source_revision = self.revision;
        let source_state_digest = self.authoritative_digest()?;
        self.require_affordable(
            &request.program_id,
            request.season,
            employment.resource_source,
            BudgetPurpose::ExistingObligation,
            employment.annual_salary_quote,
        )?;
        self.require_cash(
            &request.program_id,
            employment.resource_source,
            employment.annual_salary_quote,
        )?;
        let contract_completed = request
            .season
            .checked_add(1)
            .ok_or(EconomyError::MoneyOverflow)?
            == contract_end_season;
        let mut receipt = CoachEmploymentPaymentReceipt {
            schema_version: ECONOMY_SCHEMA_VERSION,
            payment_event_id: request.payment_event_id,
            employment_source_quote_id: request.employment_source_quote_id,
            source_revision,
            source_state_digest,
            program_id: request.program_id,
            coach_id: request.coach_id,
            contract_id: request.contract_id,
            resource_source: employment.resource_source,
            season: request.season,
            payment_day: request.payment_day,
            amount: employment.annual_salary_quote,
            contract_completed,
            payment_digest: String::new(),
        };
        receipt.payment_digest = coach_employment_payment_digest(&receipt);
        let event_key = coach_salary_event_key(&receipt.payment_event_id);
        let program = self
            .programs
            .get_mut(&receipt.program_id)
            .expect("coach salary program checked above");
        program.ledger.post(JournalEntry {
            id: event_key.clone(),
            event_key,
            season: receipt.season,
            narrative: coach_salary_narrative(&receipt),
            postings: vec![
                Posting {
                    account_id: COACH_EMPLOYMENT_EXPENSE.to_owned(),
                    side: PostingSide::Debit,
                    amount: receipt.amount,
                },
                Posting {
                    account_id: cash_account(receipt.resource_source)?.to_owned(),
                    side: PostingSide::Credit,
                    amount: receipt.amount,
                },
            ],
        })?;
        program
            .coach_employment_payments
            .insert(receipt.payment_event_id.clone(), receipt.clone());
        let stored = program
            .coach_employment_authorizations
            .get_mut(&receipt.employment_source_quote_id)
            .expect("coach employment authorization checked above");
        stored.paid_seasons.insert(receipt.season);
        if receipt.contract_completed {
            stored.status = CoachEmploymentStatus::Completed;
        }
        Ok(receipt)
    }

    fn authorize_portal_offer(
        &mut self,
        request: PortalOfferAuthorizationRequest,
    ) -> Result<PortalOfferAuthorizationReceipt, EconomyError> {
        validate_portal_offer_request(&request)?;
        if request.authorization_day > request.valid_through_day
            || request.destination_agreement.start_season != self.current_season
        {
            return Err(EconomyError::InvalidTransition(
                "portal offer must be current-season authority issued before its expiry".to_owned(),
            ));
        }
        if !self.programs.contains_key(&request.origin_program_id) {
            return Err(EconomyError::ProgramNotFound(request.origin_program_id));
        }
        if !self.programs.contains_key(&request.destination_program_id) {
            return Err(EconomyError::ProgramNotFound(
                request.destination_program_id,
            ));
        }
        if resource_quote_identity_is_claimed(self, &request.source_quote_id) {
            return Err(EconomyError::DuplicateJournalEvent(
                portal_offer_reserve_event_key(&request.source_quote_id),
            ));
        }
        if self.programs.values().any(|program| {
            program.portal_offer_authorizations.values().any(|receipt| {
                receipt.offer_id == request.offer_id
                    || receipt.destination_agreement_id == request.destination_agreement.id
            })
        }) || self
            .agreements
            .contains_key(&request.destination_agreement.id)
        {
            return Err(EconomyError::Duplicate {
                kind: "portal offer or destination agreement",
                id: request.offer_id,
            });
        }

        match (&request.old_agreement_id, request.completed_years) {
            (Some(old_agreement_id), Some(completed_years)) => {
                let old = self
                    .agreements
                    .get(old_agreement_id)
                    .ok_or_else(|| EconomyError::AgreementNotFound(old_agreement_id.clone()))?;
                if old.status != AgreementStatus::Active
                    || old.player_id != request.player_id
                    || old.program_id != request.origin_program_id
                    || old.id == request.destination_agreement.id
                {
                    return Err(EconomyError::InvalidTransition(
                        "portal offer old agreement does not match the active origin obligation"
                            .to_owned(),
                    ));
                }
                for year in 0..completed_years {
                    if !old.paid_year_indices.contains(&year) {
                        return Err(EconomyError::InvalidTransition(format!(
                            "completed agreement year {year} must be paid before portal authorization"
                        )));
                    }
                }
                let buyout = self.quote_buyout(old_agreement_id, completed_years)?;
                if buyout.effective_buyout != request.required_old_program_buyout {
                    return Err(EconomyError::InvalidTransition(
                        "portal offer buyout does not match the exact old agreement quote"
                            .to_owned(),
                    ));
                }
            }
            (None, None) if request.required_old_program_buyout == 0 => {}
            _ => {
                return Err(EconomyError::InvalidTransition(
                    "portal offer old-agreement identity, completed years, and buyout must be present together"
                        .to_owned(),
                ));
            }
        }

        let obligations = portal_offer_budget_obligations(
            &request.destination_agreement,
            request.required_old_program_buyout,
            self.rules.incoming_buyout_counts_against_institutional_cap,
        )?;
        for ((season, source), amount) in obligations {
            self.require_affordable(
                &request.destination_program_id,
                season,
                source,
                BudgetPurpose::Acquisition,
                amount,
            )?;
        }
        self.require_cash(
            &request.destination_program_id,
            ResourceSource::Institutional,
            request.required_old_program_buyout,
        )?;

        let source_revision = self.revision;
        let source_state_digest = self.authoritative_digest()?;
        let destination_agreement_id = request.destination_agreement.id.clone();
        let mut receipt = PortalOfferAuthorizationReceipt {
            schema_version: ECONOMY_SCHEMA_VERSION,
            source_quote_id: request.source_quote_id,
            institutional_guarantee: request.institutional_guarantee,
            collective_guarantee: request.collective_guarantee,
            estimated_endorsement_opportunity: request.estimated_endorsement_opportunity,
            required_old_program_buyout: request.required_old_program_buyout,
            term_years: request.term_years,
            valid_through_day: request.valid_through_day,
            source_revision,
            source_state_digest,
            offer_id: request.offer_id,
            player_id: request.player_id,
            origin_program_id: request.origin_program_id,
            destination_program_id: request.destination_program_id,
            destination_agreement_id,
            old_agreement_id: request.old_agreement_id,
            completed_years: request.completed_years,
            authorization_day: request.authorization_day,
            season: self.current_season,
            destination_agreement: request.destination_agreement,
            status: PortalOfferAuthorizationStatus::Open,
            authorization_digest: String::new(),
        };
        receipt.authorization_digest = portal_offer_authorization_digest(&receipt);
        let postings = portal_offer_reservation_postings(&receipt)?;
        let program = self
            .programs
            .get_mut(&receipt.destination_program_id)
            .expect("portal destination checked above");
        ensure_portal_reservation_accounts(program);
        if !postings.is_empty() {
            let event_key = portal_offer_reserve_event_key(&receipt.source_quote_id);
            program.ledger.post(JournalEntry {
                id: event_key.clone(),
                event_key,
                season: receipt.season,
                narrative: portal_offer_reservation_narrative(&receipt),
                postings,
            })?;
        }
        program
            .portal_offer_authorizations
            .insert(receipt.source_quote_id.clone(), receipt.clone());
        Ok(receipt)
    }

    fn settle_portal_offer(
        &mut self,
        request: PortalOfferSettlementRequest,
    ) -> Result<PortalOfferSettlementReceipt, EconomyError> {
        if !valid_external_id(&request.settlement_event_id)
            || !valid_external_id(&request.source_quote_id)
        {
            return Err(EconomyError::InvalidModel(
                "portal settlement identities must be canonical".to_owned(),
            ));
        }
        if financial_event_identity_is_claimed(self, &request.settlement_event_id) {
            return Err(EconomyError::DuplicateJournalEvent(
                portal_offer_settle_event_key(&request.settlement_event_id),
            ));
        }
        let authorization = self
            .programs
            .values()
            .find_map(|program| {
                program
                    .portal_offer_authorizations
                    .get(&request.source_quote_id)
            })
            .cloned()
            .ok_or_else(|| {
                EconomyError::InvalidTransition(
                    "portal settlement lacks its authenticated offer quote".to_owned(),
                )
            })?;
        if authorization.status != PortalOfferAuthorizationStatus::Open
            || authorization.season != self.current_season
            || request.settlement_day > authorization.valid_through_day
        {
            return Err(EconomyError::InvalidTransition(
                "portal offer is already consumed, expired, or outside its authorization season"
                    .to_owned(),
            ));
        }

        let source_revision = self.revision;
        let source_state_digest = self.authoritative_digest()?;
        let release_postings = portal_offer_release_postings(&authorization)?;
        {
            let program = self
                .programs
                .get_mut(&authorization.destination_program_id)
                .expect("authorized portal destination exists");
            let stored = program
                .portal_offer_authorizations
                .get_mut(&authorization.source_quote_id)
                .expect("portal authorization found above");
            stored.status = PortalOfferAuthorizationStatus::Settled;
            if !release_postings.is_empty() {
                let event_key = portal_offer_settle_event_key(&request.settlement_event_id);
                program.ledger.post(JournalEntry {
                    id: event_key.clone(),
                    event_key,
                    season: self.current_season,
                    narrative: portal_offer_release_narrative(&authorization, "settlement"),
                    postings: release_postings,
                })?;
            }
        }

        let transfer_outcome =
            if let Some(old_agreement_id) = authorization.old_agreement_id.clone() {
                Some(
                    self.complete_transfer(TransferRequest {
                        old_agreement_id,
                        completed_years: authorization
                            .completed_years
                            .expect("old portal agreement binds completed years"),
                        new_agreement: authorization.destination_agreement.clone(),
                        payer_source: ResourceSource::Institutional,
                        recipient_source: ResourceSource::Institutional,
                    })?,
                )
            } else {
                self.sign_agreement(
                    authorization.destination_agreement.clone(),
                    BudgetPurpose::Acquisition,
                )?;
                None
            };

        let mut receipt = PortalOfferSettlementReceipt {
            schema_version: ECONOMY_SCHEMA_VERSION,
            settlement_event_id: request.settlement_event_id,
            source_quote_id: authorization.source_quote_id.clone(),
            source_revision,
            source_state_digest,
            offer_id: authorization.offer_id.clone(),
            player_id: authorization.player_id.clone(),
            origin_program_id: authorization.origin_program_id.clone(),
            destination_program_id: authorization.destination_program_id.clone(),
            destination_agreement_id: authorization.destination_agreement_id.clone(),
            old_agreement_id: authorization.old_agreement_id.clone(),
            season: self.current_season,
            settlement_day: request.settlement_day,
            transfer_outcome,
            settlement_digest: String::new(),
        };
        receipt.settlement_digest = portal_offer_settlement_digest(&receipt);
        self.programs
            .get_mut(&authorization.destination_program_id)
            .expect("authorized portal destination exists")
            .portal_offer_settlements
            .insert(receipt.settlement_event_id.clone(), receipt.clone());
        Ok(receipt)
    }

    fn require_affordable(
        &self,
        program_id: &str,
        season: Season,
        source: ResourceSource,
        purpose: BudgetPurpose,
        requested: Money,
    ) -> Result<(), EconomyError> {
        let breakdown = self.affordability(program_id, season, source, purpose, requested)?;
        if !breakdown.affordable {
            return Err(EconomyError::Unaffordable {
                program_id: program_id.to_owned(),
                season,
                resource_source: source,
                requested,
                available: breakdown.available,
            });
        }
        Ok(())
    }

    fn require_cash(
        &self,
        program_id: &str,
        source: ResourceSource,
        requested: Money,
    ) -> Result<(), EconomyError> {
        if requested < 0 {
            return Err(EconomyError::InvalidModel(
                "cash request cannot be negative".to_owned(),
            ));
        }
        let program = self
            .programs
            .get(program_id)
            .ok_or_else(|| EconomyError::ProgramNotFound(program_id.to_owned()))?;
        let available = program.cash_balance(source)?;
        if requested > available {
            return Err(EconomyError::InsufficientCash {
                program_id: program_id.to_owned(),
                resource_source: source,
                requested,
                available,
            });
        }
        Ok(())
    }

    fn validate_liability_reconciliation(&self) -> Result<(), EconomyError> {
        for program in self.programs.values() {
            for source in [ResourceSource::Institutional, ResourceSource::Collective] {
                let expected = self
                    .agreements
                    .values()
                    .filter(|agreement| agreement.program_id == program.program_id)
                    .try_fold(0, |total, agreement| {
                        checked_add(total, agreement_outstanding(agreement, source))
                    })?;
                let ledger_balance = program.liability_balance(source)?;
                if expected != ledger_balance {
                    return Err(EconomyError::InvalidModel(format!(
                        "program {} {:?} contract liability {} does not reconcile to ledger {}",
                        program.program_id, source, expected, ledger_balance
                    )));
                }
            }
        }
        Ok(())
    }

    fn validate_cap_reconciliation(&self) -> Result<(), EconomyError> {
        let pending_programs = self
            .agreements
            .values()
            .filter(|agreement| agreement.status == AgreementStatus::Offered)
            .map(|agreement| agreement.program_id.as_str())
            .collect::<BTreeSet<_>>();
        for program in self.programs.values() {
            let mut ids = BTreeSet::new();
            for charge in &program.cap_charges {
                if charge.id.is_empty()
                    || !ids.insert(&charge.id)
                    || charge.amount < 0
                    || charge.source == ResourceSource::Operating
                    || !program.budgets.contains_key(&charge.season)
                {
                    return Err(EconomyError::InvalidModel(format!(
                        "program {} has an invalid cap charge",
                        program.program_id
                    )));
                }
            }
            for budget in program.budgets.values() {
                for source in [ResourceSource::Institutional, ResourceSource::Collective] {
                    let allocation = match source {
                        ResourceSource::Institutional => budget.institutional_allocation,
                        ResourceSource::Collective => budget.collective_allocation,
                        ResourceSource::Operating => unreachable!(),
                    };
                    let player_charged = program
                        .cap_charges
                        .iter()
                        .filter(|charge| charge.season == budget.season && charge.source == source)
                        .try_fold(0, |total, charge| checked_add(total, charge.amount))?;
                    let charged = checked_add(
                        checked_add(
                            player_charged,
                            staff_finance_charged(program, budget.season, source)?,
                        )?,
                        portal_offer_reserved_charged(
                            program,
                            budget.season,
                            source,
                            self.rules.incoming_buyout_counts_against_institutional_cap,
                        )?,
                    )?;
                    let charged = if pending_programs.contains(program.program_id.as_str()) {
                        checked_add(
                            charged,
                            self.recruiting_reserved(&program.program_id, budget.season, source)?,
                        )?
                    } else {
                        charged
                    };
                    if charged > allocation {
                        return Err(EconomyError::InvalidModel(format!(
                            "program {} {:?} charges {} exceed {} allocation {}",
                            program.program_id, source, charged, budget.season, allocation
                        )));
                    }
                }
            }
        }
        Ok(())
    }
}

pub fn transfer_acquisition_quote(
    required_buyout: Money,
    institutional_guarantee: Money,
    collective_guarantee: Money,
    estimated_endorsement_opportunity: Money,
) -> Result<TransferAcquisitionQuote, EconomyError> {
    if [
        required_buyout,
        institutional_guarantee,
        collective_guarantee,
        estimated_endorsement_opportunity,
    ]
    .into_iter()
    .any(|amount| amount < 0)
    {
        return Err(EconomyError::InvalidModel(
            "transfer presentation amounts cannot be negative".to_owned(),
        ));
    }
    let guaranteed_package = checked_add(institutional_guarantee, collective_guarantee)?;
    let guaranteed_acquisition_commitment = checked_add(required_buyout, guaranteed_package)?;
    let expected_total_player_value = checked_add(
        guaranteed_acquisition_commitment,
        estimated_endorsement_opportunity,
    )?;
    Ok(TransferAcquisitionQuote {
        required_buyout,
        institutional_guarantee,
        collective_guarantee,
        estimated_endorsement_opportunity,
        guaranteed_acquisition_commitment,
        expected_total_player_value,
        explanations: vec![
            money_factor(
                "required-buyout",
                required_buyout,
                "Required old-program buyout is a guaranteed acquisition cost.",
            ),
            money_factor(
                "new-guarantee",
                guaranteed_package,
                "Institutional and collective guarantees form the new guaranteed package.",
            ),
            money_factor(
                "endorsement-opportunity",
                estimated_endorsement_opportunity,
                "Independent endorsement opportunity is included only in expected presentation value, never cash cost.",
            ),
        ],
    })
}

fn standard_ledger() -> Ledger {
    let mut ledger = Ledger::default();
    for account in [
        ledger_account(
            CASH_OPERATING,
            "Operating cash",
            AccountClass::Asset,
            Some(ResourceSource::Operating),
        ),
        ledger_account(
            CASH_INSTITUTIONAL,
            "Institutional compensation cash",
            AccountClass::Asset,
            Some(ResourceSource::Institutional),
        ),
        ledger_account(
            CASH_COLLECTIVE,
            "Collective compensation cash",
            AccountClass::Asset,
            Some(ResourceSource::Collective),
        ),
        ledger_account(
            OPENING_EQUITY,
            "Opening restricted equity",
            AccountClass::Equity,
            None,
        ),
        ledger_account(
            GUARANTEE_EXPENSE,
            "Guaranteed compensation commitments",
            AccountClass::Expense,
            None,
        ),
        ledger_account(
            GUARANTEE_LIABILITY_INSTITUTIONAL,
            "Institutional guarantees payable",
            AccountClass::Liability,
            Some(ResourceSource::Institutional),
        ),
        ledger_account(
            GUARANTEE_LIABILITY_COLLECTIVE,
            "Collective guarantees payable",
            AccountClass::Liability,
            Some(ResourceSource::Collective),
        ),
        ledger_account(
            BUYOUT_EXPENSE,
            "Transfer buyout expense",
            AccountClass::Expense,
            None,
        ),
        ledger_account(
            BUYOUT_INCOME,
            "Transfer buyout income",
            AccountClass::Income,
            None,
        ),
    ] {
        ledger.accounts.insert(account.id.clone(), account);
    }
    ledger
}

#[must_use]
pub fn facility_capital_quote_payload_hash(
    receipt: &FacilityCapitalAuthorizationReceipt,
) -> String {
    let payload = (
        receipt.schema_version,
        receipt.source_quote_id.as_str(),
        receipt.source_revision,
        receipt.source_state_digest.as_str(),
        receipt.amount,
        receipt.purpose.as_str(),
        receipt.valid_through_day,
    );
    let bytes = serde_json::to_vec(&payload)
        .expect("typed facility authorization quote payload serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/programs-resource-quote/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

#[must_use]
pub fn facility_capital_authorization_digest(
    receipt: &FacilityCapitalAuthorizationReceipt,
) -> String {
    let payload = (
        receipt.schema_version,
        receipt.source_quote_id.as_str(),
        receipt.source_revision,
        receipt.source_state_digest.as_str(),
        receipt.payload_hash.as_str(),
        receipt.amount,
        receipt.purpose.as_str(),
        receipt.valid_through_day,
        receipt.program_id.as_str(),
        receipt.resource_source,
        receipt.season,
    );
    let bytes =
        serde_json::to_vec(&payload).expect("typed facility authorization receipt serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/economy-facility-capital-authorization/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

fn facility_authorization_event_key(
    source_quote_id: &str,
    purpose: &str,
) -> Result<String, EconomyError> {
    let prefix = match purpose {
        FACILITY_CAPITAL_PURPOSE => FACILITY_CAPITAL_EVENT_PREFIX,
        FACILITY_MAINTENANCE_PURPOSE => FACILITY_MAINTENANCE_EVENT_PREFIX,
        _ => {
            return Err(EconomyError::InvalidModel(
                "facility authorization has an unsupported purpose".to_owned(),
            ));
        }
    };
    Ok(format!("{prefix}{source_quote_id}"))
}

fn facility_expense_account(purpose: &str) -> Result<&'static str, EconomyError> {
    match purpose {
        FACILITY_CAPITAL_PURPOSE => Ok(FACILITY_CAPITAL_EXPENSE),
        FACILITY_MAINTENANCE_PURPOSE => Ok(FACILITY_MAINTENANCE_EXPENSE),
        _ => Err(EconomyError::InvalidModel(
            "facility authorization has an unsupported purpose".to_owned(),
        )),
    }
}

fn validate_facility_capital_request(
    request: &FacilityCapitalAuthorizationRequest,
) -> Result<(), EconomyError> {
    if !valid_external_id(&request.source_quote_id)
        || request.program_id.is_empty()
        || request.amount <= 0
        || !matches!(
            request.purpose.as_str(),
            FACILITY_CAPITAL_PURPOSE | FACILITY_MAINTENANCE_PURPOSE
        )
        || request.resource_source == ResourceSource::Collective
    {
        return Err(EconomyError::InvalidModel(
            "facility funding requires a canonical unique quote id, positive amount, exact capital-project or facility-maintenance purpose, and operating or institutional source"
                .to_owned(),
        ));
    }
    Ok(())
}

fn validate_facility_capital_receipt(
    program: &ProgramFinance,
    receipt: &FacilityCapitalAuthorizationReceipt,
) -> Result<(), EconomyError> {
    let request = FacilityCapitalAuthorizationRequest {
        source_quote_id: receipt.source_quote_id.clone(),
        program_id: receipt.program_id.clone(),
        resource_source: receipt.resource_source,
        amount: receipt.amount,
        purpose: receipt.purpose.clone(),
        valid_through_day: receipt.valid_through_day,
    };
    if receipt.schema_version != ECONOMY_SCHEMA_VERSION
        || receipt.program_id != program.program_id
        || !valid_digest(&receipt.source_state_digest)
        || receipt.payload_hash != facility_capital_quote_payload_hash(receipt)
        || receipt.authorization_digest != facility_capital_authorization_digest(receipt)
        || validate_facility_capital_request(&request).is_err()
    {
        return Err(EconomyError::InvalidModel(format!(
            "facility capital authorization {} is malformed",
            receipt.source_quote_id
        )));
    }
    let event_key = facility_authorization_event_key(&receipt.source_quote_id, &receipt.purpose)?;
    let expense_account = facility_expense_account(&receipt.purpose)?;
    let entry = program
        .ledger
        .entries
        .iter()
        .find(|entry| entry.event_key == event_key)
        .ok_or_else(|| {
            EconomyError::InvalidModel(format!(
                "facility capital authorization {} lacks its ledger event",
                receipt.source_quote_id
            ))
        })?;
    let expected_postings = vec![
        Posting {
            account_id: expense_account.to_owned(),
            side: PostingSide::Debit,
            amount: receipt.amount,
        },
        Posting {
            account_id: cash_account(receipt.resource_source)?.to_owned(),
            side: PostingSide::Credit,
            amount: receipt.amount,
        },
    ];
    if entry.id != event_key
        || entry.season != receipt.season
        || entry.postings != expected_postings
        || !program.ledger.accounts.contains_key(expense_account)
    {
        return Err(EconomyError::InvalidModel(format!(
            "facility capital authorization {} does not reconcile to its exact balanced posting",
            receipt.source_quote_id
        )));
    }
    Ok(())
}

#[must_use]
pub fn coach_employment_quote_payload_hash(
    receipt: &CoachEmploymentAuthorizationReceipt,
) -> String {
    let payload = (
        receipt.schema_version,
        receipt.source_quote_id.as_str(),
        receipt.source_revision,
        receipt.source_state_digest.as_str(),
        receipt.amount,
        receipt.purpose.as_str(),
        receipt.valid_through_day,
    );
    let bytes =
        serde_json::to_vec(&payload).expect("typed coach employment quote payload serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/programs-resource-quote/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

#[must_use]
pub fn coach_employment_authorization_digest(
    receipt: &CoachEmploymentAuthorizationReceipt,
) -> String {
    let payload = (
        (
            receipt.schema_version,
            receipt.source_quote_id.as_str(),
            receipt.source_revision,
            receipt.source_state_digest.as_str(),
            receipt.payload_hash.as_str(),
            receipt.amount,
            receipt.purpose.as_str(),
            receipt.valid_through_day,
        ),
        (
            receipt.program_id.as_str(),
            receipt.coach_id.as_str(),
            receipt.contract_id.as_str(),
            receipt.resource_source,
            receipt.season,
            receipt.authorization_day,
            receipt.contract_start_season,
            receipt.term_years,
            receipt.annual_salary_quote,
            receipt.buyout_quote,
        ),
    );
    let bytes =
        serde_json::to_vec(&payload).expect("typed coach employment authorization serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/economy-coach-employment-authorization/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

#[must_use]
pub fn coach_employment_payment_digest(receipt: &CoachEmploymentPaymentReceipt) -> String {
    let mut payload = receipt.clone();
    payload.payment_digest.clear();
    let bytes = serde_json::to_vec(&payload).expect("typed coach salary payment serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/economy-coach-employment-payment/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

#[must_use]
pub fn coach_separation_quote_payload_hash(receipt: &CoachSeparationSettlementReceipt) -> String {
    let payload = (
        receipt.schema_version,
        receipt.source_quote_id.as_str(),
        receipt.source_revision,
        receipt.source_state_digest.as_str(),
        receipt.amount,
        receipt.purpose.as_str(),
        receipt.valid_through_day,
    );
    let bytes =
        serde_json::to_vec(&payload).expect("typed coach separation quote payload serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/programs-resource-quote/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

#[must_use]
pub fn coach_separation_settlement_digest(receipt: &CoachSeparationSettlementReceipt) -> String {
    let payload = (
        (
            receipt.schema_version,
            receipt.source_quote_id.as_str(),
            receipt.source_revision,
            receipt.source_state_digest.as_str(),
            receipt.payload_hash.as_str(),
            receipt.amount,
            receipt.purpose.as_str(),
            receipt.valid_through_day,
        ),
        (
            receipt.settlement_event_id.as_str(),
            receipt.employment_source_quote_id.as_str(),
            receipt.program_id.as_str(),
            receipt.coach_id.as_str(),
            receipt.contract_id.as_str(),
            receipt.resource_source,
            receipt.season,
            receipt.settlement_day,
            receipt.contract_start_season,
            receipt.term_years,
            receipt.annual_salary_quote,
            receipt.buyout_quote,
        ),
    );
    let bytes = serde_json::to_vec(&payload).expect("typed coach separation settlement serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/economy-coach-separation-settlement/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

fn coach_employment_event_key(source_quote_id: &str) -> String {
    format!("{COACH_EMPLOYMENT_EVENT_PREFIX}{source_quote_id}")
}

fn coach_salary_event_key(payment_event_id: &str) -> String {
    format!("{COACH_SALARY_EVENT_PREFIX}{payment_event_id}")
}

fn coach_separation_event_key(settlement_event_id: &str) -> String {
    format!("{COACH_SEPARATION_EVENT_PREFIX}{settlement_event_id}")
}

fn coach_employment_narrative(receipt: &CoachEmploymentAuthorizationReceipt) -> String {
    format!(
        "Coach {} contract {} authorized {} cents for season {} from institutional cash.",
        receipt.coach_id, receipt.contract_id, receipt.amount, receipt.season
    )
}

fn coach_salary_narrative(receipt: &CoachEmploymentPaymentReceipt) -> String {
    format!(
        "Coach {} contract {} paid its exact {} season salary of {} cents.",
        receipt.coach_id, receipt.contract_id, receipt.season, receipt.amount
    )
}

fn coach_separation_narrative(receipt: &CoachSeparationSettlementReceipt) -> String {
    format!(
        "Coach {} contract {} separation {} settled a {} cent buyout from institutional cash.",
        receipt.coach_id, receipt.contract_id, receipt.settlement_event_id, receipt.amount
    )
}

fn validate_coach_employment_request(
    request: &CoachEmploymentAuthorizationRequest,
) -> Result<(), EconomyError> {
    if !valid_external_id(&request.source_quote_id)
        || !valid_external_id(&request.program_id)
        || !valid_external_id(&request.coach_id)
        || !valid_external_id(&request.contract_id)
        || request.resource_source != ResourceSource::Institutional
        || request.contract_start_season < 1900
        || request.term_years == 0
        || request
            .contract_start_season
            .checked_add(u16::from(request.term_years))
            .is_none()
        || request.annual_salary_quote <= 0
        || request.buyout_quote < 0
        || request.purpose != COACH_EMPLOYMENT_PURPOSE
    {
        return Err(EconomyError::InvalidModel(
            "coach employment requires canonical identities, institutional funding, exact contract terms, positive salary, and coach-employment purpose"
                .to_owned(),
        ));
    }
    Ok(())
}

fn validate_coach_separation_request(
    request: &CoachSeparationSettlementRequest,
) -> Result<(), EconomyError> {
    if !valid_external_id(&request.source_quote_id)
        || !valid_external_id(&request.settlement_event_id)
        || !valid_external_id(&request.employment_source_quote_id)
        || !valid_external_id(&request.program_id)
        || !valid_external_id(&request.coach_id)
        || !valid_external_id(&request.contract_id)
        || request.resource_source != ResourceSource::Institutional
        || request.contract_start_season < 1900
        || request.term_years == 0
        || request
            .contract_start_season
            .checked_add(u16::from(request.term_years))
            .is_none()
        || request.annual_salary_quote <= 0
        || request.buyout_quote < 0
        || request.purpose != COACH_SEPARATION_PURPOSE
    {
        return Err(EconomyError::InvalidModel(
            "coach separation requires canonical one-use identities, institutional funding, exact contract terms, a non-negative buyout, and coach-separation-buyout purpose"
                .to_owned(),
        ));
    }
    Ok(())
}

fn validate_coach_employment_receipt(
    program: &ProgramFinance,
    receipt: &CoachEmploymentAuthorizationReceipt,
) -> Result<(), EconomyError> {
    let request = CoachEmploymentAuthorizationRequest {
        source_quote_id: receipt.source_quote_id.clone(),
        program_id: receipt.program_id.clone(),
        coach_id: receipt.coach_id.clone(),
        contract_id: receipt.contract_id.clone(),
        resource_source: receipt.resource_source,
        contract_start_season: receipt.contract_start_season,
        term_years: receipt.term_years,
        annual_salary_quote: receipt.annual_salary_quote,
        buyout_quote: receipt.buyout_quote,
        purpose: receipt.purpose.clone(),
        authorization_day: receipt.authorization_day,
        valid_through_day: receipt.valid_through_day,
    };
    let contract_end_season = receipt
        .contract_start_season
        .checked_add(u16::from(receipt.term_years))
        .ok_or(EconomyError::MoneyOverflow)?;
    let paid_count =
        u16::try_from(receipt.paid_seasons.len()).map_err(|_| EconomyError::MoneyOverflow)?;
    let expected_paid = (0..paid_count)
        .map(|offset| {
            receipt
                .contract_start_season
                .checked_add(offset)
                .ok_or(EconomyError::MoneyOverflow)
        })
        .collect::<Result<BTreeSet<_>, _>>()?;
    let settlement_exists = program
        .coach_separation_settlements
        .values()
        .any(|settlement| settlement.employment_source_quote_id == receipt.source_quote_id);
    let lifecycle_valid = receipt.paid_seasons == expected_paid
        && !receipt.paid_seasons.is_empty()
        && receipt
            .paid_seasons
            .last()
            .is_some_and(|season| *season < contract_end_season)
        && match receipt.status {
            CoachEmploymentStatus::Active => {
                receipt.paid_seasons.len() < usize::from(receipt.term_years) && !settlement_exists
            }
            CoachEmploymentStatus::Completed => {
                receipt.paid_seasons.len() == usize::from(receipt.term_years) && !settlement_exists
            }
            CoachEmploymentStatus::Separated => {
                receipt.paid_seasons.len() < usize::from(receipt.term_years) && settlement_exists
            }
            CoachEmploymentStatus::Departed => {
                receipt.paid_seasons.len() < usize::from(receipt.term_years) && !settlement_exists
            }
        };
    if receipt.schema_version != ECONOMY_SCHEMA_VERSION
        || receipt.program_id != program.program_id
        || receipt.amount != receipt.annual_salary_quote
        || receipt.season != receipt.contract_start_season
        || receipt.authorization_day > receipt.valid_through_day
        || !valid_digest(&receipt.source_state_digest)
        || receipt.payload_hash != coach_employment_quote_payload_hash(receipt)
        || receipt.authorization_digest != coach_employment_authorization_digest(receipt)
        || validate_coach_employment_request(&request).is_err()
        || !lifecycle_valid
    {
        return Err(EconomyError::InvalidModel(format!(
            "coach employment authorization {} is malformed",
            receipt.source_quote_id
        )));
    }
    let event_key = coach_employment_event_key(&receipt.source_quote_id);
    let entry = program
        .ledger
        .entries
        .iter()
        .find(|entry| entry.event_key == event_key)
        .ok_or_else(|| {
            EconomyError::InvalidModel(format!(
                "coach employment authorization {} lacks its ledger event",
                receipt.source_quote_id
            ))
        })?;
    let expected_postings = vec![
        Posting {
            account_id: COACH_EMPLOYMENT_EXPENSE.to_owned(),
            side: PostingSide::Debit,
            amount: receipt.amount,
        },
        Posting {
            account_id: cash_account(receipt.resource_source)?.to_owned(),
            side: PostingSide::Credit,
            amount: receipt.amount,
        },
    ];
    if entry.id != event_key
        || entry.season != receipt.season
        || entry.narrative != coach_employment_narrative(receipt)
        || entry.postings != expected_postings
        || !program
            .ledger
            .accounts
            .contains_key(COACH_EMPLOYMENT_EXPENSE)
    {
        return Err(EconomyError::InvalidModel(format!(
            "coach employment authorization {} does not reconcile to its exact balanced posting",
            receipt.source_quote_id
        )));
    }
    Ok(())
}

fn validate_coach_employment_payment_receipt(
    program: &ProgramFinance,
    receipt: &CoachEmploymentPaymentReceipt,
) -> Result<(), EconomyError> {
    let employment = program
        .coach_employment_authorizations
        .get(&receipt.employment_source_quote_id)
        .ok_or_else(|| {
            EconomyError::InvalidModel(
                "coach salary payment lacks its employment authorization".to_owned(),
            )
        })?;
    let contract_end_season = employment
        .contract_start_season
        .checked_add(u16::from(employment.term_years))
        .ok_or(EconomyError::MoneyOverflow)?;
    let expected_completed = receipt
        .season
        .checked_add(1)
        .ok_or(EconomyError::MoneyOverflow)?
        == contract_end_season;
    if receipt.schema_version != ECONOMY_SCHEMA_VERSION
        || !valid_external_id(&receipt.payment_event_id)
        || !valid_digest(&receipt.source_state_digest)
        || receipt.source_revision < employment.source_revision
        || receipt.program_id != program.program_id
        || receipt.program_id != employment.program_id
        || receipt.coach_id != employment.coach_id
        || receipt.contract_id != employment.contract_id
        || receipt.resource_source != employment.resource_source
        || receipt.amount != employment.annual_salary_quote
        || receipt.season <= employment.contract_start_season
        || receipt.season >= contract_end_season
        || !employment.paid_seasons.contains(&receipt.season)
        || receipt.contract_completed != expected_completed
        || receipt.payment_digest != coach_employment_payment_digest(receipt)
    {
        return Err(EconomyError::InvalidModel(format!(
            "coach salary payment {} is malformed",
            receipt.payment_event_id
        )));
    }
    let event_key = coach_salary_event_key(&receipt.payment_event_id);
    let entry = program
        .ledger
        .entries
        .iter()
        .find(|entry| entry.event_key == event_key)
        .ok_or_else(|| {
            EconomyError::InvalidModel(format!(
                "coach salary payment {} lacks its ledger event",
                receipt.payment_event_id
            ))
        })?;
    let expected_postings = vec![
        Posting {
            account_id: COACH_EMPLOYMENT_EXPENSE.to_owned(),
            side: PostingSide::Debit,
            amount: receipt.amount,
        },
        Posting {
            account_id: cash_account(receipt.resource_source)?.to_owned(),
            side: PostingSide::Credit,
            amount: receipt.amount,
        },
    ];
    if entry.id != event_key
        || entry.season != receipt.season
        || entry.narrative != coach_salary_narrative(receipt)
        || entry.postings != expected_postings
    {
        return Err(EconomyError::InvalidModel(format!(
            "coach salary payment {} does not reconcile to its exact balanced posting",
            receipt.payment_event_id
        )));
    }
    Ok(())
}

fn validate_coach_separation_receipt(
    program: &ProgramFinance,
    receipt: &CoachSeparationSettlementReceipt,
) -> Result<(), EconomyError> {
    let request = CoachSeparationSettlementRequest {
        source_quote_id: receipt.source_quote_id.clone(),
        settlement_event_id: receipt.settlement_event_id.clone(),
        employment_source_quote_id: receipt.employment_source_quote_id.clone(),
        program_id: receipt.program_id.clone(),
        coach_id: receipt.coach_id.clone(),
        contract_id: receipt.contract_id.clone(),
        resource_source: receipt.resource_source,
        contract_start_season: receipt.contract_start_season,
        term_years: receipt.term_years,
        annual_salary_quote: receipt.annual_salary_quote,
        buyout_quote: receipt.buyout_quote,
        purpose: receipt.purpose.clone(),
        settlement_day: receipt.settlement_day,
        valid_through_day: receipt.valid_through_day,
    };
    let contract_end_season = receipt
        .contract_start_season
        .checked_add(u16::from(receipt.term_years))
        .ok_or(EconomyError::MoneyOverflow)?;
    let employment = program
        .coach_employment_authorizations
        .get(&receipt.employment_source_quote_id);
    if receipt.schema_version != ECONOMY_SCHEMA_VERSION
        || receipt.program_id != program.program_id
        || receipt.amount != receipt.buyout_quote
        || receipt.settlement_day > receipt.valid_through_day
        || receipt.season < receipt.contract_start_season
        || receipt.season >= contract_end_season
        || !valid_digest(&receipt.source_state_digest)
        || receipt.payload_hash != coach_separation_quote_payload_hash(receipt)
        || receipt.settlement_digest != coach_separation_settlement_digest(receipt)
        || validate_coach_separation_request(&request).is_err()
        || employment.is_none_or(|employment| {
            employment.program_id != receipt.program_id
                || employment.coach_id != receipt.coach_id
                || employment.contract_id != receipt.contract_id
                || employment.resource_source != receipt.resource_source
                || employment.contract_start_season != receipt.contract_start_season
                || employment.term_years != receipt.term_years
                || employment.annual_salary_quote != receipt.annual_salary_quote
                || employment.buyout_quote != receipt.buyout_quote
                || employment.status != CoachEmploymentStatus::Separated
        })
    {
        return Err(EconomyError::InvalidModel(format!(
            "coach separation settlement {} is malformed",
            receipt.settlement_event_id
        )));
    }
    let event_key = coach_separation_event_key(&receipt.settlement_event_id);
    let entry = program
        .ledger
        .entries
        .iter()
        .find(|entry| entry.event_key == event_key);
    if receipt.amount == 0 {
        if entry.is_some() {
            return Err(EconomyError::InvalidModel(format!(
                "zero-buyout coach separation {} must not create a cash ledger event",
                receipt.settlement_event_id
            )));
        }
        return Ok(());
    }
    let entry = entry.ok_or_else(|| {
        EconomyError::InvalidModel(format!(
            "coach separation settlement {} lacks its ledger event",
            receipt.settlement_event_id
        ))
    })?;
    let expected_postings = vec![
        Posting {
            account_id: COACH_SEPARATION_EXPENSE.to_owned(),
            side: PostingSide::Debit,
            amount: receipt.amount,
        },
        Posting {
            account_id: cash_account(receipt.resource_source)?.to_owned(),
            side: PostingSide::Credit,
            amount: receipt.amount,
        },
    ];
    if entry.id != event_key
        || entry.season != receipt.season
        || entry.narrative != coach_separation_narrative(receipt)
        || entry.postings != expected_postings
        || !program
            .ledger
            .accounts
            .contains_key(COACH_SEPARATION_EXPENSE)
    {
        return Err(EconomyError::InvalidModel(format!(
            "coach separation settlement {} does not reconcile to its exact balanced posting",
            receipt.settlement_event_id
        )));
    }
    Ok(())
}

fn resource_quote_identity_is_claimed(state: &EconomyState, source_quote_id: &str) -> bool {
    state.programs.values().any(|program| {
        program
            .facility_capital_authorizations
            .contains_key(source_quote_id)
            || program
                .coach_employment_authorizations
                .contains_key(source_quote_id)
            || program
                .coach_separation_settlements
                .values()
                .any(|receipt| receipt.source_quote_id == source_quote_id)
            || program
                .portal_offer_authorizations
                .contains_key(source_quote_id)
    })
}

fn financial_event_identity_is_claimed(state: &EconomyState, event_id: &str) -> bool {
    state.programs.values().any(|program| {
        program.coach_separation_settlements.contains_key(event_id)
            || program.coach_employment_payments.contains_key(event_id)
            || program.portal_offer_settlements.contains_key(event_id)
    })
}

fn staff_finance_charged(
    program: &ProgramFinance,
    season: Season,
    source: ResourceSource,
) -> Result<Money, EconomyError> {
    let employment = program
        .coach_employment_authorizations
        .values()
        .filter(|receipt| receipt.season == season && receipt.resource_source == source)
        .try_fold(0, |total, receipt| checked_add(total, receipt.amount))?;
    let separation = program
        .coach_separation_settlements
        .values()
        .filter(|receipt| receipt.season == season && receipt.resource_source == source)
        .try_fold(0, |total, receipt| checked_add(total, receipt.amount))?;
    let salary_payments = program
        .coach_employment_payments
        .values()
        .filter(|receipt| receipt.season == season && receipt.resource_source == source)
        .try_fold(0, |total, receipt| checked_add(total, receipt.amount))?;
    checked_add(checked_add(employment, salary_payments)?, separation)
}

pub(crate) fn expire_portal_offer_authorizations(
    state: &mut EconomyState,
    next_season: Season,
) -> Result<(), EconomyError> {
    if state.current_season != next_season {
        return Err(EconomyError::InvalidTransition(
            "portal offer rollover release must use the current Economy season".to_owned(),
        ));
    }
    for program in state.programs.values_mut() {
        let open = program
            .portal_offer_authorizations
            .values()
            .filter(|receipt| receipt.status == PortalOfferAuthorizationStatus::Open)
            .cloned()
            .collect::<Vec<_>>();
        for authorization in open {
            let expected_next = authorization
                .season
                .checked_add(1)
                .ok_or(EconomyError::MoneyOverflow)?;
            if next_season != expected_next {
                return Err(EconomyError::InvalidTransition(
                    "open portal offer can expire only at its immediately following rollover"
                        .to_owned(),
                ));
            }
            let release_postings = portal_offer_release_postings(&authorization)?;
            if !release_postings.is_empty() {
                let event_key = portal_offer_expire_event_key(&authorization.source_quote_id);
                program.ledger.post(JournalEntry {
                    id: event_key.clone(),
                    event_key,
                    season: next_season,
                    narrative: portal_offer_release_narrative(&authorization, "rollover expiry"),
                    postings: release_postings,
                })?;
            }
            program
                .portal_offer_authorizations
                .get_mut(&authorization.source_quote_id)
                .expect("open portal authorization collected above")
                .status = PortalOfferAuthorizationStatus::Expired;
        }
    }
    Ok(())
}

#[must_use]
pub fn portal_offer_authorization_digest(receipt: &PortalOfferAuthorizationReceipt) -> String {
    let mut payload = receipt.clone();
    payload.status = PortalOfferAuthorizationStatus::Open;
    payload.authorization_digest.clear();
    let bytes = serde_json::to_vec(&payload).expect("typed portal offer authorization serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/economy-portal-offer-authorization/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

#[must_use]
pub fn portal_offer_settlement_digest(receipt: &PortalOfferSettlementReceipt) -> String {
    let mut payload = receipt.clone();
    payload.settlement_digest.clear();
    let bytes = serde_json::to_vec(&payload).expect("typed portal offer settlement serializes");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/economy-portal-offer-settlement/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

fn validate_portal_offer_request(
    request: &PortalOfferAuthorizationRequest,
) -> Result<(), EconomyError> {
    validate_agreement(&request.destination_agreement)?;
    let institutional_guarantee = checked_sum(
        request
            .destination_agreement
            .terms
            .institutional_annual
            .iter()
            .copied(),
    )?;
    let collective_guarantee = checked_sum(
        request
            .destination_agreement
            .terms
            .collective_annual
            .iter()
            .copied(),
    )?;
    if !valid_careers_boundary_id(&request.source_quote_id)
        || !valid_careers_boundary_id(&request.offer_id)
        || !valid_careers_boundary_id(&request.player_id)
        || !valid_careers_boundary_id(&request.origin_program_id)
        || !valid_careers_boundary_id(&request.destination_program_id)
        || request
            .old_agreement_id
            .as_deref()
            .is_some_and(|id| !valid_careers_boundary_id(id))
        || request.origin_program_id == request.destination_program_id
        || request.destination_agreement.id.is_empty()
        || request.destination_agreement.player_id != request.player_id
        || request.destination_agreement.program_id != request.destination_program_id
        || request.destination_agreement.status != AgreementStatus::Offered
        || request.destination_agreement.terms.term_years() != usize::from(request.term_years)
        || institutional_guarantee != request.institutional_guarantee
        || collective_guarantee != request.collective_guarantee
        || [
            request.institutional_guarantee,
            request.collective_guarantee,
            request.estimated_endorsement_opportunity,
            request.required_old_program_buyout,
        ]
        .into_iter()
        .any(|amount| amount < 0)
        || !(1..=4).contains(&request.term_years)
    {
        return Err(EconomyError::InvalidModel(
            "portal offer quote, ownership, exact destination agreement, or Careers financial terms are malformed"
                .to_owned(),
        ));
    }
    checked_add(
        checked_add(
            request.institutional_guarantee,
            request.collective_guarantee,
        )?,
        checked_add(
            request.required_old_program_buyout,
            request.estimated_endorsement_opportunity,
        )?,
    )?;
    Ok(())
}

fn portal_offer_budget_obligations(
    agreement: &PlayerCompensationAgreement,
    buyout: Money,
    buyout_counts_against_cap: bool,
) -> Result<BTreeMap<(Season, ResourceSource), Money>, EconomyError> {
    let mut obligations = BTreeMap::new();
    for year_index in 0..agreement.terms.term_years() {
        let season = agreement
            .start_season
            .checked_add(u16::try_from(year_index).map_err(|_| EconomyError::MoneyOverflow)?)
            .ok_or(EconomyError::MoneyOverflow)?;
        for (source, amount) in [
            (
                ResourceSource::Institutional,
                agreement.terms.institutional_annual[year_index],
            ),
            (
                ResourceSource::Collective,
                agreement.terms.collective_annual[year_index],
            ),
        ] {
            if amount > 0 {
                let current = obligations.get(&(season, source)).copied().unwrap_or(0);
                obligations.insert((season, source), checked_add(current, amount)?);
            }
        }
    }
    if buyout > 0 && buyout_counts_against_cap {
        let key = (agreement.start_season, ResourceSource::Institutional);
        let current = obligations.get(&key).copied().unwrap_or(0);
        obligations.insert(key, checked_add(current, buyout)?);
    }
    Ok(obligations)
}

fn portal_offer_reserved_charged(
    program: &ProgramFinance,
    season: Season,
    source: ResourceSource,
    buyout_counts_against_cap: bool,
) -> Result<Money, EconomyError> {
    program
        .portal_offer_authorizations
        .values()
        .filter(|receipt| receipt.status == PortalOfferAuthorizationStatus::Open)
        .try_fold(0, |total, receipt| {
            let obligations = portal_offer_budget_obligations(
                &receipt.destination_agreement,
                receipt.required_old_program_buyout,
                buyout_counts_against_cap,
            )?;
            checked_add(
                total,
                obligations.get(&(season, source)).copied().unwrap_or(0),
            )
        })
}

fn portal_offer_reservation_postings(
    receipt: &PortalOfferAuthorizationReceipt,
) -> Result<Vec<Posting>, EconomyError> {
    let guarantee = checked_add(
        receipt.institutional_guarantee,
        receipt.collective_guarantee,
    )?;
    let mut postings = Vec::new();
    if guarantee > 0 {
        postings.push(Posting {
            account_id: PORTAL_GUARANTEE_RESERVE_ASSET.to_owned(),
            side: PostingSide::Debit,
            amount: guarantee,
        });
        for (account_id, amount) in [
            (
                PORTAL_GUARANTEE_RESERVE_INSTITUTIONAL,
                receipt.institutional_guarantee,
            ),
            (
                PORTAL_GUARANTEE_RESERVE_COLLECTIVE,
                receipt.collective_guarantee,
            ),
        ] {
            if amount > 0 {
                postings.push(Posting {
                    account_id: account_id.to_owned(),
                    side: PostingSide::Credit,
                    amount,
                });
            }
        }
    }
    if receipt.required_old_program_buyout > 0 {
        postings.push(Posting {
            account_id: PORTAL_BUYOUT_ESCROW_ASSET.to_owned(),
            side: PostingSide::Debit,
            amount: receipt.required_old_program_buyout,
        });
        postings.push(Posting {
            account_id: CASH_INSTITUTIONAL.to_owned(),
            side: PostingSide::Credit,
            amount: receipt.required_old_program_buyout,
        });
    }
    Ok(postings)
}

fn portal_offer_release_postings(
    receipt: &PortalOfferAuthorizationReceipt,
) -> Result<Vec<Posting>, EconomyError> {
    let guarantee = checked_add(
        receipt.institutional_guarantee,
        receipt.collective_guarantee,
    )?;
    let mut postings = Vec::new();
    if guarantee > 0 {
        for (account_id, amount) in [
            (
                PORTAL_GUARANTEE_RESERVE_INSTITUTIONAL,
                receipt.institutional_guarantee,
            ),
            (
                PORTAL_GUARANTEE_RESERVE_COLLECTIVE,
                receipt.collective_guarantee,
            ),
        ] {
            if amount > 0 {
                postings.push(Posting {
                    account_id: account_id.to_owned(),
                    side: PostingSide::Debit,
                    amount,
                });
            }
        }
        postings.push(Posting {
            account_id: PORTAL_GUARANTEE_RESERVE_ASSET.to_owned(),
            side: PostingSide::Credit,
            amount: guarantee,
        });
    }
    if receipt.required_old_program_buyout > 0 {
        postings.push(Posting {
            account_id: CASH_INSTITUTIONAL.to_owned(),
            side: PostingSide::Debit,
            amount: receipt.required_old_program_buyout,
        });
        postings.push(Posting {
            account_id: PORTAL_BUYOUT_ESCROW_ASSET.to_owned(),
            side: PostingSide::Credit,
            amount: receipt.required_old_program_buyout,
        });
    }
    Ok(postings)
}

fn ensure_portal_reservation_accounts(program: &mut ProgramFinance) {
    for account in [
        ledger_account(
            PORTAL_GUARANTEE_RESERVE_ASSET,
            "Portal offer guarantee reservation",
            AccountClass::Asset,
            None,
        ),
        ledger_account(
            PORTAL_GUARANTEE_RESERVE_INSTITUTIONAL,
            "Reserved institutional portal guarantees",
            AccountClass::Liability,
            Some(ResourceSource::Institutional),
        ),
        ledger_account(
            PORTAL_GUARANTEE_RESERVE_COLLECTIVE,
            "Reserved collective portal guarantees",
            AccountClass::Liability,
            Some(ResourceSource::Collective),
        ),
        ledger_account(
            PORTAL_BUYOUT_ESCROW_ASSET,
            "Portal buyout cash escrow",
            AccountClass::Asset,
            Some(ResourceSource::Institutional),
        ),
    ] {
        program
            .ledger
            .accounts
            .entry(account.id.clone())
            .or_insert(account);
    }
}

fn portal_offer_reserve_event_key(source_quote_id: &str) -> String {
    format!("{PORTAL_OFFER_RESERVE_EVENT_PREFIX}{source_quote_id}")
}

fn portal_offer_settle_event_key(event_id: &str) -> String {
    format!("{PORTAL_OFFER_SETTLE_EVENT_PREFIX}{event_id}")
}

fn portal_offer_expire_event_key(source_quote_id: &str) -> String {
    format!("{PORTAL_OFFER_EXPIRE_EVENT_PREFIX}{source_quote_id}")
}

fn portal_offer_reservation_narrative(receipt: &PortalOfferAuthorizationReceipt) -> String {
    format!(
        "Portal offer {} reserved exact guarantees and buyout escrow for player {}.",
        receipt.offer_id, receipt.player_id
    )
}

fn portal_offer_release_narrative(
    receipt: &PortalOfferAuthorizationReceipt,
    reason: &str,
) -> String {
    format!(
        "Portal offer {} released its exact guarantee reservation and buyout escrow for {reason}.",
        receipt.offer_id
    )
}

fn valid_careers_boundary_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value.trim() == value
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b':' | b'.'))
}

fn validate_portal_offer_authorization_receipt(
    program: &ProgramFinance,
    receipt: &PortalOfferAuthorizationReceipt,
) -> Result<(), EconomyError> {
    let request = PortalOfferAuthorizationRequest {
        source_quote_id: receipt.source_quote_id.clone(),
        offer_id: receipt.offer_id.clone(),
        player_id: receipt.player_id.clone(),
        origin_program_id: receipt.origin_program_id.clone(),
        destination_program_id: receipt.destination_program_id.clone(),
        destination_agreement: receipt.destination_agreement.clone(),
        old_agreement_id: receipt.old_agreement_id.clone(),
        completed_years: receipt.completed_years,
        institutional_guarantee: receipt.institutional_guarantee,
        collective_guarantee: receipt.collective_guarantee,
        estimated_endorsement_opportunity: receipt.estimated_endorsement_opportunity,
        required_old_program_buyout: receipt.required_old_program_buyout,
        term_years: receipt.term_years,
        authorization_day: receipt.authorization_day,
        valid_through_day: receipt.valid_through_day,
    };
    if receipt.schema_version != ECONOMY_SCHEMA_VERSION
        || receipt.destination_program_id != program.program_id
        || receipt.destination_agreement_id != receipt.destination_agreement.id
        || receipt.season != receipt.destination_agreement.start_season
        || receipt.authorization_day > receipt.valid_through_day
        || !valid_digest(&receipt.source_state_digest)
        || receipt.authorization_digest != portal_offer_authorization_digest(receipt)
        || validate_portal_offer_request(&request).is_err()
    {
        return Err(EconomyError::InvalidModel(format!(
            "portal offer authorization {} is malformed",
            receipt.source_quote_id
        )));
    }

    let reserve_postings = portal_offer_reservation_postings(receipt)?;
    let reserve_key = portal_offer_reserve_event_key(&receipt.source_quote_id);
    let reserve_entry = program
        .ledger
        .entries
        .iter()
        .find(|entry| entry.event_key == reserve_key);
    if reserve_postings.is_empty() {
        if reserve_entry.is_some() {
            return Err(EconomyError::InvalidModel(
                "zero-value portal authorization has an unexpected reservation posting".to_owned(),
            ));
        }
    } else if reserve_entry.is_none_or(|entry| {
        entry.id != reserve_key
            || entry.season != receipt.season
            || entry.narrative != portal_offer_reservation_narrative(receipt)
            || entry.postings != reserve_postings
    }) {
        return Err(EconomyError::InvalidModel(format!(
            "portal offer authorization {} lacks its exact balanced reservation",
            receipt.source_quote_id
        )));
    }

    let settlement = program
        .portal_offer_settlements
        .values()
        .find(|settlement| settlement.source_quote_id == receipt.source_quote_id);
    match receipt.status {
        PortalOfferAuthorizationStatus::Open => {
            if settlement.is_some() {
                return Err(EconomyError::InvalidModel(
                    "open portal authorization already owns a settlement".to_owned(),
                ));
            }
        }
        PortalOfferAuthorizationStatus::Settled => {
            if settlement.is_none() {
                return Err(EconomyError::InvalidModel(
                    "settled portal authorization lacks its settlement receipt".to_owned(),
                ));
            }
        }
        PortalOfferAuthorizationStatus::Expired => {
            if settlement.is_some() {
                return Err(EconomyError::InvalidModel(
                    "expired portal authorization cannot own a settlement".to_owned(),
                ));
            }
            let release_key = portal_offer_expire_event_key(&receipt.source_quote_id);
            let release_postings = portal_offer_release_postings(receipt)?;
            let release_entry = program
                .ledger
                .entries
                .iter()
                .find(|entry| entry.event_key == release_key);
            if release_postings.is_empty() {
                if release_entry.is_some() {
                    return Err(EconomyError::InvalidModel(
                        "zero-value expired portal offer has an unexpected release".to_owned(),
                    ));
                }
            } else if release_entry.is_none_or(|entry| {
                entry.id != release_key
                    || entry.season != receipt.season.saturating_add(1)
                    || entry.narrative != portal_offer_release_narrative(receipt, "rollover expiry")
                    || entry.postings != release_postings
            }) {
                return Err(EconomyError::InvalidModel(
                    "expired portal authorization lacks its exact release posting".to_owned(),
                ));
            }
        }
    }
    Ok(())
}

fn validate_portal_offer_settlement_receipt(
    program: &ProgramFinance,
    receipt: &PortalOfferSettlementReceipt,
) -> Result<(), EconomyError> {
    let authorization = program
        .portal_offer_authorizations
        .get(&receipt.source_quote_id)
        .ok_or_else(|| {
            EconomyError::InvalidModel(
                "portal settlement lacks its authorization receipt".to_owned(),
            )
        })?;
    let release_postings = portal_offer_release_postings(authorization)?;
    let release_key = portal_offer_settle_event_key(&receipt.settlement_event_id);
    let release_entry = program
        .ledger
        .entries
        .iter()
        .find(|entry| entry.event_key == release_key);
    if receipt.schema_version != ECONOMY_SCHEMA_VERSION
        || authorization.status != PortalOfferAuthorizationStatus::Settled
        || receipt.source_revision < authorization.source_revision
        || !valid_digest(&receipt.source_state_digest)
        || receipt.offer_id != authorization.offer_id
        || receipt.player_id != authorization.player_id
        || receipt.origin_program_id != authorization.origin_program_id
        || receipt.destination_program_id != authorization.destination_program_id
        || receipt.destination_agreement_id != authorization.destination_agreement_id
        || receipt.old_agreement_id != authorization.old_agreement_id
        || receipt.season != authorization.season
        || receipt.settlement_day > authorization.valid_through_day
        || receipt.settlement_digest != portal_offer_settlement_digest(receipt)
        || !agreement_matches_authorized_offer(program, &authorization.destination_agreement)
    {
        return Err(EconomyError::InvalidModel(format!(
            "portal settlement {} is malformed",
            receipt.settlement_event_id
        )));
    }
    if release_postings.is_empty() {
        if release_entry.is_some() {
            return Err(EconomyError::InvalidModel(
                "zero-value portal settlement has an unexpected release posting".to_owned(),
            ));
        }
    } else if release_entry.is_none_or(|entry| {
        entry.id != release_key
            || entry.season != receipt.season
            || entry.narrative != portal_offer_release_narrative(authorization, "settlement")
            || entry.postings != release_postings
    }) {
        return Err(EconomyError::InvalidModel(
            "portal settlement lacks its exact reservation release".to_owned(),
        ));
    }
    match (
        authorization.old_agreement_id.as_deref(),
        &receipt.transfer_outcome,
    ) {
        (Some(old_agreement_id), Some(outcome))
            if outcome.old_agreement_id == old_agreement_id
                && outcome.new_agreement_id == authorization.destination_agreement_id
                && outcome.required_buyout == authorization.required_old_program_buyout
                && outcome.new_guarantee
                    == checked_add(
                        authorization.institutional_guarantee,
                        authorization.collective_guarantee,
                    )? => {}
        (None, None) => {}
        _ => {
            return Err(EconomyError::InvalidModel(
                "portal settlement outcome does not match its old-agreement authority".to_owned(),
            ));
        }
    }
    Ok(())
}

fn agreement_matches_authorized_offer(
    program: &ProgramFinance,
    offered: &PlayerCompensationAgreement,
) -> bool {
    let Some(actual) = program
        .ledger
        .entries
        .iter()
        .find(|entry| entry.event_key == format!("agreement-sign:{}", offered.id))
    else {
        return false;
    };
    actual.season == offered.start_season
}

fn agreement_contract_terms_match(
    actual: &PlayerCompensationAgreement,
    offered: &PlayerCompensationAgreement,
) -> bool {
    actual.schema_version == offered.schema_version
        && actual.id == offered.id
        && actual.player_id == offered.player_id
        && actual.program_id == offered.program_id
        && actual.start_season == offered.start_season
        && actual.terms == offered.terms
        && actual.guaranteed == offered.guaranteed
        && actual.buyout == offered.buyout
        && actual.coach_change_clause == offered.coach_change_clause
}

fn valid_external_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 96
        && value.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'-' | b'_' | b'.' | b':')
        })
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn validate_program(program: &ProgramFinance) -> Result<(), EconomyError> {
    validate_schema(program.schema_version)?;
    if program.program_id.is_empty() {
        return Err(EconomyError::InvalidModel(
            "program id must be non-empty".to_owned(),
        ));
    }
    program.ledger.validate()?;
    for required in [
        CASH_OPERATING,
        CASH_INSTITUTIONAL,
        CASH_COLLECTIVE,
        OPENING_EQUITY,
        GUARANTEE_EXPENSE,
        GUARANTEE_LIABILITY_INSTITUTIONAL,
        GUARANTEE_LIABILITY_COLLECTIVE,
        BUYOUT_EXPENSE,
        BUYOUT_INCOME,
    ] {
        if !program.ledger.accounts.contains_key(required) {
            return Err(EconomyError::InvalidModel(format!(
                "program {} ledger lacks required account {required}",
                program.program_id
            )));
        }
    }
    for (season, budget) in &program.budgets {
        if season != &budget.season
            || [
                budget.institutional_allocation,
                budget.collective_allocation,
                budget.recruiting_reserve,
                budget.retention_reserve,
            ]
            .into_iter()
            .any(|amount| amount < 0)
        {
            return Err(EconomyError::InvalidModel(format!(
                "program {} has an invalid season budget",
                program.program_id
            )));
        }
    }
    for (source_quote_id, receipt) in &program.facility_capital_authorizations {
        if source_quote_id != &receipt.source_quote_id {
            return Err(EconomyError::InvalidModel(format!(
                "facility authorization map key {source_quote_id} does not match its receipt"
            )));
        }
        validate_facility_capital_receipt(program, receipt)?;
    }
    for entry in program.ledger.entries.iter().filter(|entry| {
        entry.event_key.starts_with(FACILITY_CAPITAL_EVENT_PREFIX)
            || entry
                .event_key
                .starts_with(FACILITY_MAINTENANCE_EVENT_PREFIX)
    }) {
        let source_quote_id = entry
            .event_key
            .strip_prefix(FACILITY_CAPITAL_EVENT_PREFIX)
            .or_else(|| {
                entry
                    .event_key
                    .strip_prefix(FACILITY_MAINTENANCE_EVENT_PREFIX)
            })
            .expect("facility event prefix checked above");
        if !program
            .facility_capital_authorizations
            .contains_key(source_quote_id)
        {
            return Err(EconomyError::InvalidModel(format!(
                "facility capital ledger event {} has no authorization receipt",
                entry.event_key
            )));
        }
    }
    for (source_quote_id, receipt) in &program.coach_employment_authorizations {
        if source_quote_id != &receipt.source_quote_id {
            return Err(EconomyError::InvalidModel(format!(
                "coach employment map key {source_quote_id} does not match its receipt"
            )));
        }
        validate_coach_employment_receipt(program, receipt)?;
    }
    for entry in program
        .ledger
        .entries
        .iter()
        .filter(|entry| entry.event_key.starts_with(COACH_EMPLOYMENT_EVENT_PREFIX))
    {
        let source_quote_id = entry
            .event_key
            .strip_prefix(COACH_EMPLOYMENT_EVENT_PREFIX)
            .expect("coach employment event prefix checked above");
        if !program
            .coach_employment_authorizations
            .contains_key(source_quote_id)
        {
            return Err(EconomyError::InvalidModel(format!(
                "coach employment ledger event {} has no authorization receipt",
                entry.event_key
            )));
        }
    }
    for (event_id, receipt) in &program.coach_employment_payments {
        if event_id != &receipt.payment_event_id {
            return Err(EconomyError::InvalidModel(format!(
                "coach salary map key {event_id} does not match its receipt"
            )));
        }
        validate_coach_employment_payment_receipt(program, receipt)?;
    }
    for entry in program
        .ledger
        .entries
        .iter()
        .filter(|entry| entry.event_key.starts_with(COACH_SALARY_EVENT_PREFIX))
    {
        let event_id = entry
            .event_key
            .strip_prefix(COACH_SALARY_EVENT_PREFIX)
            .expect("coach salary event prefix checked above");
        if !program.coach_employment_payments.contains_key(event_id) {
            return Err(EconomyError::InvalidModel(format!(
                "coach salary ledger event {} has no payment receipt",
                entry.event_key
            )));
        }
    }
    for (event_id, receipt) in &program.coach_separation_settlements {
        if event_id != &receipt.settlement_event_id {
            return Err(EconomyError::InvalidModel(format!(
                "coach separation map key {event_id} does not match its receipt"
            )));
        }
        validate_coach_separation_receipt(program, receipt)?;
    }
    for entry in program
        .ledger
        .entries
        .iter()
        .filter(|entry| entry.event_key.starts_with(COACH_SEPARATION_EVENT_PREFIX))
    {
        let event_id = entry
            .event_key
            .strip_prefix(COACH_SEPARATION_EVENT_PREFIX)
            .expect("coach separation event prefix checked above");
        if !program.coach_separation_settlements.contains_key(event_id) {
            return Err(EconomyError::InvalidModel(format!(
                "coach separation ledger event {} has no settlement receipt",
                entry.event_key
            )));
        }
    }
    for (source_quote_id, receipt) in &program.portal_offer_authorizations {
        if source_quote_id != &receipt.source_quote_id {
            return Err(EconomyError::InvalidModel(format!(
                "portal offer map key {source_quote_id} does not match its receipt"
            )));
        }
        validate_portal_offer_authorization_receipt(program, receipt)?;
    }
    for (event_id, receipt) in &program.portal_offer_settlements {
        if event_id != &receipt.settlement_event_id {
            return Err(EconomyError::InvalidModel(format!(
                "portal settlement map key {event_id} does not match its receipt"
            )));
        }
        validate_portal_offer_settlement_receipt(program, receipt)?;
    }
    for entry in &program.ledger.entries {
        if let Some(source_quote_id) = entry
            .event_key
            .strip_prefix(PORTAL_OFFER_RESERVE_EVENT_PREFIX)
            && !program
                .portal_offer_authorizations
                .contains_key(source_quote_id)
        {
            return Err(EconomyError::InvalidModel(format!(
                "portal reservation event {} has no authorization",
                entry.event_key
            )));
        }
        if let Some(event_id) = entry
            .event_key
            .strip_prefix(PORTAL_OFFER_SETTLE_EVENT_PREFIX)
            && !program.portal_offer_settlements.contains_key(event_id)
        {
            return Err(EconomyError::InvalidModel(format!(
                "portal settlement release {} has no receipt",
                entry.event_key
            )));
        }
        if let Some(source_quote_id) = entry
            .event_key
            .strip_prefix(PORTAL_OFFER_EXPIRE_EVENT_PREFIX)
            && program
                .portal_offer_authorizations
                .get(source_quote_id)
                .is_none_or(|receipt| receipt.status != PortalOfferAuthorizationStatus::Expired)
        {
            return Err(EconomyError::InvalidModel(format!(
                "portal expiry release {} has no expired authorization",
                entry.event_key
            )));
        }
    }
    let open_institutional = program
        .portal_offer_authorizations
        .values()
        .filter(|receipt| receipt.status == PortalOfferAuthorizationStatus::Open)
        .try_fold(0, |total, receipt| {
            checked_add(total, receipt.institutional_guarantee)
        })?;
    let open_collective = program
        .portal_offer_authorizations
        .values()
        .filter(|receipt| receipt.status == PortalOfferAuthorizationStatus::Open)
        .try_fold(0, |total, receipt| {
            checked_add(total, receipt.collective_guarantee)
        })?;
    let open_buyout = program
        .portal_offer_authorizations
        .values()
        .filter(|receipt| receipt.status == PortalOfferAuthorizationStatus::Open)
        .try_fold(0, |total, receipt| {
            checked_add(total, receipt.required_old_program_buyout)
        })?;
    let open_guarantees = checked_add(open_institutional, open_collective)?;
    for (account_id, expected) in [
        (PORTAL_GUARANTEE_RESERVE_ASSET, open_guarantees),
        (PORTAL_GUARANTEE_RESERVE_INSTITUTIONAL, open_institutional),
        (PORTAL_GUARANTEE_RESERVE_COLLECTIVE, open_collective),
        (PORTAL_BUYOUT_ESCROW_ASSET, open_buyout),
    ] {
        let actual = if program.ledger.accounts.contains_key(account_id) {
            program.ledger.account_balance(account_id)?
        } else {
            0
        };
        if actual != expected {
            return Err(EconomyError::InvalidModel(format!(
                "portal reservation account {account_id} balance {actual} does not reconcile to {expected}"
            )));
        }
    }
    validate_market(&program.endorsement_market)?;
    Ok(())
}

fn validate_agreement(agreement: &PlayerCompensationAgreement) -> Result<(), EconomyError> {
    validate_schema(agreement.schema_version)?;
    let term = agreement.terms.term_years();
    if agreement.id.is_empty()
        || agreement.player_id.is_empty()
        || agreement.program_id.is_empty()
        || !agreement.guaranteed
        || !(1..=4).contains(&term)
        || agreement.terms.collective_annual.len() != term
        || agreement
            .terms
            .institutional_annual
            .iter()
            .chain(&agreement.terms.collective_annual)
            .any(|amount| *amount < 0)
        || agreement
            .paid_year_indices
            .iter()
            .any(|index| usize::from(*index) >= term)
        || agreement.liability_suspended_on_transfer < 0
    {
        return Err(EconomyError::InvalidModel(format!(
            "agreement {} has invalid identity, term, guarantee, or payment state",
            agreement.id
        )));
    }
    validate_buyout_clause(&agreement.buyout)?;
    validate_coach_clause(&agreement.coach_change_clause)?;
    for (index, history) in agreement.history.iter().enumerate() {
        if history.sequence != u32::try_from(index).map_err(|_| EconomyError::MoneyOverflow)?
            || history.event.is_empty()
            || history.explanation.is_empty()
            || history.amount < 0
        {
            return Err(EconomyError::InvalidModel(format!(
                "agreement {} has invalid contract history",
                agreement.id
            )));
        }
    }
    Ok(())
}

fn validate_market(market: &ProgramEndorsementMarket) -> Result<(), EconomyError> {
    validate_schema(market.schema_version)?;
    validate_drivers(&market.drivers)?;
    if market.base_annual_potential < 0 || market.current_annual_potential < 0 {
        return Err(EconomyError::InvalidModel(
            "endorsement potential cannot be negative".to_owned(),
        ));
    }
    for (deal_id, deal) in &market.signed_deals {
        if deal_id != &deal.id {
            return Err(EconomyError::InvalidModel(
                "endorsement deal map key does not match embedded id".to_owned(),
            ));
        }
        validate_deal(deal)?;
    }
    for (index, checkpoint) in market.history.iter().enumerate() {
        if checkpoint.sequence != u32::try_from(index).map_err(|_| EconomyError::MoneyOverflow)?
            || [
                checkpoint.previous_potential,
                checkpoint.target_potential,
                checkpoint.resulting_potential,
                checkpoint.occupied_signed_deals,
                checkpoint.unused_opportunity,
            ]
            .into_iter()
            .any(|amount| amount < 0)
        {
            return Err(EconomyError::InvalidModel(
                "endorsement checkpoint is invalid".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_deal(deal: &EndorsementDeal) -> Result<(), EconomyError> {
    validate_schema(deal.schema_version)?;
    if deal.id.is_empty()
        || deal.player_id.is_empty()
        || deal.annual_value < 0
        || deal.term_years == 0
        || !deal.signed
    {
        return Err(EconomyError::InvalidModel(
            "signed endorsement deal is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_drivers(drivers: &EndorsementDrivers) -> Result<(), EconomyError> {
    if [
        drivers.fan_engagement,
        drivers.exposure,
        drivers.recent_success,
        drivers.marketing_quality,
        drivers.reputation,
        drivers.star_power,
    ]
    .into_iter()
    .any(|value| value > 1_000)
    {
        return Err(EconomyError::InvalidModel(
            "endorsement drivers must be between 0 and 1,000".to_owned(),
        ));
    }
    Ok(())
}

fn validate_marketability(marketability: &PlayerMarketability) -> Result<(), EconomyError> {
    if [
        marketability.performance,
        marketability.projected_role,
        marketability.popularity,
        marketability.media_appeal,
        marketability.draft_attention,
        marketability.local_connection,
        marketability.conversion_confidence,
    ]
    .into_iter()
    .any(|value| value > 1_000)
        || marketability.categories.is_empty()
    {
        return Err(EconomyError::InvalidModel(
            "player marketability scores and sponsor categories are invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_buyout_clause(clause: &BuyoutClause) -> Result<(), EconomyError> {
    match clause {
        BuyoutClause::RemainingPercent { basis_points } if *basis_points > 10_000 => {
            Err(EconomyError::InvalidModel(
                "buyout percentage cannot exceed remaining guarantee".to_owned(),
            ))
        }
        BuyoutClause::Fixed { amount } if *amount < 0 => Err(EconomyError::InvalidModel(
            "fixed buyout cannot be negative".to_owned(),
        )),
        _ => Ok(()),
    }
}

fn validate_coach_clause(clause: &CoachChangeClause) -> Result<(), EconomyError> {
    match clause {
        CoachChangeClause::EliminateIfNamedCoachLeaves { coach_id } if coach_id.is_empty() => Err(
            EconomyError::InvalidModel("coach-change clause requires a named coach".to_owned()),
        ),
        CoachChangeClause::SetPercentIfNamedCoachLeaves {
            coach_id,
            basis_points,
        } if coach_id.is_empty() || *basis_points > 10_000 => Err(EconomyError::InvalidModel(
            "coach-change percentage clause is invalid".to_owned(),
        )),
        _ => Ok(()),
    }
}

fn posting_totals(
    postings: &[Posting],
    accounts: &BTreeMap<String, LedgerAccount>,
) -> Result<(Money, Money), EconomyError> {
    let mut debits = 0_i128;
    let mut credits = 0_i128;
    for posting in postings {
        if posting.amount <= 0 || !accounts.contains_key(&posting.account_id) {
            return Err(EconomyError::InvalidModel(
                "journal postings require existing accounts and positive amounts".to_owned(),
            ));
        }
        match posting.side {
            PostingSide::Debit => debits += i128::from(posting.amount),
            PostingSide::Credit => credits += i128::from(posting.amount),
        }
    }
    Ok((
        Money::try_from(debits).map_err(|_| EconomyError::MoneyOverflow)?,
        Money::try_from(credits).map_err(|_| EconomyError::MoneyOverflow)?,
    ))
}

fn ledger_account(
    id: &str,
    name: &str,
    class: AccountClass,
    restricted_source: Option<ResourceSource>,
) -> LedgerAccount {
    LedgerAccount {
        id: id.to_owned(),
        name: name.to_owned(),
        class,
        restricted_source,
    }
}

fn cash_account(source: ResourceSource) -> Result<&'static str, EconomyError> {
    match source {
        ResourceSource::Operating => Ok(CASH_OPERATING),
        ResourceSource::Institutional => Ok(CASH_INSTITUTIONAL),
        ResourceSource::Collective => Ok(CASH_COLLECTIVE),
    }
}

fn liability_account(source: ResourceSource) -> Result<&'static str, EconomyError> {
    match source {
        ResourceSource::Institutional => Ok(GUARANTEE_LIABILITY_INSTITUTIONAL),
        ResourceSource::Collective => Ok(GUARANTEE_LIABILITY_COLLECTIVE),
        ResourceSource::Operating => Err(EconomyError::InvalidModel(
            "operating resources cannot carry player guarantee liability".to_owned(),
        )),
    }
}

fn source_label(source: ResourceSource) -> &'static str {
    match source {
        ResourceSource::Operating => "operating",
        ResourceSource::Institutional => "institutional",
        ResourceSource::Collective => "collective",
    }
}

fn clause_buyout(clause: &BuyoutClause, remaining: Money) -> Result<Money, EconomyError> {
    match clause {
        BuyoutClause::None => Ok(0),
        BuyoutClause::RemainingPercent { basis_points } => {
            mul_basis_points(remaining, *basis_points)
        }
        BuyoutClause::Fixed { amount } => Ok((*amount).min(remaining)),
    }
}

fn coach_clause_matches(clause: &CoachChangeClause, coach_id: &str) -> bool {
    match clause {
        CoachChangeClause::None => false,
        CoachChangeClause::EliminateIfNamedCoachLeaves { coach_id: named }
        | CoachChangeClause::SetPercentIfNamedCoachLeaves {
            coach_id: named, ..
        } => named == coach_id,
    }
}

fn unpaid_source_after(values: &[Money], completed_years: u8) -> Money {
    values
        .iter()
        .skip(usize::from(completed_years))
        .fold(0, |total, value| total.saturating_add(*value))
}

fn remaining_unpaid(agreement: &PlayerCompensationAgreement) -> Result<Money, EconomyError> {
    let mut total = 0;
    for year_index in 0..agreement.terms.term_years() {
        if !agreement
            .paid_year_indices
            .contains(&u8::try_from(year_index).map_err(|_| EconomyError::MoneyOverflow)?)
        {
            total = checked_add(total, agreement.terms.annual_guarantee(year_index))?;
        }
    }
    Ok(total)
}

fn agreement_outstanding(agreement: &PlayerCompensationAgreement, source: ResourceSource) -> Money {
    if !matches!(
        agreement.status,
        AgreementStatus::Active | AgreementStatus::Released
    ) {
        return 0;
    }
    let values = match source {
        ResourceSource::Institutional => &agreement.terms.institutional_annual,
        ResourceSource::Collective => &agreement.terms.collective_annual,
        ResourceSource::Operating => return 0,
    };
    values
        .iter()
        .enumerate()
        .filter(|(index, _)| {
            u8::try_from(*index)
                .ok()
                .is_some_and(|index| !agreement.paid_year_indices.contains(&index))
        })
        .fold(0, |total, (_, amount)| total.saturating_add(*amount))
}

fn next_history_sequence(agreement: &PlayerCompensationAgreement) -> u32 {
    u32::try_from(agreement.history.len()).unwrap_or(u32::MAX)
}

fn checked_add(left: Money, right: Money) -> Result<Money, EconomyError> {
    left.checked_add(right).ok_or(EconomyError::MoneyOverflow)
}

fn checked_sum(values: impl IntoIterator<Item = Money>) -> Result<Money, EconomyError> {
    values.into_iter().try_fold(0, checked_add)
}

fn checked_mul_div(
    amount: Money,
    numerator: i128,
    denominator: i128,
) -> Result<Money, EconomyError> {
    if denominator == 0 {
        return Err(EconomyError::InvalidModel(
            "money calculation denominator cannot be zero".to_owned(),
        ));
    }
    let result = i128::from(amount)
        .checked_mul(numerator)
        .ok_or(EconomyError::MoneyOverflow)?
        / denominator;
    Money::try_from(result).map_err(|_| EconomyError::MoneyOverflow)
}

fn mul_basis_points(amount: Money, basis_points: u16) -> Result<Money, EconomyError> {
    checked_mul_div(amount, i128::from(basis_points), BASIS_POINTS)
}

fn money_factor(factor: &str, amount: Money, explanation: &str) -> MoneyContribution {
    MoneyContribution {
        factor: factor.to_owned(),
        amount,
        explanation: explanation.to_owned(),
    }
}

fn validate_schema(actual: u16) -> Result<(), EconomyError> {
    if actual != ECONOMY_SCHEMA_VERSION {
        return Err(EconomyError::SchemaMismatch {
            expected: ECONOMY_SCHEMA_VERSION,
            actual,
        });
    }
    Ok(())
}
