use std::collections::{BTreeMap, BTreeSet};

use crate::AI_SCHEMA_VERSION;
use crate::models::{
    AccountAllocation, AiActionKind, AiAuthoritySnapshot, AiBoundarySnapshot,
    CoachTendenciesSnapshot, DifficultySettings, DifficultyTier, FacilityOpportunitySnapshot,
    FinanceQuote, JobOpportunitySnapshot, PortalBoundarySnapshot, PortalRiskSnapshot,
    PortalTargetSnapshot, ProgramGoal, ProgramGoalKind, ProgramOutlook, RecruitCandidateSnapshot,
    RecruitingBoundarySnapshot, ResourceAccountKind, ResourceAccountSnapshot,
    ResourceBoundarySnapshot, RosterBoundarySnapshot, RosterNeed, RosterPlayerSnapshot,
    ScheduleBoundarySnapshot,
};

#[must_use]
pub fn canonical_difficulty(tier: DifficultyTier) -> DifficultySettings {
    match tier {
        DifficultyTier::Accessible => DifficultySettings {
            tier,
            information_quality: 550,
            decision_quality: 550,
            planning_depth_seasons: 2,
            negotiation_skill: 500,
            adaptation_speed: 450,
            market_opportunity_awareness: 500,
            forgiveness: 850,
            user_scouting_uncertainty: 300,
            explicit_handicaps: Vec::new(),
        },
        DifficultyTier::Standard => DifficultySettings {
            tier,
            information_quality: 750,
            decision_quality: 750,
            planning_depth_seasons: 3,
            negotiation_skill: 700,
            adaptation_speed: 650,
            market_opportunity_awareness: 700,
            forgiveness: 600,
            user_scouting_uncertainty: 500,
            explicit_handicaps: Vec::new(),
        },
        DifficultyTier::Expert => DifficultySettings {
            tier,
            information_quality: 900,
            decision_quality: 925,
            planning_depth_seasons: 5,
            negotiation_skill: 900,
            adaptation_speed: 900,
            market_opportunity_awareness: 925,
            forgiveness: 350,
            user_scouting_uncertainty: 750,
            explicit_handicaps: Vec::new(),
        },
        DifficultyTier::Custom => DifficultySettings {
            tier,
            information_quality: 800,
            decision_quality: 800,
            planning_depth_seasons: 4,
            negotiation_skill: 800,
            adaptation_speed: 800,
            market_opportunity_awareness: 800,
            forgiveness: 500,
            user_scouting_uncertainty: 600,
            explicit_handicaps: Vec::new(),
        },
    }
}

#[must_use]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CanonicalQuoteAmounts {
    pub current_due_cents: i64,
    pub future_guaranteed_cents: i64,
    pub buyout_due_cents: i64,
    pub endorsement_estimate_cents: i64,
}

#[must_use]
pub fn canonical_finance_quote(
    id: &str,
    purpose: &str,
    account_id: &str,
    amounts: CanonicalQuoteAmounts,
    valid_through_day: u16,
) -> FinanceQuote {
    let controlled = amounts
        .current_due_cents
        .saturating_add(amounts.future_guaranteed_cents)
        .saturating_add(amounts.buyout_due_cents);
    FinanceQuote {
        schema_version: AI_SCHEMA_VERSION,
        id: id.to_owned(),
        purpose: purpose.to_owned(),
        current_due_cents: amounts.current_due_cents,
        future_guaranteed_cents: amounts.future_guaranteed_cents,
        buyout_due_cents: amounts.buyout_due_cents,
        endorsement_estimate_cents: amounts.endorsement_estimate_cents,
        allocations: vec![AccountAllocation {
            account_id: account_id.to_owned(),
            amount_cents: controlled,
        }],
        valid_through_day,
        affordable_at_quote_time: true,
        includes_all_guarantees: true,
        source_domain_version: "sim-economy/v1".to_owned(),
    }
}

#[must_use]
pub fn canonical_snapshot() -> AiBoundarySnapshot {
    synthetic_program_snapshot(7, 2026, 0)
}

#[must_use]
pub fn synthetic_program_snapshot(
    fixture_seed: u64,
    season: u16,
    program_index: u16,
) -> AiBoundarySnapshot {
    let program_id = format!("program-{program_index:03}");
    let profile = program_index % 5;
    let day = 40;
    let mut accounts = BTreeMap::from([
        (
            "institutional".to_owned(),
            ResourceAccountSnapshot {
                id: "institutional".to_owned(),
                kind: ResourceAccountKind::Institutional,
                available_uncommitted_cents: 650_000_000,
                already_reserved_cents: 50_000_000,
            },
        ),
        (
            "collective".to_owned(),
            ResourceAccountSnapshot {
                id: "collective".to_owned(),
                kind: ResourceAccountKind::Collective,
                available_uncommitted_cents: 450_000_000,
                already_reserved_cents: 25_000_000,
            },
        ),
        (
            "operating".to_owned(),
            ResourceAccountSnapshot {
                id: "operating".to_owned(),
                kind: ResourceAccountKind::Operating,
                available_uncommitted_cents: 250_000_000,
                already_reserved_cents: 25_000_000,
            },
        ),
        (
            "capital".to_owned(),
            ResourceAccountSnapshot {
                id: "capital".to_owned(),
                kind: ResourceAccountKind::Capital,
                available_uncommitted_cents: 500_000_000,
                already_reserved_cents: 0,
            },
        ),
    ]);
    if profile == 1 {
        accounts
            .get_mut("institutional")
            .expect("canonical account")
            .available_uncommitted_cents = 300_000_000;
        accounts
            .get_mut("collective")
            .expect("canonical account")
            .available_uncommitted_cents = 225_000_000;
    }
    let quotes = BTreeMap::from([
        (
            "retain-core".to_owned(),
            canonical_finance_quote(
                "retain-core",
                "retain-core-player",
                "institutional",
                CanonicalQuoteAmounts {
                    current_due_cents: 50_000_000,
                    future_guaranteed_cents: 50_000_000,
                    buyout_due_cents: 0,
                    endorsement_estimate_cents: 25_000_000,
                },
                100,
            ),
        ),
        (
            "recruit-alpha".to_owned(),
            canonical_finance_quote(
                "recruit-alpha",
                "two-year-recruit-guarantee",
                "collective",
                CanonicalQuoteAmounts {
                    current_due_cents: 60_000_000,
                    future_guaranteed_cents: 60_000_000,
                    buyout_due_cents: 0,
                    endorsement_estimate_cents: 40_000_000,
                },
                100,
            ),
        ),
        (
            "recruit-beta".to_owned(),
            canonical_finance_quote(
                "recruit-beta",
                "one-year-recruit-guarantee",
                "collective",
                CanonicalQuoteAmounts {
                    current_due_cents: 75_000_000,
                    future_guaranteed_cents: 0,
                    buyout_due_cents: 0,
                    endorsement_estimate_cents: 30_000_000,
                },
                100,
            ),
        ),
        (
            "portal-offer".to_owned(),
            canonical_finance_quote(
                "portal-offer",
                "portal-player-guarantee",
                "institutional",
                CanonicalQuoteAmounts {
                    current_due_cents: 80_000_000,
                    future_guaranteed_cents: 20_000_000,
                    buyout_due_cents: 0,
                    endorsement_estimate_cents: 35_000_000,
                },
                100,
            ),
        ),
        (
            "portal-buyout".to_owned(),
            canonical_finance_quote(
                "portal-buyout",
                "required-transfer-buyout",
                "institutional",
                CanonicalQuoteAmounts {
                    current_due_cents: 0,
                    future_guaranteed_cents: 0,
                    buyout_due_cents: 60_000_000,
                    endorsement_estimate_cents: 0,
                },
                100,
            ),
        ),
        (
            "facility-quote".to_owned(),
            canonical_finance_quote(
                "facility-quote",
                "analytics-facility-project",
                "capital",
                CanonicalQuoteAmounts {
                    current_due_cents: 250_000_000,
                    future_guaranteed_cents: 0,
                    buyout_due_cents: 0,
                    endorsement_estimate_cents: 0,
                },
                100,
            ),
        ),
        (
            "job-contract".to_owned(),
            canonical_finance_quote(
                "job-contract",
                "coach-contract",
                "operating",
                CanonicalQuoteAmounts {
                    current_due_cents: 100_000_000,
                    future_guaranteed_cents: 20_000_000,
                    buyout_due_cents: 0,
                    endorsement_estimate_cents: 0,
                },
                100,
            ),
        ),
        (
            "job-buyout".to_owned(),
            canonical_finance_quote(
                "job-buyout",
                "coach-departure-buyout",
                "operating",
                CanonicalQuoteAmounts {
                    current_due_cents: 0,
                    future_guaranteed_cents: 0,
                    buyout_due_cents: 50_000_000,
                    endorsement_estimate_cents: 0,
                },
                100,
            ),
        ),
    ]);
    let mut goals = vec![
        ProgramGoal {
            kind: ProgramGoalKind::Recruiting,
            priority: 650,
            horizon_seasons: 3,
            progress: 500,
            explanation: "Maintain a balanced recruiting pipeline.".to_owned(),
        },
        ProgramGoal {
            kind: ProgramGoalKind::FinancialStability,
            priority: 550,
            horizon_seasons: 3,
            progress: 600,
            explanation: "Protect future roster and operating flexibility.".to_owned(),
        },
    ];
    let mut outlook = ProgramOutlook {
        prestige: 650,
        momentum: 50,
        projected_returning_talent: 650,
        leadership: 600,
        chemistry: 625,
        job_security: 700,
    };
    match profile {
        0 => {
            goals.push(ProgramGoal {
                kind: ProgramGoalKind::Championship,
                priority: 950,
                horizon_seasons: 2,
                progress: 750,
                explanation: "Use a veteran roster to contend immediately.".to_owned(),
            });
            outlook.projected_returning_talent = 825;
        }
        1 => {
            goals[1].priority = 980;
            outlook.momentum = -150;
        }
        2 => {
            goals.push(ProgramGoal {
                kind: ProgramGoalKind::Retention,
                priority: 950,
                horizon_seasons: 2,
                progress: 350,
                explanation: "Keep the current core together.".to_owned(),
            });
        }
        3 => {
            goals.push(ProgramGoal {
                kind: ProgramGoalKind::RosterDevelopment,
                priority: 900,
                horizon_seasons: 4,
                progress: 250,
                explanation: "Rebuild through development and future roster value.".to_owned(),
            });
            outlook.projected_returning_talent = 375;
        }
        _ => {
            goals[0].priority = 925;
            outlook.momentum = 180;
        }
    }
    let players = (0_u16..10)
        .map(|index| RosterPlayerSnapshot {
            player_id: format!("{program_id}-player-{index}"),
            positions: vec![
                if index % 2 == 0 {
                    "guard"
                } else {
                    "frontcourt"
                }
                .to_owned(),
            ],
            eligible: true,
            estimated_value: 550
                + u16::try_from((u64::from(index) * 31 + fixture_seed) % 300).unwrap_or(0),
            development_upside: 450 + index * 25,
            leadership: 400 + index * 30,
            chemistry_fit: 500 + index * 20,
            requested_minutes: 10 + index * 3,
            fatigue: 100 + index * 20,
            transfer_risk: if index < 2 && profile == 2 { 800 } else { 300 },
            draft_risk: if index == 9 { 750 } else { 250 },
            remaining_seasons: 1 + u8::try_from(index % 4).unwrap_or(1),
            retention_quote_id: (index == 0).then(|| "retain-core".to_owned()),
        })
        .collect::<Vec<_>>();
    let player_zero = format!("{program_id}-player-0");
    let player_one = format!("{program_id}-player-1");
    let projected_departures = if profile == 3 { 5 } else { 0 };
    AiBoundarySnapshot {
        schema_version: AI_SCHEMA_VERSION,
        simulation_version: "synthetic-boundary-v1".to_owned(),
        program_id: program_id.clone(),
        season,
        day,
        authority: AiAuthoritySnapshot {
            allowed_actions: [
                AiActionKind::ReserveFunds,
                AiActionKind::RecruitingAttention,
                AiActionKind::RecruitingOffer,
                AiActionKind::SetRotation,
                AiActionKind::RetentionOffer,
                AiActionKind::PortalOffer,
                AiActionKind::FacilityProject,
                AiActionKind::CoachJob,
                AiActionKind::SchedulePreference,
            ]
            .into_iter()
            .collect::<BTreeSet<_>>(),
            explanation:
                "The authoritative domains grant these recommendation categories for this phase."
                    .to_owned(),
        },
        difficulty: canonical_difficulty(DifficultyTier::Standard),
        outlook,
        goals,
        resources: ResourceBoundarySnapshot {
            accounts,
            quotes,
            minimum_reserve_cents: 250_000_000,
            endorsement_opportunity_estimate_cents: 900_000_000,
        },
        roster: RosterBoundarySnapshot {
            max_roster_slots: 13,
            occupied_roster_slots: 10,
            projected_departures,
            game_rotation_minutes: 200,
            players,
            needs: vec![
                RosterNeed {
                    role: "lead-guard".to_owned(),
                    target_season: season,
                    urgency: if profile == 3 { 900 } else { 650 },
                    slots: 1,
                    explanation: "Projected ball-handling vacancy.".to_owned(),
                },
                RosterNeed {
                    role: "frontcourt-defense".to_owned(),
                    target_season: season.saturating_add(1),
                    urgency: 600,
                    slots: 1,
                    explanation: "Future rim-protection depth.".to_owned(),
                },
            ],
        },
        recruiting: RecruitingBoundarySnapshot {
            attention_available: 100,
            active_offer_slots: 4,
            used_offer_slots: 1,
            candidates: vec![
                RecruitCandidateSnapshot {
                    prospect_id: format!("{program_id}-recruit-alpha"),
                    positions: vec!["guard".to_owned()],
                    scouted_value: 850,
                    scouting_uncertainty: 180,
                    system_fit: 875,
                    role_fit: 900,
                    commitment_probability_basis_points: 6_500,
                    relationship: 800,
                    attention_cost: 35,
                    deadline_day: 90,
                    offer_quote_id: Some("recruit-alpha".to_owned()),
                    fallback_rank: 1,
                    already_committed: false,
                    signed: false,
                },
                RecruitCandidateSnapshot {
                    prospect_id: format!("{program_id}-recruit-beta"),
                    positions: vec!["frontcourt".to_owned()],
                    scouted_value: 775,
                    scouting_uncertainty: 250,
                    system_fit: 800,
                    role_fit: 850,
                    commitment_probability_basis_points: 7_500,
                    relationship: 700,
                    attention_cost: 30,
                    deadline_day: 90,
                    offer_quote_id: Some("recruit-beta".to_owned()),
                    fallback_rank: 2,
                    already_committed: false,
                    signed: false,
                },
                RecruitCandidateSnapshot {
                    prospect_id: format!("{program_id}-recruit-fallback"),
                    positions: vec!["guard".to_owned()],
                    scouted_value: 675,
                    scouting_uncertainty: 120,
                    system_fit: 750,
                    role_fit: 775,
                    commitment_probability_basis_points: 8_500,
                    relationship: 725,
                    attention_cost: 20,
                    deadline_day: 95,
                    offer_quote_id: None,
                    fallback_rank: 3,
                    already_committed: false,
                    signed: false,
                },
            ],
        },
        portal: PortalBoundarySnapshot {
            retention_risks: vec![
                PortalRiskSnapshot {
                    player_id: player_zero,
                    risk: if profile == 2 { 850 } else { 600 },
                    roster_value: 850,
                    relationship_value: 700,
                    deadline_day: 80,
                    retention_quote_id: Some("retain-core".to_owned()),
                },
                PortalRiskSnapshot {
                    player_id: player_one,
                    risk: if profile == 2 { 750 } else { 300 },
                    roster_value: 675,
                    relationship_value: 600,
                    deadline_day: 80,
                    retention_quote_id: None,
                },
            ],
            available_targets: vec![PortalTargetSnapshot {
                player_id: format!("{program_id}-portal-target"),
                scouted_value: 825,
                system_fit: 850,
                role_fit: 800,
                deadline_day: 85,
                offer_quote_id: "portal-offer".to_owned(),
                required_buyout_quote_id: Some("portal-buyout".to_owned()),
            }],
        },
        schedule: ScheduleBoundarySnapshot {
            games_scheduled: 20,
            games_required: 31,
            current_strength: 600,
            target_strength: if profile == 0 { 800 } else { 625 },
            rivalry_games: 2,
            home_games: 10,
        },
        coach: CoachTendenciesSnapshot {
            evaluation_ability: 750,
            recruiting_aggression: 700,
            retention_priority: if profile == 2 { 900 } else { 650 },
            development_priority: if profile == 3 { 900 } else { 700 },
            financial_risk_tolerance: if profile == 1 { 300 } else { 650 },
            rotation_stability: 700,
            pace_preference: 650,
            loyalty: 600,
        },
        facilities: vec![FacilityOpportunitySnapshot {
            project_id: "analytics-upgrade".to_owned(),
            category: "development-analytics".to_owned(),
            strategic_fit: if profile == 3 { 850 } else { 650 },
            marginal_benefit: 500,
            quote_id: "facility-quote".to_owned(),
            deadline_day: 100,
        }],
        jobs: vec![JobOpportunitySnapshot {
            offer_id: "coach-job-offer".to_owned(),
            program_id: "destination-program".to_owned(),
            fit: 850,
            reputation_value: 850,
            coach_interest: if profile == 1 { 900 } else { 650 },
            contract_quote_id: "job-contract".to_owned(),
            required_departure_buyout_quote_id: Some("job-buyout".to_owned()),
            deadline_day: 95,
        }],
    }
}
