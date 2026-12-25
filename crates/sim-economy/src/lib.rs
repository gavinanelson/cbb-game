//! Deterministic, headless economy, NIL, and contract domain.

pub mod engine;
pub mod fixtures;
pub mod models;
pub mod production;

pub use engine::{
    EconomyAction, EconomyActionResult, EconomyError, EconomyPlan,
    coach_employment_authorization_digest, coach_employment_payment_digest,
    coach_employment_quote_payload_hash, coach_separation_quote_payload_hash,
    coach_separation_settlement_digest, facility_capital_authorization_digest,
    facility_capital_quote_payload_hash, portal_offer_authorization_digest,
    portal_offer_settlement_digest, transfer_acquisition_quote,
};
pub use fixtures::{
    as01_endorsement_growth_fixture, as02_saturation_fixture, as03_multiyear_buyout_fixture,
    as04_long_term_downside_fixture, as05_coach_change_fixture, canonical_agreement,
    canonical_endorsement_deal, canonical_program, dollars,
};
pub use models::*;
pub use production::{
    ProgramFinancialTier, conference_financial_tier, financial_tier, initialize_production_economy,
    rollover_production_economy,
};

pub const ECONOMY_SCHEMA_VERSION: u16 = 1;
