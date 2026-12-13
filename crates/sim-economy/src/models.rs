use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use sim_models::{ProgramId, SeasonId};

use crate::ECONOMY_SCHEMA_VERSION;

/// Integer cents. Floating-point money is intentionally absent from this domain.
pub type Money = i64;
pub type Season = u16;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ResourceSource {
    Operating,
    Institutional,
    Collective,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AccountClass {
    Asset,
    Liability,
    Expense,
    Income,
    Equity,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PostingSide {
    Debit,
    Credit,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LedgerAccount {
    pub id: String,
    pub name: String,
    pub class: AccountClass,
    pub restricted_source: Option<ResourceSource>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Posting {
    pub account_id: String,
    pub side: PostingSide,
    pub amount: Money,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JournalEntry {
    pub id: String,
    pub event_key: String,
    pub season: Season,
    pub narrative: String,
    pub postings: Vec<Posting>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ledger {
    pub schema_version: u16,
    pub accounts: BTreeMap<String, LedgerAccount>,
    pub entries: Vec<JournalEntry>,
    pub event_keys: BTreeSet<String>,
}

impl Default for Ledger {
    fn default() -> Self {
        Self {
            schema_version: ECONOMY_SCHEMA_VERSION,
            accounts: BTreeMap::new(),
            entries: Vec::new(),
            event_keys: BTreeSet::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BudgetPurpose {
    Acquisition,
    Retention,
    ExistingObligation,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeasonBudget {
    pub season: Season,
    pub institutional_allocation: Money,
    pub collective_allocation: Money,
    pub recruiting_reserve: Money,
    pub retention_reserve: Money,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CapChargeKind {
    AgreementGuarantee,
    IncomingBuyout,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CapCharge {
    pub id: String,
    pub season: Season,
    pub source: ResourceSource,
    pub amount: Money,
    pub kind: CapChargeKind,
    pub agreement_id: Option<String>,
    pub locked: bool,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "clause")]
pub enum BuyoutClause {
    None,
    RemainingPercent { basis_points: u16 },
    Fixed { amount: Money },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "clause")]
pub enum CoachChangeClause {
    None,
    EliminateIfNamedCoachLeaves { coach_id: String },
    SetPercentIfNamedCoachLeaves { coach_id: String, basis_points: u16 },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgreementTerms {
    pub institutional_annual: Vec<Money>,
    pub collective_annual: Vec<Money>,
}

impl AgreementTerms {
    pub fn term_years(&self) -> usize {
        self.institutional_annual.len()
    }

    pub fn annual_guarantee(&self, year_index: usize) -> Money {
        self.institutional_annual[year_index].saturating_add(self.collective_annual[year_index])
    }

    pub fn total_guarantee(&self) -> Money {
        self.institutional_annual
            .iter()
            .chain(&self.collective_annual)
            .fold(0, |total, amount| total.saturating_add(*amount))
    }

    pub fn remaining_guarantee(&self, completed_years: usize) -> Money {
        self.institutional_annual
            .iter()
            .skip(completed_years)
            .chain(self.collective_annual.iter().skip(completed_years))
            .fold(0, |total, amount| total.saturating_add(*amount))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AgreementStatus {
    Offered,
    Active,
    Completed,
    Transferred,
    Released,
    Terminated,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContractHistoryEntry {
    pub sequence: u32,
    pub season: Season,
    pub event: String,
    pub amount: Money,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlayerCompensationAgreement {
    pub schema_version: u16,
    pub id: String,
    pub player_id: String,
    pub program_id: String,
    pub start_season: Season,
    pub terms: AgreementTerms,
    pub guaranteed: bool,
    pub buyout: BuyoutClause,
    pub coach_change_clause: CoachChangeClause,
    pub status: AgreementStatus,
    pub paid_year_indices: BTreeSet<u8>,
    pub liability_suspended_on_transfer: Money,
    pub history: Vec<ContractHistoryEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SponsorCategory {
    LocalAdvertising,
    Appearances,
    SocialContent,
    Camps,
    RegionalPartnership,
    NationalSponsorship,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DealPortability {
    ProgramMarketDependent,
    PortableNational,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EndorsementDeal {
    pub schema_version: u16,
    pub id: String,
    pub player_id: String,
    pub category: SponsorCategory,
    pub annual_value: Money,
    pub term_years: u8,
    pub portability: DealPortability,
    pub signed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EndorsementDrivers {
    pub fan_engagement: u16,
    pub exposure: u16,
    pub recent_success: u16,
    pub marketing_quality: u16,
    pub reputation: u16,
    pub star_power: u16,
}

impl Default for EndorsementDrivers {
    fn default() -> Self {
        Self {
            fan_engagement: 500,
            exposure: 500,
            recent_success: 500,
            marketing_quality: 500,
            reputation: 500,
            star_power: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MoneyContribution {
    pub factor: String,
    pub amount: Money,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EndorsementMarketCheckpoint {
    pub sequence: u32,
    pub previous_potential: Money,
    pub target_potential: Money,
    pub resulting_potential: Money,
    pub occupied_signed_deals: Money,
    pub unused_opportunity: Money,
    pub contributions: Vec<MoneyContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramEndorsementMarket {
    pub schema_version: u16,
    pub base_annual_potential: Money,
    pub current_annual_potential: Money,
    pub drivers: EndorsementDrivers,
    pub signed_deals: BTreeMap<String, EndorsementDeal>,
    pub history: Vec<EndorsementMarketCheckpoint>,
}

impl ProgramEndorsementMarket {
    pub fn signed_occupied(&self) -> Money {
        self.signed_deals
            .values()
            .filter(|deal| deal.signed)
            .fold(0, |total, deal| total.saturating_add(deal.annual_value))
    }

    pub fn unused_opportunity(&self) -> Money {
        self.current_annual_potential
            .saturating_sub(self.signed_occupied())
            .max(0)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlayerMarketability {
    pub performance: u16,
    pub projected_role: u16,
    pub popularity: u16,
    pub media_appeal: u16,
    pub draft_attention: u16,
    pub local_connection: u16,
    pub conversion_confidence: u16,
    pub categories: Vec<SponsorCategory>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EndorsementOpportunityEstimate {
    pub player_id: String,
    pub program_id: String,
    pub available_opportunity: Money,
    pub market_share_basis_points: u16,
    pub conversion_basis_points: u16,
    pub saturation_basis_points: u16,
    pub estimated_annual_opportunity: Money,
    pub explanations: Vec<MoneyContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransferRiskSignal {
    pub player_id: String,
    pub agreement_id: String,
    pub factor: String,
    pub contribution: i32,
    pub explanation: String,
}

/// A persisted, tamper-evident witness that a facility quote consumed cash.
///
/// The quote-shaped fields (`source_quote_id` through `valid_through_day`) map
/// directly onto Programs' `ResourceAuthorizationQuote`. The remaining fields
/// bind that quote to the exact Economy owner, restricted cash source, season,
/// and balanced ledger event.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityCapitalAuthorizationReceipt {
    pub schema_version: u16,
    pub source_quote_id: String,
    pub source_revision: u64,
    pub source_state_digest: String,
    pub payload_hash: String,
    pub amount: Money,
    pub purpose: String,
    pub valid_through_day: u16,
    pub program_id: String,
    pub resource_source: ResourceSource,
    pub season: Season,
    pub authorization_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityCapitalAuthorizationRequest {
    pub source_quote_id: String,
    pub program_id: String,
    pub resource_source: ResourceSource,
    pub amount: Money,
    pub purpose: String,
    pub valid_through_day: u16,
}

/// Authenticated funding for the first season of an exact coaching contract.
///
/// The quote-shaped prefix maps directly onto Programs'
/// `ResourceAuthorizationQuote`; the remaining fields bind the quote to the
/// complete contract and its balanced Economy posting.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CoachEmploymentStatus {
    #[default]
    Active,
    Completed,
    Separated,
    Departed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachEmploymentAuthorizationReceipt {
    pub schema_version: u16,
    pub source_quote_id: String,
    pub source_revision: u64,
    pub source_state_digest: String,
    pub payload_hash: String,
    pub amount: Money,
    pub purpose: String,
    pub valid_through_day: u16,
    pub program_id: String,
    pub coach_id: String,
    pub contract_id: String,
    pub resource_source: ResourceSource,
    pub season: Season,
    pub authorization_day: u16,
    pub contract_start_season: Season,
    pub term_years: u8,
    pub annual_salary_quote: Money,
    pub buyout_quote: Money,
    #[serde(default)]
    pub paid_seasons: BTreeSet<Season>,
    #[serde(default)]
    pub status: CoachEmploymentStatus,
    pub authorization_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachEmploymentAuthorizationRequest {
    pub source_quote_id: String,
    pub program_id: String,
    pub coach_id: String,
    pub contract_id: String,
    pub resource_source: ResourceSource,
    pub contract_start_season: Season,
    pub term_years: u8,
    pub annual_salary_quote: Money,
    pub buyout_quote: Money,
    pub purpose: String,
    pub authorization_day: u16,
    pub valid_through_day: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachEmploymentPaymentReceipt {
    pub schema_version: u16,
    pub payment_event_id: String,
    pub employment_source_quote_id: String,
    pub source_revision: u64,
    pub source_state_digest: String,
    pub program_id: String,
    pub coach_id: String,
    pub contract_id: String,
    pub resource_source: ResourceSource,
    pub season: Season,
    pub payment_day: u16,
    pub amount: Money,
    pub contract_completed: bool,
    pub payment_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachEmploymentPaymentRequest {
    pub payment_event_id: String,
    pub employment_source_quote_id: String,
    pub program_id: String,
    pub coach_id: String,
    pub contract_id: String,
    pub season: Season,
    pub payment_day: u16,
}

/// Authenticated settlement of the buyout on a previously funded coaching
/// contract. A settlement has both a globally one-use quote identity for
/// Programs and a globally one-use financial event identity for Economy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachSeparationSettlementReceipt {
    pub schema_version: u16,
    pub source_quote_id: String,
    pub source_revision: u64,
    pub source_state_digest: String,
    pub payload_hash: String,
    pub amount: Money,
    pub purpose: String,
    pub valid_through_day: u16,
    pub settlement_event_id: String,
    pub employment_source_quote_id: String,
    pub program_id: String,
    pub coach_id: String,
    pub contract_id: String,
    pub resource_source: ResourceSource,
    pub season: Season,
    pub settlement_day: u16,
    pub contract_start_season: Season,
    pub term_years: u8,
    pub annual_salary_quote: Money,
    pub buyout_quote: Money,
    pub settlement_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachSeparationSettlementRequest {
    pub source_quote_id: String,
    pub settlement_event_id: String,
    pub employment_source_quote_id: String,
    pub program_id: String,
    pub coach_id: String,
    pub contract_id: String,
    pub resource_source: ResourceSource,
    pub contract_start_season: Season,
    pub term_years: u8,
    pub annual_salary_quote: Money,
    pub buyout_quote: Money,
    pub purpose: String,
    pub settlement_day: u16,
    pub valid_through_day: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PortalOfferAuthorizationStatus {
    Open,
    Settled,
    Expired,
}

/// An Economy-owned offer witness whose quote fields map losslessly onto
/// Careers' `FinancialTermsQuote`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalOfferAuthorizationReceipt {
    pub schema_version: u16,
    pub source_quote_id: String,
    pub institutional_guarantee: Money,
    pub collective_guarantee: Money,
    pub estimated_endorsement_opportunity: Money,
    pub required_old_program_buyout: Money,
    pub term_years: u8,
    pub valid_through_day: u16,
    pub source_revision: u64,
    pub source_state_digest: String,
    pub offer_id: String,
    pub player_id: String,
    pub origin_program_id: String,
    pub destination_program_id: String,
    pub destination_agreement_id: String,
    pub old_agreement_id: Option<String>,
    pub completed_years: Option<u8>,
    pub authorization_day: u16,
    pub season: Season,
    pub destination_agreement: PlayerCompensationAgreement,
    pub status: PortalOfferAuthorizationStatus,
    pub authorization_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalOfferAuthorizationRequest {
    pub source_quote_id: String,
    pub offer_id: String,
    pub player_id: String,
    pub origin_program_id: String,
    pub destination_program_id: String,
    pub destination_agreement: PlayerCompensationAgreement,
    pub old_agreement_id: Option<String>,
    pub completed_years: Option<u8>,
    pub institutional_guarantee: Money,
    pub collective_guarantee: Money,
    pub estimated_endorsement_opportunity: Money,
    pub required_old_program_buyout: Money,
    pub term_years: u8,
    pub authorization_day: u16,
    pub valid_through_day: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalOfferSettlementReceipt {
    pub schema_version: u16,
    pub settlement_event_id: String,
    pub source_quote_id: String,
    pub source_revision: u64,
    pub source_state_digest: String,
    pub offer_id: String,
    pub player_id: String,
    pub origin_program_id: String,
    pub destination_program_id: String,
    pub destination_agreement_id: String,
    pub old_agreement_id: Option<String>,
    pub season: Season,
    pub settlement_day: u16,
    pub transfer_outcome: Option<TransferOutcome>,
    pub settlement_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalOfferSettlementRequest {
    pub settlement_event_id: String,
    pub source_quote_id: String,
    pub settlement_day: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramFinance {
    pub schema_version: u16,
    pub program_id: String,
    pub ledger: Ledger,
    pub budgets: BTreeMap<Season, SeasonBudget>,
    pub cap_charges: Vec<CapCharge>,
    pub endorsement_market: ProgramEndorsementMarket,
    pub transfer_risk_signals: Vec<TransferRiskSignal>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub facility_capital_authorizations: BTreeMap<String, FacilityCapitalAuthorizationReceipt>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub coach_employment_authorizations: BTreeMap<String, CoachEmploymentAuthorizationReceipt>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub coach_employment_payments: BTreeMap<String, CoachEmploymentPaymentReceipt>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub coach_separation_settlements: BTreeMap<String, CoachSeparationSettlementReceipt>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub portal_offer_authorizations: BTreeMap<String, PortalOfferAuthorizationReceipt>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub portal_offer_settlements: BTreeMap<String, PortalOfferSettlementReceipt>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EconomyRules {
    pub incoming_buyout_counts_against_institutional_cap: bool,
    pub received_buyout_restores_institutional_cap: bool,
}

impl Default for EconomyRules {
    fn default() -> Self {
        Self {
            incoming_buyout_counts_against_institutional_cap: true,
            received_buyout_restores_institutional_cap: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EconomyProductionContext {
    pub season_id: SeasonId,
    pub season_year: Season,
    pub user_program_id: ProgramId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EconomyState {
    pub schema_version: u16,
    pub simulation_version: String,
    pub seed: u64,
    #[serde(default, skip_serializing_if = "is_zero_revision")]
    pub revision: u64,
    pub current_season: Season,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub production_context: Option<EconomyProductionContext>,
    pub rules: EconomyRules,
    pub programs: BTreeMap<String, ProgramFinance>,
    pub agreements: BTreeMap<String, PlayerCompensationAgreement>,
}

const fn is_zero_revision(revision: &u64) -> bool {
    *revision == 0
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AffordabilityBreakdown {
    pub program_id: String,
    pub season: Season,
    pub source: ResourceSource,
    pub allocation: Money,
    pub charged: Money,
    pub protected_reserve: Money,
    pub available: Money,
    pub requested: Money,
    pub affordable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BuyoutQuote {
    pub agreement_id: String,
    pub completed_years: u8,
    pub remaining_guaranteed_value: Money,
    pub base_buyout: Money,
    pub effective_buyout: Money,
    pub clause_explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransferOutcome {
    pub old_agreement_id: String,
    pub new_agreement_id: String,
    pub remaining_old_guarantee: Money,
    pub required_buyout: Money,
    pub old_liability_suspended: Money,
    pub old_program_cap_restored: Money,
    pub new_guarantee: Money,
    pub explanations: Vec<MoneyContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransferRequest {
    pub old_agreement_id: String,
    pub completed_years: u8,
    pub new_agreement: PlayerCompensationAgreement,
    pub payer_source: ResourceSource,
    pub recipient_source: ResourceSource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContractExitOutcome {
    pub agreement_id: String,
    pub player_owed_buyout: Money,
    pub remaining_program_liability: Money,
    pub flexibility_restored: Money,
    pub explanations: Vec<MoneyContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransferAcquisitionQuote {
    pub required_buyout: Money,
    pub institutional_guarantee: Money,
    pub collective_guarantee: Money,
    pub estimated_endorsement_opportunity: Money,
    pub guaranteed_acquisition_commitment: Money,
    pub expected_total_player_value: Money,
    pub explanations: Vec<MoneyContribution>,
}
