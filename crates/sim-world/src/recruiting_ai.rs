use std::collections::{BTreeMap, BTreeSet};

use sim_ai::{
    AI_SCHEMA_VERSION, AccountAllocation, AiActionKind, AiRecommendedAction, FinanceQuote,
    RecruitCandidateSnapshot, ResourceAccountKind, RosterNeed, RosterPlayerSnapshot,
    StrategicAiPlanner, canonical_difficulty, synthetic_program_snapshot,
};
use sim_economy::{
    AgreementStatus, AgreementTerms, BudgetPurpose, BuyoutClause, CoachChangeClause, EconomyAction,
    EconomyPlan, EconomyState, PlayerCompensationAgreement, ResourceSource,
};
use sim_models::{BasketballSnapshot, ClassYear, Position, SeasonSnapshot, WorldSnapshot};
use sim_recruiting::{
    BuyoutTerm, CommitmentState, CompensationOfferTerms, ExpectedRole, ProductionWeekOutcome,
    RecruitingAction, RecruitingOffer, RecruitingState, advance_production_recruiting_week,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ProductionRecruitingAiError {
    #[error("invalid production recruiting authority: {0}")]
    Invalid(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProductionRecruitingWeekOutcome {
    pub recruiting: ProductionWeekOutcome,
    pub ai_programs_planned: u32,
    pub ai_attention_actions: u32,
    pub ai_offer_actions: u32,
    pub economy_agreements_signed: u32,
}

pub fn execute_production_recruiting_week(
    recruiting: &mut RecruitingState,
    economy: &mut EconomyState,
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    season: &SeasonSnapshot,
) -> Result<ProductionRecruitingWeekOutcome, ProductionRecruitingAiError> {
    recruiting
        .validate()
        .map_err(|error| invalid(error.to_string()))?;
    economy
        .validate()
        .map_err(|error| invalid(error.to_string()))?;
    basketball
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| invalid(error.to_string()))?;
    let context = recruiting
        .production_context
        .clone()
        .ok_or_else(|| invalid("recruiting production context is missing"))?;
    let economy_context = economy
        .production_context
        .as_ref()
        .ok_or_else(|| invalid("economy production context is missing"))?;
    if context.season_id != season.season_id
        || context.season_id != economy_context.season_id
        || context.season_year != season.season_year
        || economy_context.season_year != season.season_year
        || context.user_program_id != economy_context.user_program_id
    {
        return Err(invalid(
            "recruiting, economy, and season production contexts do not match",
        ));
    }

    let controlled_program_id = context.user_program_id.to_string();
    let planner = StrategicAiPlanner::new(recruiting.seed, "production-recruiting-ai/v1")
        .map_err(|error| invalid(error.to_string()))?;
    let active_agreement_players = economy
        .agreements
        .values()
        .filter(|agreement| agreement.status == AgreementStatus::Active)
        .map(|agreement| agreement.player_id.clone())
        .collect::<BTreeSet<_>>();
    let players = basketball
        .players
        .iter()
        .map(|player| (&player.id, player))
        .collect::<BTreeMap<_, _>>();
    let mut actions = Vec::new();
    let mut ai_programs_planned = 0_u32;
    let mut ai_attention_actions = 0_u32;
    let mut ai_offer_actions = 0_u32;
    for program_id in recruiting.boards.keys() {
        if program_id == &controlled_program_id {
            continue;
        }
        let vacancy_target = context
            .projected_vacancies
            .get(program_id)
            .copied()
            .unwrap_or(0);
        if vacancy_target == 0 {
            continue;
        }
        let snapshot = production_ai_snapshot(
            recruiting,
            economy,
            world,
            basketball,
            season,
            program_id,
            vacancy_target,
            &active_agreement_players,
            &players,
        )?;
        let plan = planner
            .plan(&snapshot)
            .map_err(|error| invalid(error.to_string()))?;
        ai_programs_planned = ai_programs_planned.saturating_add(1);
        for recommendation in plan.recommendations {
            match recommendation.action {
                AiRecommendedAction::AllocateRecruitingAttention {
                    prospect_id,
                    attention_points,
                } => {
                    actions.push(RecruitingAction::AllocateAttention {
                        program_id: program_id.clone(),
                        prospect_id,
                        points: attention_points,
                    });
                    ai_attention_actions = ai_attention_actions.saturating_add(1);
                }
                AiRecommendedAction::RecommendRecruitingOffer {
                    prospect_id,
                    quote_id,
                    ..
                } => {
                    let quote = snapshot
                        .resources
                        .quotes
                        .get(&quote_id)
                        .ok_or_else(|| invalid("AI recruiting offer quote disappeared"))?;
                    actions.push(RecruitingAction::SubmitOffer {
                        offer: {
                            let mut offer = recruiting_offer(program_id, quote)?;
                            offer.court_role = Some(
                                context.role_options(
                                    &recruiting.prospects[&prospect_id].prospect,
                                    program_id,
                                )[0]
                                .0,
                            );
                            offer
                        },
                        prospect_id,
                    });
                    ai_offer_actions = ai_offer_actions.saturating_add(1);
                }
                _ => {}
            }
        }
    }

    let recruiting_outcome = advance_production_recruiting_week(recruiting, actions)
        .map_err(|error| invalid(error.to_string()))?;
    let economy_agreements_signed =
        settle_signings(recruiting, economy, &active_agreement_players)?;
    Ok(ProductionRecruitingWeekOutcome {
        recruiting: recruiting_outcome,
        ai_programs_planned,
        ai_attention_actions,
        ai_offer_actions,
        economy_agreements_signed,
    })
}

fn settle_signings(
    recruiting: &RecruitingState,
    economy: &mut EconomyState,
    active_agreement_players: &BTreeSet<String>,
) -> Result<u32, ProductionRecruitingAiError> {
    // Pending user terms reserve budget only. Return the funds for unsuccessful
    // bids and use the original multi-year terms for winning bids.
    let mut economy_actions = Vec::new();
    let mut accepted = BTreeMap::new();
    for offer in economy
        .agreements
        .values()
        .filter(|offer| offer.status == AgreementStatus::Offered)
    {
        let Some(recruitment) = recruiting.prospects.get(&offer.player_id) else {
            continue;
        };
        if recruiting.week < recruiting.signing_week(recruitment.prospect.pool)
            && !matches!(
                recruitment.commitment,
                CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
            )
        {
            continue;
        }
        economy_actions.push(EconomyAction::WithdrawRecruitingOffer {
            program_id: offer.program_id.clone(),
            player_id: offer.player_id.clone(),
        });
        if recruitment.commitment.committed_program() == Some(offer.program_id.as_str()) {
            accepted.insert(&offer.player_id, offer);
        }
    }
    let mut economy_agreements_signed = 0_u32;
    for (prospect_id, recruitment) in &recruiting.prospects {
        let program_id = match &recruitment.commitment {
            CommitmentState::Signed { program_id, .. }
            | CommitmentState::Enrolled { program_id, .. } => program_id,
            _ => continue,
        };
        if active_agreement_players.contains(prospect_id) {
            continue;
        }
        let agreement = if let Some(offer) = accepted.get(prospect_id) {
            (*offer).clone()
        } else {
            let offer = recruitment
                .courtships
                .get(program_id)
                .and_then(|courtship| courtship.offer.as_ref())
                .ok_or_else(|| {
                    invalid(format!("signed prospect {prospect_id} has no funded offer"))
                })?;
            economy_agreement(
                prospect_id,
                program_id,
                economy.current_season.saturating_add(1),
                offer,
            )?
        };
        economy_actions.push(EconomyAction::SignAgreement {
            agreement,
            purpose: BudgetPurpose::Acquisition,
        });
        economy_agreements_signed = economy_agreements_signed.saturating_add(1);
    }
    economy
        .apply_plan(&EconomyPlan {
            schema_version: sim_economy::ECONOMY_SCHEMA_VERSION,
            actions: economy_actions,
        })
        .map_err(|error| invalid(error.to_string()))?;

    Ok(economy_agreements_signed)
}

#[allow(clippy::too_many_arguments)]
fn production_ai_snapshot(
    recruiting: &RecruitingState,
    economy: &EconomyState,
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    season: &SeasonSnapshot,
    program_id: &str,
    vacancy_target: u8,
    active_agreement_players: &BTreeSet<String>,
    players: &BTreeMap<&sim_models::PlayerId, &sim_models::Player>,
) -> Result<sim_ai::AiBoundarySnapshot, ProductionRecruitingAiError> {
    let program_index = world
        .universe
        .programs
        .iter()
        .position(|program| program.id.as_str() == program_id)
        .ok_or_else(|| invalid(format!("AI program {program_id} is missing from the world")))?;
    let roster = basketball
        .rosters
        .iter()
        .find(|roster| roster.program_id.as_str() == program_id)
        .ok_or_else(|| invalid(format!("AI program {program_id} has no roster")))?;
    let coach = basketball
        .coaches
        .iter()
        .find(|coach| coach.id == roster.head_coach_id)
        .ok_or_else(|| invalid(format!("AI program {program_id} has no coach")))?;
    let mut snapshot = synthetic_program_snapshot(
        recruiting.seed ^ u64::try_from(program_index).unwrap_or(0).rotate_left(23),
        season.season_year,
        u16::try_from(program_index).unwrap_or(u16::MAX),
    );
    snapshot.program_id = program_id.to_owned();
    snapshot.simulation_version = "production-recruiting-boundary/v1".to_owned();
    snapshot.season = season.season_year;
    snapshot.day = recruiting.week;
    snapshot.authority.allowed_actions = BTreeSet::from([
        AiActionKind::RecruitingAttention,
        AiActionKind::RecruitingOffer,
    ]);
    snapshot.authority.explanation =
        "AI programs may spend their own finite attention and submit Economy-checked recruiting offers; the controlled program is excluded."
            .to_owned();
    snapshot.difficulty = canonical_difficulty(sim_ai::DifficultyTier::Standard);
    snapshot.portal.retention_risks.clear();
    snapshot.portal.available_targets.clear();
    snapshot.facilities.clear();
    snapshot.jobs.clear();

    snapshot.roster.max_roster_slots = world.ruleset.roster.maximum_players;
    snapshot.roster.occupied_roster_slots = u8::try_from(roster.player_ids.len())
        .map_err(|_| invalid("AI roster size does not fit boundary"))?;
    snapshot.roster.projected_departures = vacancy_target;
    snapshot.roster.game_rotation_minutes = u16::from(world.ruleset.game.regulation_periods)
        .saturating_mul(u16::from(world.ruleset.game.period_minutes));
    snapshot.roster.players = roster
        .player_ids
        .iter()
        .map(|player_id| {
            let player = players
                .get(player_id)
                .ok_or_else(|| invalid(format!("AI roster references missing {player_id}")))?;
            Ok(RosterPlayerSnapshot {
                player_id: player_id.to_string(),
                positions: std::iter::once(position_code(player.positions.primary).to_owned())
                    .chain(
                        player
                            .positions
                            .secondary
                            .iter()
                            .map(|position| position_code(*position).to_owned()),
                    )
                    .collect(),
                eligible: player.eligibility.can_compete() && player.health.can_compete(),
                estimated_value: u16::from(player.attributes.average()) * 10,
                development_upside: u16::from(player.eligibility.remaining_seasons) * 200,
                leadership: u16::from(player.personality.presence.value()) * 10,
                chemistry_fit: u16::from(player.personality.team_orientation.value()) * 10,
                requested_minutes: 0,
                fatigue: u16::from(player.health.short_term_fatigue.value()) * 10,
                transfer_risk: 1_000_u16
                    .saturating_sub(u16::from(player.personality.stability.value()) * 10),
                draft_risk: if player.attributes.average() >= 80 {
                    750
                } else {
                    250
                },
                remaining_seasons: player.eligibility.remaining_seasons.max(1),
                retention_quote_id: None,
            })
        })
        .collect::<Result<Vec<_>, ProductionRecruitingAiError>>()?;
    snapshot.roster.needs = Position::ALL
        .into_iter()
        .map(|position| {
            let returning = roster
                .player_ids
                .iter()
                .filter_map(|player_id| players.get(player_id))
                .filter(|player| {
                    player.positions.primary == position
                        && player.eligibility.remaining_seasons > 1
                        && !matches!(
                            player.eligibility.class_year,
                            ClassYear::Senior | ClassYear::Graduate
                        )
                })
                .count();
            RosterNeed {
                role: position_code(position).to_owned(),
                target_season: season.season_year.saturating_add(1),
                urgency: 900_u16
                    .saturating_sub(u16::try_from(returning).unwrap_or(5) * 180)
                    .max(180),
                slots: 1,
                explanation: "Authenticated returning depth by primary position.".to_owned(),
            }
        })
        .collect();
    snapshot.coach.evaluation_ability = u16::from(coach.attributes.talent_evaluation.value()) * 10;
    snapshot.coach.recruiting_aggression =
        u16::from(coach.attributes.recruiting_relationships.value()) * 10;
    snapshot.outlook.projected_returning_talent = average_player_value(
        roster
            .player_ids
            .iter()
            .filter_map(|player_id| players.get(player_id).copied())
            .filter(|player| player.eligibility.remaining_seasons > 1),
    );

    for account in snapshot.resources.accounts.values_mut() {
        account.available_uncommitted_cents = 0;
        account.already_reserved_cents = 0;
    }
    let board = recruiting
        .boards
        .get(program_id)
        .ok_or_else(|| invalid(format!("AI program {program_id} has no recruiting board")))?;
    // CPU bids settle in Economy at signing. Hold back all live guarantees
    // across weeks and pools so simultaneous wins cannot overdraw the account.
    let outstanding = board
        .entries
        .keys()
        .filter_map(|id| {
            let race = recruiting.prospects.get(id)?;
            if recruiting.week >= recruiting.signing_week(race.prospect.pool)
                || active_agreement_players.contains(id)
                || matches!(
                    race.commitment,
                    CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
                )
            {
                return None;
            }
            let offer = race.courtships.get(program_id)?.offer.as_ref()?;
            Some(offer.compensation.collective_guarantee_annual)
        })
        .fold(0u64, u64::saturating_add);
    let reserved = i64::try_from(outstanding).unwrap_or(i64::MAX);
    let collective_available = economy
        .affordability(
            program_id,
            season.season_year.saturating_add(1),
            ResourceSource::Collective,
            BudgetPurpose::Acquisition,
            0,
        )
        .map_err(|error| invalid(error.to_string()))?
        .available
        .saturating_sub(reserved)
        .max(0);
    snapshot
        .resources
        .accounts
        .entry("collective".to_owned())
        .and_modify(|account| {
            account.kind = ResourceAccountKind::Collective;
            account.available_uncommitted_cents = collective_available;
            account.already_reserved_cents = reserved;
        });
    snapshot.resources.minimum_reserve_cents = 0;
    snapshot.resources.endorsement_opportunity_estimate_cents = 0;
    snapshot.resources.quotes.clear();

    let (signed_or_committed, open_offers) =
        board
            .entries
            .values()
            .fold((0_usize, 0_usize), |(committed, offered), entry| {
                let Some(recruitment) = recruiting.prospects.get(&entry.prospect_id) else {
                    return (committed, offered);
                };
                if recruitment.commitment.committed_program() == Some(program_id) {
                    (committed.saturating_add(1), offered)
                } else if recruiting.week < recruiting.signing_week(recruitment.prospect.pool)
                    && recruitment.commitment.committed_program().is_none()
                    && recruitment
                        .courtships
                        .get(program_id)
                        .is_some_and(|courtship| courtship.offer.is_some())
                {
                    (committed, offered.saturating_add(1))
                } else {
                    (committed, offered)
                }
            });
    // The plan is applied after AdvanceWeek has replenished all attention.
    snapshot.recruiting.attention_available = board.weekly_attention_budget;
    snapshot.recruiting.active_offer_slots = vacancy_target;
    snapshot.recruiting.used_offer_slots = u8::try_from(
        signed_or_committed
            .saturating_add(open_offers)
            .min(usize::from(vacancy_target)),
    )
    .unwrap_or(vacancy_target);
    snapshot.recruiting.candidates = board
        .entries
        .values()
        .filter(|entry| {
            entry.active
                && recruiting
                    .prospects
                    .get(&entry.prospect_id)
                    .is_some_and(|recruitment| {
                        recruiting.week < recruiting.signing_week(recruitment.prospect.pool)
                            && recruitment.commitment.committed_program().is_none()
                    })
        })
        .map(|entry| {
            let recruitment = recruiting
                .prospects
                .get(&entry.prospect_id)
                .ok_or_else(|| invalid("AI board references a missing prospect"))?;
            let courtship = recruitment
                .courtships
                .get(program_id)
                .ok_or_else(|| invalid("AI board target has no courtship"))?;
            let signed = matches!(
                recruitment.commitment,
                CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
            );
            let already_committed = recruitment.commitment.committed_program().is_some();
            let has_active_economy_agreement =
                active_agreement_players.contains(&entry.prospect_id);
            let quote_id = format!(
                "ai-recruit-{}",
                stable_suffix(program_id, &entry.prospect_id, season.season_year)
            );
            let requested = (recruitment.prospect.market_cents() as i64).min(collective_available);
            let affordable = requested >= recruitment.prospect.minimum_cents() as i64;
            let offer_quote_id = (courtship.offer.is_none()
                && affordable
                && !already_committed
                && !has_active_economy_agreement)
                .then_some(quote_id.clone());
            if offer_quote_id.is_some() {
                snapshot.resources.quotes.insert(
                    quote_id.clone(),
                    FinanceQuote {
                        schema_version: AI_SCHEMA_VERSION,
                        id: quote_id,
                        purpose: "recruiting-acquisition".to_owned(),
                        current_due_cents: requested,
                        future_guaranteed_cents: 0,
                        buyout_due_cents: 0,
                        endorsement_estimate_cents: 0,
                        allocations: vec![AccountAllocation {
                            account_id: "collective".to_owned(),
                            amount_cents: requested,
                        }],
                        valid_through_day: recruiting.signing_week(recruitment.prospect.pool),
                        affordable_at_quote_time: true,
                        includes_all_guarantees: true,
                        source_domain_version: "sim-economy/production-v1".to_owned(),
                    },
                );
            }
            let evaluation = recruiting
                .evaluate_interest(&entry.prospect_id, program_id)
                .map_err(|error| invalid(error.to_string()))?;
            Ok(RecruitCandidateSnapshot {
                prospect_id: entry.prospect_id.clone(),
                positions: vec![recruitment.prospect.position.clone()],
                scouted_value: recruitment.prospect.public_composite.public_grade,
                scouting_uncertainty: 1_000_u16.saturating_sub(
                    recruitment
                        .prospect
                        .public_composite
                        .confidence
                        .saturating_mul(10),
                ),
                system_fit: u16::try_from(courtship.fit.system_fit.clamp(0, 1_000)).unwrap_or(0),
                role_fit: u16::try_from(
                    courtship
                        .fit
                        .playing_time
                        .saturating_add(courtship.fit.starting_opportunity)
                        .saturating_div(2)
                        .clamp(0, 1_000),
                )
                .unwrap_or(0),
                commitment_probability_basis_points: u16::try_from(
                    evaluation.total.saturating_div(12).clamp(0, 10_000),
                )
                .unwrap_or(0),
                relationship: u16::try_from(courtship.relationship.clamp(0, 1_000)).unwrap_or(0),
                attention_cost: match entry.priority {
                    sim_recruiting::BoardPriority::MustHave => 20,
                    sim_recruiting::BoardPriority::Priority => 15,
                    sim_recruiting::BoardPriority::Backup => 10,
                    sim_recruiting::BoardPriority::Watch => 8,
                },
                deadline_day: recruiting.signing_week(recruitment.prospect.pool),
                offer_quote_id,
                fallback_rank: recruitment.prospect.public_composite.national_rank,
                already_committed,
                signed,
            })
        })
        .collect::<Result<Vec<_>, ProductionRecruitingAiError>>()?;
    Ok(snapshot)
}

fn recruiting_offer(
    program_id: &str,
    quote: &FinanceQuote,
) -> Result<RecruitingOffer, ProductionRecruitingAiError> {
    let collective = u64::try_from(quote.current_due_cents)
        .map_err(|_| invalid("AI quote amount does not fit Recruiting"))?;
    Ok(RecruitingOffer {
        schema_version: sim_recruiting::RECRUITING_SCHEMA_VERSION,
        program_id: program_id.to_owned(),
        roster_place: true,
        funded_roster: true,
        expected_role: ExpectedRole::Rotation,
        court_role: None,
        playing_time_low: 12,
        playing_time_high: 24,
        compensation: CompensationOfferTerms {
            institutional_guarantee_annual: 0,
            collective_guarantee_annual: collective,
            estimated_independent_endorsement: 0,
            term_years: 1,
            buyout: BuyoutTerm::None,
            coach_change_protection: false,
        },
        promises: Vec::new(),
    })
}

fn economy_agreement(
    prospect_id: &str,
    program_id: &str,
    start_season: u16,
    offer: &RecruitingOffer,
) -> Result<PlayerCompensationAgreement, ProductionRecruitingAiError> {
    let institutional = i64::try_from(offer.compensation.institutional_guarantee_annual)
        .map_err(|_| invalid("Recruiting institutional guarantee does not fit Economy"))?;
    let collective = i64::try_from(offer.compensation.collective_guarantee_annual)
        .map_err(|_| invalid("Recruiting collective guarantee does not fit Economy"))?;
    Ok(PlayerCompensationAgreement {
        schema_version: sim_economy::ECONOMY_SCHEMA_VERSION,
        id: format!(
            "agr_{}",
            stable_suffix(program_id, prospect_id, start_season)
        ),
        player_id: prospect_id.to_owned(),
        program_id: program_id.to_owned(),
        start_season,
        terms: AgreementTerms {
            institutional_annual: vec![institutional],
            collective_annual: vec![collective],
        },
        guaranteed: true,
        buyout: BuyoutClause::None,
        coach_change_clause: CoachChangeClause::None,
        status: AgreementStatus::Offered,
        paid_year_indices: BTreeSet::new(),
        liability_suspended_on_transfer: 0,
        history: Vec::new(),
    })
}

fn stable_suffix(program_id: &str, prospect_id: &str, season: u16) -> String {
    let bytes = serde_json::to_vec(&(
        "cbb-game/production-recruiting-agreement/v1",
        program_id,
        prospect_id,
        season,
    ))
    .expect("typed AI recruiting identity serializes");
    blake3::hash(&bytes).to_hex()[..20].to_owned()
}

fn position_code(position: Position) -> &'static str {
    match position {
        Position::PointGuard => "PG",
        Position::ShootingGuard => "SG",
        Position::SmallForward => "SF",
        Position::PowerForward => "PF",
        Position::Center => "C",
    }
}

fn average_player_value<'a>(players: impl Iterator<Item = &'a sim_models::Player>) -> u16 {
    let values = players
        .map(|player| u32::from(player.attributes.average()) * 10)
        .collect::<Vec<_>>();
    if values.is_empty() {
        0
    } else {
        u16::try_from(values.iter().sum::<u32>() / u32::try_from(values.len()).unwrap_or(1))
            .unwrap_or(1_000)
    }
}

fn invalid(message: impl Into<String>) -> ProductionRecruitingAiError {
    ProductionRecruitingAiError::Invalid(message.into())
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use sim_ai::FinanceQuote;
    use sim_economy::{
        AgreementStatus, BudgetPurpose, EconomyAction, initialize_production_economy,
        rollover_production_economy,
    };
    use sim_models::BasketballNewcomerSource;
    use sim_recruiting::{
        CommitmentState, RecruitingPool, initialize_production_recruiting_with_basketball,
    };

    use crate::{
        create_generated_world, generate_basketball_snapshot, generate_season_snapshot,
        rollover_basketball_snapshot,
    };

    use super::{economy_agreement, execute_production_recruiting_week, recruiting_offer};

    #[test]
    fn only_the_winning_bid_becomes_a_liability() {
        use sim_economy::{EconomyRules, EconomyState, canonical_program, dollars};
        use sim_recruiting::{RecruitingAction, as06_compensation_led_soft_fixture};

        let mut fixture = as06_compensation_led_soft_fixture().expect("competing bids");
        let mut economy = EconomyState::new("recruiting-test", 1, 2026, EconomyRules::default());
        for school in [
            &fixture.incumbent_program_id,
            &fixture.challenger_program_id,
        ] {
            economy
                .apply_action(EconomyAction::AddProgram {
                    program: canonical_program(school, 2026, dollars(1_000_000)).unwrap(),
                })
                .unwrap();
            let offer = fixture.state.prospects[&fixture.prospect_id].courtships[school]
                .offer
                .as_ref()
                .unwrap();
            let mut agreement =
                economy_agreement(&fixture.prospect_id, school, 2027, offer).unwrap();
            agreement.terms.institutional_annual.push(100_000);
            agreement.terms.collective_annual.push(200_000);
            economy
                .apply_action(EconomyAction::ReserveRecruitingOffer { agreement })
                .unwrap();
        }
        assert_eq!(
            super::settle_signings(&fixture.state, &mut economy, &Default::default()).unwrap(),
            0
        );
        assert!(
            economy
                .agreements
                .values()
                .all(|offer| offer.status == AgreementStatus::Offered)
        );
        let loser = economy.programs[&fixture.challenger_program_id].clone();
        fixture
            .state
            .apply_action(RecruitingAction::Sign {
                prospect_id: fixture.prospect_id,
            })
            .unwrap();
        assert_eq!(
            super::settle_signings(&fixture.state, &mut economy, &Default::default()).unwrap(),
            1
        );
        assert_eq!(economy.programs[&fixture.challenger_program_id], loser);
        assert_eq!(
            economy
                .recruiting_budget(&fixture.challenger_program_id)
                .unwrap()
                .1,
            0
        );
        assert_eq!(economy.agreements.len(), 1);
        let winner = economy.agreements.values().next().unwrap();
        assert_eq!(winner.program_id, fixture.incumbent_program_id);
        assert_eq!(winner.status, AgreementStatus::Active);
        assert_eq!(winner.terms.collective_annual, [75_000, 200_000]);
    }

    #[test]
    #[ignore = "release-only two-season full-universe recruiting and roster soak"]
    fn two_season_full_universe_recruiting_is_deterministic_and_roster_exact() {
        let world = create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let basketball =
            generate_basketball_snapshot(&world.universe, &world.ruleset, 42).expect("basketball");
        let user_program_id = world.universe.programs[0].id.clone();
        let mut recruiting = initialize_production_recruiting_with_basketball(
            &world,
            &season,
            &basketball,
            &user_program_id,
        )
        .expect("recruiting");
        let mut economy =
            initialize_production_economy(&world, &season, &user_program_id).expect("economy");

        assert_eq!(world.universe.programs.len(), 364);
        assert_eq!(recruiting.boards.len(), world.universe.programs.len());
        let context = recruiting
            .production_context
            .as_ref()
            .expect("production context");
        let total_vacancies = context
            .projected_vacancies
            .values()
            .map(|vacancies| usize::from(*vacancies))
            .sum::<usize>();
        assert!(recruiting.prospects.len() >= total_vacancies);
        for pool in RecruitingPool::ALL {
            assert!(
                recruiting
                    .prospects
                    .values()
                    .any(|recruitment| recruitment.prospect.pool == pool),
                "all four recruiting pools must be populated"
            );
        }

        let controlled_prospect_id = recruiting
            .boards
            .get(user_program_id.as_str())
            .expect("controlled board")
            .entries
            .values()
            .filter(|entry| entry.active)
            .find(|entry| {
                recruiting.prospects[&entry.prospect_id].prospect.pool
                    == RecruitingPool::TransferPortal
            })
            .map(|entry| entry.prospect_id.clone())
            .expect("transfer prospect for controlled offer");
        let controlled_quote = FinanceQuote {
            schema_version: sim_ai::AI_SCHEMA_VERSION,
            id: "controlled-recruiting-quote".to_owned(),
            purpose: "recruiting-acquisition".to_owned(),
            current_due_cents: recruiting.prospects[&controlled_prospect_id]
                .prospect
                .minimum_cents() as i64,
            future_guaranteed_cents: 0,
            buyout_due_cents: 0,
            endorsement_estimate_cents: 0,
            allocations: Vec::new(),
            valid_through_day: 5,
            affordable_at_quote_time: true,
            includes_all_guarantees: true,
            source_domain_version: "sim-economy/production-v1".to_owned(),
        };
        let controlled_offer = recruiting_offer(user_program_id.as_str(), &controlled_quote)
            .expect("controlled recruiting offer");
        recruiting
            .apply_action(sim_recruiting::RecruitingAction::SubmitOffer {
                prospect_id: controlled_prospect_id.clone(),
                offer: controlled_offer.clone(),
            })
            .expect("persist controlled recruiting offer");
        economy
            .apply_action(EconomyAction::SignAgreement {
                agreement: economy_agreement(
                    &controlled_prospect_id,
                    user_program_id.as_str(),
                    season.season_year.saturating_add(1),
                    &controlled_offer,
                )
                .expect("controlled economy agreement"),
                purpose: BudgetPurpose::Acquisition,
            })
            .expect("reconcile controlled offer with Economy");

        let mut deterministic_recruiting = recruiting.clone();
        let mut deterministic_economy = economy.clone();
        let first = execute_production_recruiting_week(
            &mut recruiting,
            &mut economy,
            &world,
            &basketball,
            &season,
        )
        .expect("first production week");
        let repeated = execute_production_recruiting_week(
            &mut deterministic_recruiting,
            &mut deterministic_economy,
            &world,
            &basketball,
            &season,
        )
        .expect("repeated production week");
        assert_eq!(first, repeated);
        assert_eq!(recruiting, deterministic_recruiting);
        assert_eq!(economy, deterministic_economy);

        for _ in 1..=recruiting.signing_week(RecruitingPool::HighSchool) {
            execute_production_recruiting_week(
                &mut recruiting,
                &mut economy,
                &world,
                &basketball,
                &season,
            )
            .expect("production recruiting week");
        }
        assert_cycle_authority(
            &recruiting,
            &economy,
            user_program_id.as_str(),
            Some(&controlled_prospect_id),
        );

        let basketball_2027 = rollover_basketball_snapshot(
            &basketball,
            &world.universe,
            &world.ruleset,
            42,
            2027,
            Some(&recruiting),
        )
        .expect("2027 basketball rollover");
        assert_rollover_exact(&recruiting, &basketball_2027, total_vacancies);

        let world_2027 = create_generated_world(42, 2027).expect("2027 world");
        let season_2027 = generate_season_snapshot(&world_2027).expect("2027 season");
        let mut economy_2027 =
            rollover_production_economy(&economy, &season_2027.season_id, season_2027.season_year)
                .expect("2027 economy rollover");
        let mut recruiting_2027 = initialize_production_recruiting_with_basketball(
            &world_2027,
            &season_2027,
            &basketball_2027,
            &user_program_id,
        )
        .expect("2027 recruiting");
        let vacancies_2027 = recruiting_2027
            .production_context
            .as_ref()
            .expect("2027 context")
            .projected_vacancies
            .values()
            .map(|vacancies| usize::from(*vacancies))
            .sum::<usize>();
        for _ in 0..=recruiting_2027.signing_week(RecruitingPool::HighSchool) {
            execute_production_recruiting_week(
                &mut recruiting_2027,
                &mut economy_2027,
                &world_2027,
                &basketball_2027,
                &season_2027,
            )
            .expect("2027 production recruiting week");
        }
        assert_cycle_authority(
            &recruiting_2027,
            &economy_2027,
            user_program_id.as_str(),
            None,
        );
        let basketball_2028 = rollover_basketball_snapshot(
            &basketball_2027,
            &world_2027.universe,
            &world_2027.ruleset,
            42,
            2028,
            Some(&recruiting_2027),
        )
        .expect("2028 basketball rollover");
        assert_rollover_exact(&recruiting_2027, &basketball_2028, vacancies_2027);
        basketball_2028
            .validate(&world_2027.universe, &world_2027.ruleset)
            .expect("second rollover remains a valid full universe");
    }

    fn assert_cycle_authority(
        recruiting: &sim_recruiting::RecruitingState,
        economy: &sim_economy::EconomyState,
        controlled_program_id: &str,
        controlled_prospect_id: Option<&str>,
    ) {
        let context = recruiting
            .production_context
            .as_ref()
            .expect("production context");
        let mut commitments = BTreeMap::<String, usize>::new();
        for (prospect_id, recruitment) in &recruiting.prospects {
            let Some(program_id) = recruitment.commitment.committed_program() else {
                continue;
            };
            *commitments.entry(program_id.to_owned()).or_default() += 1;
            if matches!(
                recruitment.commitment,
                CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
            ) {
                assert!(economy.agreements.values().any(|agreement| {
                    agreement.player_id == *prospect_id
                        && agreement.program_id == program_id
                        && agreement.status == AgreementStatus::Active
                }));
            }
        }
        for (program_id, count) in commitments {
            assert!(
                count <= usize::from(context.projected_vacancies[&program_id]),
                "commitments may not exceed authenticated vacancies"
            );
        }
        let controlled_offers = recruiting
            .prospects
            .iter()
            .filter(|(_, recruitment)| {
                recruitment
                    .courtships
                    .get(controlled_program_id)
                    .is_some_and(|courtship| courtship.offer.is_some())
            })
            .map(|(prospect_id, _)| prospect_id.as_str())
            .collect::<Vec<_>>();
        match controlled_prospect_id {
            Some(prospect_id) => {
                assert_eq!(controlled_offers, vec![prospect_id]);
                assert_eq!(
                    recruiting.prospects[prospect_id]
                        .commitment
                        .committed_program(),
                    Some(controlled_program_id),
                    "the controlled funded offer must change the prospect decision"
                );
            }
            None => assert!(controlled_offers.is_empty()),
        }
        assert!(
            recruiting.boards[controlled_program_id]
                .entries
                .values()
                .all(|entry| entry.total_attention == 0)
        );
    }

    fn assert_rollover_exact(
        recruiting: &sim_recruiting::RecruitingState,
        basketball: &sim_models::BasketballSnapshot,
        vacancy_count: usize,
    ) {
        let signed = recruiting
            .prospects
            .iter()
            .filter_map(|(prospect_id, recruitment)| {
                recruitment
                    .commitment
                    .committed_program()
                    .filter(|_| {
                        matches!(
                            recruitment.commitment,
                            CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
                        )
                    })
                    .map(|program_id| (prospect_id, program_id, &recruitment.prospect))
            })
            .collect::<Vec<_>>();
        let recruited_records = basketball
            .newcomer_records
            .iter()
            .filter(|record| matches!(&record.source, BasketballNewcomerSource::Recruited { .. }))
            .collect::<Vec<_>>();
        assert_eq!(recruited_records.len(), signed.len());
        assert_eq!(basketball.newcomer_records.len(), vacancy_count);
        for (prospect_id, program_id, prospect) in signed {
            let player_id = prospect
                .canonical_player_id
                .as_ref()
                .expect("signed prospect has canonical player identity");
            assert!(recruited_records.iter().any(|record| {
                record.player_id == *player_id
                    && record.program_id.as_str() == program_id
                    && matches!(
                        &record.source,
                        BasketballNewcomerSource::Recruited {
                            prospect_id: recorded_id,
                            ..
                        } if recorded_id == prospect_id
                    )
            }));
        }
        assert_eq!(
            basketball
                .newcomer_records
                .iter()
                .filter(|record| matches!(
                    &record.source,
                    BasketballNewcomerSource::WalkOnContingency { .. }
                ))
                .count(),
            vacancy_count.saturating_sub(recruited_records.len())
        );
    }
}
