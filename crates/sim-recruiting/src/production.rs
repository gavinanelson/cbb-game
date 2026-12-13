use std::collections::BTreeMap;

use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha8Rng;
use sim_models::{
    BasketballSnapshot, ClassYear, PlayerId, ProgramId, SeasonSnapshot, WorldSnapshot,
};

use crate::RECRUITING_SCHEMA_VERSION;
use crate::engine::{ActionResult, RecruitingAction, RecruitingError};
use crate::models::{
    BoardEntry, BoardPriority, ChallengeTrigger, CommitmentLevel, CommitmentState,
    CompositeRanking, ConsiderationStage, InterestVector, NamedContribution, PriorityVector,
    ProgramCourtship, Prospect, ProspectRecruitment, RecruitingAuditEvent, RecruitingBoard,
    RecruitingCycleContext, RecruitingPool, RecruitingProspectIdentity, RecruitingState,
    RecruitingWeekChange, TalentProfile,
};

/// Compatibility floor for small fixtures. Production universes scale above this
/// value from the exact set of projected roster vacancies.
pub const PRODUCTION_PROSPECT_COUNT: usize = 96;
const AI_COURTSHIP_COUNT: usize = 8;
const SEASON_RECRUITING: &str = "recruiting-production-v2";

impl RecruitingState {
    // Older calendars advanced the clock without resolving recruiting. Keep
    // already-processed cycles closed and pin the resume week before advancing
    // so a deadline reached on this build cannot reopen next week.
    fn legacy_resume_week(&self) -> Option<u16> {
        if self.simulation_version != "recruiting-production-v1" {
            return None;
        }
        let context = self.production_context.as_ref()?;
        Some(context.legacy_resume_week.unwrap_or_else(|| {
            if self
                .audit
                .iter()
                .any(|e| e.event == "signing-deadline-unresolved")
            {
                0
            } else {
                self.week
            }
        }))
    }

    // Capture the old standings before the first new action. A zero-week
    // baseline is hidden from Review until a real week has resolved.
    pub(crate) fn resume_legacy_cycle(&mut self) -> Result<(), RecruitingError> {
        if self.simulation_version != "recruiting-production-v1"
            || self
                .production_context
                .as_ref()
                .is_none_or(|c| c.legacy_resume_week.is_some())
        {
            return Ok(());
        }
        let week = self.legacy_resume_week();
        let context = self
            .production_context
            .as_mut()
            .expect("legacy production context");
        context.legacy_resume_week = week;
        let user = context.user_program_id.to_string();
        for id in self.prospects.keys().cloned().collect::<Vec<_>>() {
            let ranking = ranked_schools(self, &id)?;
            record_standing(self, &id, &user, &ranking)?;
            if let Some(row) = self
                .prospects
                .get_mut(&id)
                .and_then(|p| p.courtships.get_mut(&user))
                .and_then(|c| c.last_week.as_mut())
            {
                row.week = 0;
            }
        }
        Ok(())
    }

    /// Honor future signing dates and give missed, unresolved legacy pools
    /// the remainder of the regular season to complete their decisions.
    pub fn signing_week(&self, pool: RecruitingPool) -> u16 {
        let default = pool.profile().cycle_length.div_ceil(7);
        let Some(context) = self.production_context.as_ref() else {
            return default;
        };
        // Use only full weeks before the tournament boundary. A cycle
        // opened too late has zero weeks and starts closed for that pool.
        let full_weeks = 287u16.saturating_sub(context.anchor_day) / 7;
        if self.simulation_version != SEASON_RECRUITING {
            return if self
                .legacy_resume_week()
                .is_some_and(|week| week >= default)
            {
                full_weeks.max(default)
            } else {
                default
            };
        }
        match pool {
            RecruitingPool::HighSchool => full_weeks,
            RecruitingPool::TransferPortal => default.min(
                context
                    .offseason_end_day
                    .unwrap_or_default()
                    .saturating_sub(context.anchor_day)
                    / 7,
            ),
            _ => default.min(full_weeks),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ProductionDecisionSummary {
    pub consideration_updates: u32,
    pub soft_commitments: u32,
    pub firm_commitments: u32,
    pub signings: u32,
    pub enrollments: u32,
    pub challenges: u32,
    pub unresolved_deadlines: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProductionWeekOutcome {
    pub action_results: Vec<ActionResult>,
    pub decisions: ProductionDecisionSummary,
}

const FIRST_NAMES: [&str; 24] = [
    "Andre", "Caleb", "Darius", "Eli", "Isaiah", "Jalen", "Jordan", "Kameron", "Malik", "Micah",
    "Nolan", "Omari", "Quentin", "Rashad", "Samir", "Terrence", "Trey", "Tyrese", "Xavier",
    "Zaire", "Mateo", "Luka", "Noah", "Emil",
];
const LAST_NAMES: [&str; 24] = [
    "Banks",
    "Bennett",
    "Cole",
    "Dawson",
    "Ellis",
    "Fields",
    "Grant",
    "Hayes",
    "Irving",
    "James",
    "Knight",
    "Lawson",
    "Monroe",
    "Nash",
    "Owens",
    "Price",
    "Reed",
    "Santos",
    "Tate",
    "Underwood",
    "Vega",
    "Warren",
    "Young",
    "Zhou",
];
const POSITIONS: [&str; 5] = ["PG", "SG", "SF", "PF", "C"];
const REGIONS: [&str; 12] = [
    "mid-atlantic",
    "great-lakes",
    "new-england",
    "deep-south",
    "gulf-coast",
    "great-plains",
    "mountain-west",
    "pacific-northwest",
    "southern-california",
    "texas",
    "europe",
    "africa",
];
const ARCHETYPES: [&str; 10] = [
    "Floor General",
    "Shot Creator",
    "Two-Way Guard",
    "Movement Shooter",
    "Slashing Wing",
    "Point Forward",
    "Switch Defender",
    "Stretch Big",
    "Interior Anchor",
    "Rim Runner",
];

pub fn initialize_production_recruiting(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    user_program_id: &ProgramId,
) -> Result<RecruitingState, RecruitingError> {
    let projected_vacancies = world
        .universe
        .programs
        .iter()
        .map(|program| (program.id.to_string(), 3))
        .collect();
    initialize_production_recruiting_with_vacancies(
        world,
        season,
        user_program_id,
        projected_vacancies,
    )
}

pub fn initialize_production_recruiting_with_basketball(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
    user_program_id: &ProgramId,
) -> Result<RecruitingState, RecruitingError> {
    basketball
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| RecruitingError::InvalidModel(error.to_string()))?;
    let players = basketball
        .players
        .iter()
        .map(|player| (&player.id, player))
        .collect::<BTreeMap<_, _>>();
    let projected_vacancies = basketball
        .rosters
        .iter()
        .map(|roster| {
            let departures = roster
                .player_ids
                .iter()
                .filter(|player_id| {
                    players.get(player_id).is_some_and(|player| {
                        player.eligibility.remaining_seasons <= 1
                            || matches!(
                                player.eligibility.class_year,
                                ClassYear::Senior | ClassYear::Graduate
                            )
                    })
                })
                .count();
            let vacancies = u8::try_from(departures).map_err(|_| {
                RecruitingError::InvalidModel(format!(
                    "program {} has more projected vacancies than recruiting supports",
                    roster.program_id
                ))
            })?;
            Ok((roster.program_id.to_string(), vacancies))
        })
        .collect::<Result<BTreeMap<_, _>, RecruitingError>>()?;
    let mut state = initialize_production_recruiting_with_vacancies(
        world,
        season,
        user_program_id,
        projected_vacancies,
    )?;
    state.simulation_version = SEASON_RECRUITING.to_owned();
    state
        .production_context
        .as_mut()
        .expect("new production cycle")
        .offseason_end_day = world
        .ruleset
        .scheduling
        .phase_starts
        .get(1)
        .map(|phase| phase.start_day.saturating_sub(1));
    crate::fit::apply_program_fit(&mut state, world, season, basketball)?;
    let targets = state.prospects.keys().cloned().collect::<Vec<_>>();
    for id in targets {
        let ranking = ranked_schools(&state, &id)?;
        record_standing(&mut state, &id, user_program_id.as_str(), &ranking)?;
    }
    state.validate()?;
    Ok(state)
}

fn initialize_production_recruiting_with_vacancies(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    user_program_id: &ProgramId,
    projected_vacancies: BTreeMap<String, u8>,
) -> Result<RecruitingState, RecruitingError> {
    let user_program = world
        .universe
        .programs
        .iter()
        .find(|program| &program.id == user_program_id)
        .ok_or_else(|| RecruitingError::ProgramNotFound(user_program_id.to_string()))?;
    if season.generator_seed != world.save_seed {
        return Err(RecruitingError::InvalidModel(
            "season and world seeds do not match".to_owned(),
        ));
    }

    let seed = production_seed(world, season, user_program_id);
    let mut rng = ChaCha8Rng::seed_from_u64(seed);
    let program_ids = recruiting_programs(world, user_program_id);
    if program_ids.len() <= AI_COURTSHIP_COUNT {
        return Err(RecruitingError::InvalidModel(
            "production recruiting requires at least nine programs".to_owned(),
        ));
    }
    if projected_vacancies.len() != program_ids.len()
        || program_ids
            .iter()
            .any(|program_id| !projected_vacancies.contains_key(program_id.as_str()))
    {
        return Err(RecruitingError::InvalidModel(
            "projected vacancies must cover every production program exactly once".to_owned(),
        ));
    }
    let total_vacancies = projected_vacancies
        .values()
        .map(|vacancies| usize::from(*vacancies))
        .sum::<usize>();
    let prospect_count = total_vacancies
        .saturating_add(program_ids.len())
        .max(PRODUCTION_PROSPECT_COUNT);

    let mut state = RecruitingState::new(
        "recruiting-production-v1",
        season.season_id.to_string(),
        seed,
    );
    state.production_context = Some(RecruitingCycleContext {
        season_id: season.season_id.clone(),
        season_year: season.season_year,
        user_program_id: user_program_id.clone(),
        anchor_day: season.current_day,
        offseason_end_day: None,
        legacy_resume_week: None,
        offenses: BTreeMap::new(),
        projected_vacancies: projected_vacancies.clone(),
    });

    for program_id in &program_ids {
        state.boards.insert(
            program_id.to_string(),
            RecruitingBoard {
                schema_version: RECRUITING_SCHEMA_VERSION,
                program_id: program_id.to_string(),
                weekly_attention_budget: if program_id == user_program_id {
                    100
                } else {
                    80
                },
                visits_remaining: if program_id == user_program_id { 8 } else { 6 },
                entries: BTreeMap::new(),
            },
        );
    }

    for index in 0..prospect_count {
        let pool = RecruitingPool::ALL[index % RecruitingPool::ALL.len()];
        let player_id = prospect_id(world, season, index)?;
        let position = POSITIONS[index % POSITIONS.len()];
        let grade_drop = if prospect_count <= 1 {
            0
        } else {
            u16::try_from(index.saturating_mul(520) / (prospect_count - 1)).unwrap_or(520)
        };
        let public_grade = 970_u16.saturating_sub(grade_drop).max(450);
        let stars = match public_grade {
            900.. => 5,
            820.. => 4,
            720.. => 3,
            620.. => 2,
            _ => 1,
        };
        let profile = pool.profile();
        let truth = talent_profile(public_grade, pool, &mut rng);
        let identity = RecruitingProspectIdentity {
            first_name: FIRST_NAMES
                [(index + rng.random_range(0..FIRST_NAMES.len())) % FIRST_NAMES.len()]
            .to_owned(),
            last_name: LAST_NAMES
                [(index * 7 + rng.random_range(0..LAST_NAMES.len())) % LAST_NAMES.len()]
            .to_owned(),
            height_inches: height_for(position, &mut rng),
            weight_pounds: weight_for(position, &mut rng),
            class_label: class_label(pool, season.season_year),
            archetype: ARCHETYPES
                [(index * 3 + rng.random_range(0..ARCHETYPES.len())) % ARCHETYPES.len()]
            .to_owned(),
        };
        let prospect = Prospect {
            schema_version: RECRUITING_SCHEMA_VERSION,
            id: player_id.to_string(),
            canonical_player_id: Some(player_id.clone()),
            identity: Some(identity),
            pool,
            position: position.to_owned(),
            origin_region: REGIONS
                [(index * 5 + rng.random_range(0..REGIONS.len())) % REGIONS.len()]
            .to_owned(),
            truth,
            public_composite: CompositeRanking {
                schema_version: RECRUITING_SCHEMA_VERSION,
                national_rank: u16::try_from(index + 1).unwrap_or(u16::MAX),
                position_rank: u16::try_from(index / POSITIONS.len() + 1).unwrap_or(u16::MAX),
                geographic_rank: u16::try_from(index / REGIONS.len() + 1).unwrap_or(u16::MAX),
                stars,
                public_grade,
                confidence: profile.initial_information_quality,
                last_updated_week: 0,
            },
            priorities: priority_vector(&mut rng),
            stability: rng.random_range(20..=96),
        };

        let courtship_programs = prospect_programs(&program_ids, index);
        let mut courtships = BTreeMap::new();
        for (slot, program_id) in courtship_programs.iter().enumerate() {
            courtships.insert(
                program_id.to_string(),
                ProgramCourtship::new(
                    program_id.to_string(),
                    interest_fit(seed, index, slot, program_id == user_program_id),
                ),
            );
            let active = program_id != user_program_id || index < 36;
            state
                .boards
                .get_mut(program_id.as_str())
                .expect("production recruiting program is configured")
                .entries
                .insert(
                    player_id.to_string(),
                    BoardEntry {
                        prospect_id: player_id.to_string(),
                        priority: initial_priority(index, prospect_count),
                        active,
                        attention_this_week: 0,
                        total_attention: 0,
                    },
                );
        }
        state.prospects.insert(
            player_id.to_string(),
            ProspectRecruitment {
                prospect,
                scouting_reports: BTreeMap::new(),
                courtships,
                commitment: CommitmentState::Open,
                commitment_history: Vec::new(),
            },
        );
    }

    state.audit.push(crate::models::RecruitingAuditEvent {
        week: 0,
        event: "production-cycle-initialized".to_owned(),
        prospect_id: None,
        program_id: Some(user_program.id.to_string()),
        explanations: vec![crate::models::NamedContribution {
            factor: "source-identity".to_owned(),
            contribution: 0,
            explanation: format!(
                "{} recruiting cycle initialized from season {} and the loaded world seed.",
                user_program.display_name, season.season_year
            ),
        }],
    });
    state.audit.push(crate::models::RecruitingAuditEvent {
        week: 0,
        event: "vacancy-authority-projected".to_owned(),
        prospect_id: None,
        program_id: None,
        explanations: vec![crate::models::NamedContribution {
            factor: "projected-vacancies".to_owned(),
            contribution: i32::try_from(total_vacancies).unwrap_or(i32::MAX),
            explanation: format!(
                "{prospect_count} prospects across all four pools were generated for {total_vacancies} authenticated roster vacancies across {} programs.",
                program_ids.len()
            ),
        }],
    });
    state.validate()?;
    Ok(state)
}

pub fn advance_production_recruiting_week(
    state: &mut RecruitingState,
    ai_actions: Vec<RecruitingAction>,
) -> Result<ProductionWeekOutcome, RecruitingError> {
    let mut candidate = state.clone();
    let mut action_results = Vec::with_capacity(ai_actions.len().saturating_add(1));
    action_results.push(candidate.apply_action_in_place(RecruitingAction::AdvanceWeek)?);
    for action in ai_actions {
        action_results.push(candidate.apply_action_in_place(action)?);
    }
    let decisions = resolve_production_prospect_decisions(&mut candidate)?;
    if candidate.production_context.is_some() {
        candidate.revision = candidate
            .revision
            .checked_add(1)
            .ok_or_else(|| RecruitingError::InvalidModel("revision overflow".to_owned()))?;
    }
    candidate.validate()?;
    *state = candidate;
    Ok(ProductionWeekOutcome {
        action_results,
        decisions,
    })
}

fn ranked_schools(
    state: &RecruitingState,
    prospect_id: &str,
) -> Result<Vec<(String, i32)>, RecruitingError> {
    let mut ranked = state.prospects[prospect_id]
        .courtships
        .keys()
        .map(|program_id| {
            state
                .evaluate_interest(prospect_id, program_id)
                .map(|evaluation| (program_id.clone(), evaluation.total))
        })
        .collect::<Result<Vec<_>, _>>()?;
    ranked.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));
    Ok(ranked)
}

// Retain only the last completed comparison. Using last week's final score as
// the baseline includes the user's pitches, visits and offers before Advance.
fn record_standing(
    state: &mut RecruitingState,
    prospect_id: &str,
    user: &str,
    ranked: &[(String, i32)],
) -> Result<(), RecruitingError> {
    let Some((index, (_, score))) = ranked.iter().enumerate().find(|(_, (id, _))| id == user)
    else {
        return Err(RecruitingError::CourtshipMissing {
            program_id: user.to_owned(),
            prospect_id: prospect_id.to_owned(),
        });
    };
    let standing = u16::try_from(index + 1).unwrap_or(u16::MAX);
    let recruitment = state
        .prospects
        .get_mut(prospect_id)
        .expect("ranked prospect");
    let courtship = recruitment.courtships.get_mut(user).expect("ranked school");
    let previous = courtship.last_week.take();
    courtship.last_week = Some(Box::new(RecruitingWeekChange {
        week: state.week,
        previous_standing: previous
            .as_ref()
            .map_or(standing, |snapshot| snapshot.standing),
        standing,
        previous_score: previous.as_ref().map_or(*score, |snapshot| snapshot.score),
        score: *score,
        previous_commitment: previous.map_or_else(
            || recruitment.commitment.clone(),
            |snapshot| snapshot.commitment,
        ),
        commitment: recruitment.commitment.clone(),
    }));
    Ok(())
}

fn resolve_production_prospect_decisions(
    state: &mut RecruitingState,
) -> Result<ProductionDecisionSummary, RecruitingError> {
    let context = state.production_context.clone().ok_or_else(|| {
        RecruitingError::InvalidModel(
            "production prospect decisions require an authenticated cycle context".to_owned(),
        )
    })?;
    let prospect_ids = state.prospects.keys().cloned().collect::<Vec<_>>();
    let mut summary = ProductionDecisionSummary::default();
    let mut remaining_slots = context
        .projected_vacancies
        .iter()
        .map(|(program_id, vacancies)| (program_id.clone(), u16::from(*vacancies)))
        .collect::<BTreeMap<_, _>>();
    for recruitment in state.prospects.values_mut() {
        // Older saves may have pending bids below the floor. Reopen verbals before
        // counting vacancies, preserving completed signings and binding agreements.
        if let CommitmentState::SoftVerbal { program_id, .. }
        | CommitmentState::FirmVerbal { program_id, .. } = &recruitment.commitment
            && !recruitment.has_qualifying_offer(program_id)
        {
            recruitment.commitment = CommitmentState::Open;
        }
        if let Some(program_id) = recruitment.commitment.committed_program() {
            let available = remaining_slots.get_mut(program_id).ok_or_else(|| {
                RecruitingError::InvalidModel(format!(
                    "committed program {program_id} has no vacancy authority"
                ))
            })?;
            *available = available.checked_sub(1).ok_or_else(|| {
                RecruitingError::InvalidModel(format!(
                    "program {program_id} has commitments beyond its projected vacancies"
                ))
            })?;
        }
    }

    for prospect_id in prospect_ids {
        let deadline = state.signing_week(state.prospects[&prospect_id].prospect.pool);
        if state.week > deadline
            && !matches!(
                state.prospects[&prospect_id].commitment,
                CommitmentState::Signed { .. }
            )
        {
            // No delayed commitment for an expired offer after roster capacity changes.
            // A closed race has no movement to show in the current weekly recap.
            if let Some(courtship) = state
                .prospects
                .get_mut(&prospect_id)
                .and_then(|r| r.courtships.get_mut(context.user_program_id.as_str()))
            {
                courtship.last_week = None;
            }
            continue;
        }
        let ranked = ranked_schools(state, &prospect_id)?;
        let offered = ranked
            .iter()
            .filter(|(program_id, _)| {
                state.prospects[&prospect_id].has_qualifying_offer(program_id)
            })
            .cloned()
            .collect::<Vec<_>>();
        let consideration_ids = ranked
            .iter()
            .take(8)
            .map(|(program_id, _)| program_id.clone())
            .collect::<Vec<_>>();

        if matches!(
            state.prospects[&prospect_id].commitment,
            CommitmentState::Open
        ) {
            state.apply_action_in_place(RecruitingAction::UpdateConsideration {
                prospect_id: prospect_id.clone(),
                stage: ConsiderationStage::Interested,
                program_ids: consideration_ids.clone(),
            })?;
            summary.consideration_updates = summary.consideration_updates.saturating_add(1);
        }
        if state.week >= deadline.saturating_sub(4)
            && matches!(
                state.prospects[&prospect_id].commitment,
                CommitmentState::Interested { .. }
            )
        {
            state.apply_action_in_place(RecruitingAction::UpdateConsideration {
                prospect_id: prospect_id.clone(),
                stage: ConsiderationStage::TopGroup,
                program_ids: consideration_ids.iter().take(5).cloned().collect(),
            })?;
            summary.consideration_updates = summary.consideration_updates.saturating_add(1);
        }
        if state.week >= deadline.saturating_sub(3)
            && matches!(
                state.prospects[&prospect_id].commitment,
                CommitmentState::TopGroup { .. }
            )
        {
            state.apply_action_in_place(RecruitingAction::UpdateConsideration {
                prospect_id: prospect_id.clone(),
                stage: ConsiderationStage::Finalist,
                program_ids: consideration_ids.iter().take(3).cloned().collect(),
            })?;
            summary.consideration_updates = summary.consideration_updates.saturating_add(1);
        }

        let committed_before_decision = state.prospects[&prospect_id]
            .commitment
            .committed_program()
            .map(str::to_owned);
        let best_offered = offered
            .iter()
            .find(|(program_id, _)| {
                committed_before_decision.as_deref() == Some(program_id.as_str())
                    || remaining_slots.get(program_id).copied().unwrap_or(0) > 0
            })
            .map(|(program_id, _)| program_id.clone());
        if let Some(best_program_id) = best_offered.as_deref() {
            let committed_program = state.prospects[&prospect_id]
                .commitment
                .committed_program()
                .map(str::to_owned);
            if state.week < deadline
                && committed_program
                    .as_deref()
                    .is_some_and(|program_id| program_id != best_program_id)
                && matches!(
                    state.prospects[&prospect_id].commitment,
                    CommitmentState::SoftVerbal { .. } | CommitmentState::FirmVerbal { .. }
                )
            {
                let incumbent_program_id = committed_program.clone();
                state.apply_action_in_place(RecruitingAction::Challenge {
                    prospect_id: prospect_id.clone(),
                    challenger_program_id: best_program_id.to_owned(),
                    trigger: ChallengeTrigger::WeeklyCheckpoint,
                    signing_exception: None,
                })?;
                let program_after_challenge = state.prospects[&prospect_id]
                    .commitment
                    .committed_program()
                    .map(str::to_owned);
                if incumbent_program_id != program_after_challenge {
                    if let Some(program_id) = incumbent_program_id {
                        let available = remaining_slots.get_mut(&program_id).ok_or_else(|| {
                            RecruitingError::InvalidModel(format!(
                                "commitment owner {program_id} has no vacancy authority"
                            ))
                        })?;
                        *available = available.saturating_add(1);
                    }
                    if let Some(program_id) = program_after_challenge {
                        let available = remaining_slots.get_mut(&program_id).ok_or_else(|| {
                            RecruitingError::InvalidModel(format!(
                                "challenge winner {program_id} has no vacancy authority"
                            ))
                        })?;
                        *available = available.checked_sub(1).ok_or_else(|| {
                            RecruitingError::InvalidModel(format!(
                                "challenge would exceed projected vacancies for {program_id}"
                            ))
                        })?;
                    }
                }
                summary.challenges = summary.challenges.saturating_add(1);
            }
            if state.week >= deadline.saturating_sub(2)
                && !matches!(
                    state.prospects[&prospect_id].commitment,
                    CommitmentState::SoftVerbal { .. }
                        | CommitmentState::FirmVerbal { .. }
                        | CommitmentState::Signed { .. }
                        | CommitmentState::Enrolled { .. }
                )
            {
                state.apply_action_in_place(RecruitingAction::Commit {
                    prospect_id: prospect_id.clone(),
                    program_id: best_program_id.to_owned(),
                    level: CommitmentLevel::Soft,
                })?;
                let available = remaining_slots.get_mut(best_program_id).ok_or_else(|| {
                    RecruitingError::InvalidModel(format!(
                        "commitment winner {best_program_id} has no vacancy authority"
                    ))
                })?;
                *available = available.checked_sub(1).ok_or_else(|| {
                    RecruitingError::InvalidModel(format!(
                        "commitment would exceed projected vacancies for {best_program_id}"
                    ))
                })?;
                summary.soft_commitments = summary.soft_commitments.saturating_add(1);
            }
            if state.week >= deadline.saturating_sub(1)
                && matches!(
                    state.prospects[&prospect_id].commitment,
                    CommitmentState::SoftVerbal { .. }
                )
            {
                let program_id = state.prospects[&prospect_id]
                    .commitment
                    .committed_program()
                    .expect("soft commitment has owner")
                    .to_owned();
                state.apply_action_in_place(RecruitingAction::Commit {
                    prospect_id: prospect_id.clone(),
                    program_id,
                    level: CommitmentLevel::Firm,
                })?;
                summary.firm_commitments = summary.firm_commitments.saturating_add(1);
            }
            if state.week >= deadline
                && matches!(
                    state.prospects[&prospect_id].commitment,
                    CommitmentState::SoftVerbal { .. } | CommitmentState::FirmVerbal { .. }
                )
            {
                state.apply_action_in_place(RecruitingAction::Sign {
                    prospect_id: prospect_id.clone(),
                })?;
                summary.signings = summary.signings.saturating_add(1);
            }
        } else if state.week == deadline {
            state.audit.push(RecruitingAuditEvent {
                week: state.week,
                event: "signing-deadline-unresolved".to_owned(),
                prospect_id: Some(prospect_id.clone()),
                program_id: None,
                explanations: vec![NamedContribution {
                    factor: "funded-offers".to_owned(),
                    contribution: 0,
                    explanation:
                        "No funded offer with authenticated roster capacity was available at the pool-specific signing deadline; no signing was fabricated."
                            .to_owned(),
                }],
            });
            summary.unresolved_deadlines = summary.unresolved_deadlines.saturating_add(1);
        }
        if state.week > deadline
            && matches!(
                state.prospects[&prospect_id].commitment,
                CommitmentState::Signed { .. }
            )
        {
            state.apply_action_in_place(RecruitingAction::Enroll {
                prospect_id: prospect_id.clone(),
                season: context.season_year.saturating_add(1),
            })?;
            summary.enrollments = summary.enrollments.saturating_add(1);
        }
        record_standing(
            state,
            &prospect_id,
            context.user_program_id.as_str(),
            &ranked,
        )?;
    }
    state.validate()?;
    Ok(summary)
}

fn production_seed(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    user_program_id: &ProgramId,
) -> u64 {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/recruiting-production/v1\0");
    hasher.update(world.save_seed.as_bytes());
    hasher.update(b"\0");
    hasher.update(season.season_id.as_str().as_bytes());
    hasher.update(b"\0");
    hasher.update(user_program_id.as_str().as_bytes());
    let digest = hasher.finalize();
    u64::from_le_bytes(
        digest.as_bytes()[..8]
            .try_into()
            .expect("eight digest bytes"),
    )
}

fn prospect_id(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    index: usize,
) -> Result<PlayerId, RecruitingError> {
    let digest = blake3::hash(
        format!(
            "cbb-game/recruiting-prospect/v1|{}|{}|{index}",
            world.save_seed, season.season_id
        )
        .as_bytes(),
    );
    PlayerId::new(format!("ply_r{}", &digest.to_hex().as_str()[..16]))
        .map_err(|error| RecruitingError::InvalidModel(error.to_string()))
}

fn recruiting_programs(world: &WorldSnapshot, user_program_id: &ProgramId) -> Vec<ProgramId> {
    let mut programs = vec![user_program_id.clone()];
    programs.extend(
        world
            .universe
            .programs
            .iter()
            .filter(|program| &program.id != user_program_id)
            .map(|program| program.id.clone()),
    );
    programs
}

fn prospect_programs(programs: &[ProgramId], index: usize) -> Vec<ProgramId> {
    let mut selected = vec![programs[0].clone()];
    let competitor_count = programs.len() - 1;
    for offset in 0..AI_COURTSHIP_COUNT {
        let candidate = 1 + (index * 3 + offset * 5) % competitor_count;
        if !selected.contains(&programs[candidate]) {
            selected.push(programs[candidate].clone());
        }
    }
    let mut cursor = 1;
    while selected.len() <= AI_COURTSHIP_COUNT {
        if !selected.contains(&programs[cursor]) {
            selected.push(programs[cursor].clone());
        }
        cursor += 1;
    }
    selected
}

fn talent_profile(public_grade: u16, pool: RecruitingPool, rng: &mut ChaCha8Rng) -> TalentProfile {
    let readiness_boost = i32::from(pool.profile().immediate_readiness_emphasis) - 55;
    TalentProfile {
        current_ability: jitter(public_grade, 55, rng),
        potential: jitter(public_grade.saturating_add(45).min(1_000), 70, rng),
        physical_profile: jitter(public_grade, 65, rng),
        production: jitter(public_grade, 80, rng),
        competition: jitter(public_grade.saturating_sub(35), 85, rng),
        immediate_readiness: jitter_signed(public_grade, readiness_boost, 55, rng),
    }
}

fn jitter(value: u16, radius: i32, rng: &mut ChaCha8Rng) -> u16 {
    jitter_signed(value, 0, radius, rng)
}

fn jitter_signed(value: u16, shift: i32, radius: i32, rng: &mut ChaCha8Rng) -> u16 {
    (i32::from(value) + shift + rng.random_range(-radius..=radius)).clamp(300, 1_000) as u16
}

fn priority_vector(rng: &mut ChaCha8Rng) -> PriorityVector {
    let mut priority = || rng.random_range(15..=100);
    PriorityVector {
        compensation: priority(),
        playing_time: priority(),
        starting_opportunity: priority(),
        offensive_role: priority(),
        winning: priority(),
        coach_relationship: priority(),
        development: priority(),
        prestige: priority(),
        system_fit: priority(),
        location: priority(),
        exposure: priority(),
        stability: priority(),
        academics: priority(),
        teammates: priority(),
    }
}

fn interest_fit(seed: u64, prospect: usize, slot: usize, user_program: bool) -> InterestVector {
    let mut rng = ChaCha8Rng::seed_from_u64(
        seed ^ (prospect as u64).rotate_left(17) ^ (slot as u64).rotate_left(41),
    );
    let mut fit = || rng.random_range(300_i32..=900_i32);
    let user_bonus = if user_program {
        ((prospect % 9) as i32 - 4) * 24
    } else {
        0
    };
    InterestVector {
        compensation: (fit() + user_bonus).clamp(0, 1_000),
        playing_time: (fit() + user_bonus).clamp(0, 1_000),
        starting_opportunity: (fit() + user_bonus).clamp(0, 1_000),
        offensive_role: (fit() + user_bonus).clamp(0, 1_000),
        winning: (fit() + user_bonus).clamp(0, 1_000),
        coach_relationship: (fit() + user_bonus).clamp(0, 1_000),
        development: (fit() + user_bonus).clamp(0, 1_000),
        prestige: (fit() + user_bonus).clamp(0, 1_000),
        system_fit: (fit() + user_bonus).clamp(0, 1_000),
        location: (fit() + user_bonus).clamp(0, 1_000),
        exposure: (fit() + user_bonus).clamp(0, 1_000),
        stability: (fit() + user_bonus).clamp(0, 1_000),
        academics: (fit() + user_bonus).clamp(0, 1_000),
        teammates: (fit() + user_bonus).clamp(0, 1_000),
    }
}

fn initial_priority(index: usize, prospect_count: usize) -> BoardPriority {
    let percentile = index.saturating_mul(100) / prospect_count.max(1);
    match percentile {
        0..=7 => BoardPriority::MustHave,
        8..=24 => BoardPriority::Priority,
        25..=54 => BoardPriority::Backup,
        _ => BoardPriority::Watch,
    }
}

fn height_for(position: &str, rng: &mut ChaCha8Rng) -> u8 {
    match position {
        "PG" => rng.random_range(70..=76),
        "SG" => rng.random_range(73..=79),
        "SF" => rng.random_range(76..=82),
        "PF" => rng.random_range(79..=84),
        _ => rng.random_range(81..=87),
    }
}

fn weight_for(position: &str, rng: &mut ChaCha8Rng) -> u16 {
    match position {
        "PG" => rng.random_range(165..=205),
        "SG" => rng.random_range(180..=220),
        "SF" => rng.random_range(195..=240),
        "PF" => rng.random_range(215..=270),
        _ => rng.random_range(235..=305),
    }
}

fn class_label(pool: RecruitingPool, season_year: u16) -> String {
    match pool {
        RecruitingPool::HighSchool => format!("Class of {}", season_year + 1),
        RecruitingPool::TransferPortal => "Transfer — upperclass".to_owned(),
        RecruitingPool::JuniorCollege => "JUCO sophomore".to_owned(),
        RecruitingPool::International => format!("International {}", season_year + 1),
    }
}
