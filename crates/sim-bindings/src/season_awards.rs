use std::collections::{BTreeMap, BTreeSet};

use sim_models::{
    BasketballSnapshot, ClassYear, ConferenceId, Player, ProgramId, SeasonId, UniverseSnapshot,
};
use sim_postseason::{
    AwardBallot, AwardCandidate, AwardKind, AwardResult, FactKind, HistoricalEntity,
    PostseasonError, ProgramSeasonAggregate, Score, StoredFact, select_awards,
};

const MAX_BALLOT_CANDIDATES: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SeasonAwards {
    pub awards: Vec<AwardResult>,
    pub supporting_facts: Vec<StoredFact>,
}

pub(crate) struct SeasonAwardContext<'a> {
    pub universe: &'a UniverseSnapshot,
    pub basketball: &'a BasketballSnapshot,
    pub aggregates: &'a [ProgramSeasonAggregate],
    pub season_id: &'a SeasonId,
    pub season_year: u16,
    pub national_champion_id: &'a ProgramId,
    pub secondary_champion_id: &'a ProgramId,
    pub conference_champions: &'a BTreeMap<ConferenceId, ProgramId>,
}

#[derive(Debug, Clone)]
struct PlayerCandidate {
    program_id: ProgramId,
    conference_id: ConferenceId,
    candidate: AwardCandidate,
}

#[derive(Debug, Clone)]
struct CoachCandidate {
    conference_id: ConferenceId,
    candidate: AwardCandidate,
}

pub(crate) fn build_season_awards(
    context: SeasonAwardContext<'_>,
) -> Result<SeasonAwards, PostseasonError> {
    let SeasonAwardContext {
        universe,
        basketball,
        aggregates,
        season_id,
        season_year,
        national_champion_id,
        secondary_champion_id,
        conference_champions,
    } = context;
    let aggregate_by_program = aggregates
        .iter()
        .map(|aggregate| (aggregate.program_id.clone(), aggregate))
        .collect::<BTreeMap<_, _>>();
    let conference_by_program = universe
        .programs
        .iter()
        .map(|program| (program.id.clone(), program.conference_id.clone()))
        .collect::<BTreeMap<_, _>>();
    let player_by_id = basketball
        .players
        .iter()
        .map(|player| (player.id.clone(), player))
        .collect::<BTreeMap<_, _>>();

    let mut supporting_facts = Vec::new();
    let mut players = Vec::new();
    let mut coaches = Vec::new();

    for roster in &basketball.rosters {
        let conference_id = conference_by_program
            .get(&roster.program_id)
            .ok_or_else(|| {
                PostseasonError::InvalidInput(format!(
                    "award roster references unknown program {}",
                    roster.program_id
                ))
            })?
            .clone();
        let aggregate = aggregate_by_program
            .get(&roster.program_id)
            .ok_or_else(|| {
                PostseasonError::InvalidInput(format!(
                    "award roster {} lacks a season aggregate",
                    roster.program_id
                ))
            })?;
        let team_success = team_success_score(aggregate);

        let coach = basketball
            .coaches
            .iter()
            .find(|coach| coach.id == roster.head_coach_id)
            .ok_or_else(|| {
                PostseasonError::InvalidInput(format!(
                    "award roster {} references an unknown coach",
                    roster.program_id
                ))
            })?;
        let coach_fact_id = format!("fact-award-coach-{}-{}", season_year, coach.id);
        supporting_facts.push(StoredFact {
            fact_id: coach_fact_id.clone(),
            season_id: season_id.clone(),
            kind: FactKind::Milestone,
            subjects: vec![
                HistoricalEntity::Coach(coach.id.clone()),
                HistoricalEntity::Program(roster.program_id.clone()),
            ],
            numeric_value: Some(i64::from(team_success.value())),
            summary: format!(
                "{} led {} through the {} season with a {} / 1000 team-success score.",
                coach.id,
                roster.program_id,
                season_year,
                team_success.value()
            ),
        });
        coaches.push(CoachCandidate {
            conference_id: conference_id.clone(),
            candidate: AwardCandidate {
                subject: HistoricalEntity::Coach(coach.id.clone()),
                production: score(u16::from(coach.attributes.offensive_coaching.value()) * 10),
                efficiency: score(u16::from(coach.attributes.game_management.value()) * 10),
                team_success,
                role: score(u16::from(coach.attributes.motivation_and_culture.value()) * 10),
                defense: score(u16::from(coach.attributes.defensive_coaching.value()) * 10),
                reputation: score(
                    u16::from(coach.attributes.media_and_reputation_management.value()) * 10,
                ),
                eligible_freshman: false,
                supporting_fact_ids: vec![coach_fact_id],
            },
        });

        for player_id in &roster.player_ids {
            let player = player_by_id.get(player_id).ok_or_else(|| {
                PostseasonError::InvalidInput(format!(
                    "award roster {} references unknown player {}",
                    roster.program_id, player_id
                ))
            })?;
            let fact_id = format!("fact-award-player-{}-{}", season_year, player.id);
            supporting_facts.push(StoredFact {
                fact_id: fact_id.clone(),
                season_id: season_id.clone(),
                kind: FactKind::Milestone,
                subjects: vec![
                    HistoricalEntity::Player(player.id.clone()),
                    HistoricalEntity::Program(roster.program_id.clone()),
                ],
                numeric_value: Some(i64::from(player.attributes.average())),
                summary: format!(
                    "{} represented {} in the {} season award pool with an overall rating of {}.",
                    player.id,
                    roster.program_id,
                    season_year,
                    player.attributes.average()
                ),
            });
            players.push(PlayerCandidate {
                program_id: roster.program_id.clone(),
                conference_id: conference_id.clone(),
                candidate: player_award_candidate(player, team_success, fact_id),
            });
        }
    }

    if players.is_empty() || coaches.is_empty() {
        return Err(PostseasonError::InvalidInput(
            "season awards require player and coach candidates".to_owned(),
        ));
    }

    let mut awards = Vec::new();
    let mut claimed_all_america = BTreeSet::new();
    select_player_ballot(
        &mut awards,
        &supporting_facts,
        national_player_pool(&players, AwardKind::NationalPlayerOfYear, &BTreeSet::new()),
        format!("award-national-player-{season_year}"),
        AwardKind::NationalPlayerOfYear,
        1,
    )?;
    select_player_ballot(
        &mut awards,
        &supporting_facts,
        national_player_pool(&players, AwardKind::FreshmanOfYear, &BTreeSet::new()),
        format!("award-national-freshman-{season_year}"),
        AwardKind::FreshmanOfYear,
        1,
    )?;
    select_player_ballot(
        &mut awards,
        &supporting_facts,
        national_player_pool(&players, AwardKind::DefensivePlayerOfYear, &BTreeSet::new()),
        format!("award-national-defense-{season_year}"),
        AwardKind::DefensivePlayerOfYear,
        1,
    )?;
    select_coach_ballot(
        &mut awards,
        &supporting_facts,
        coaches.clone(),
        format!("award-national-coach-{season_year}"),
        1,
    )?;

    for (kind, suffix) in [
        (AwardKind::AllAmericaFirstTeam, "first"),
        (AwardKind::AllAmericaSecondTeam, "second"),
        (AwardKind::AllAmericaThirdTeam, "third"),
    ] {
        let before = awards.len();
        select_player_ballot(
            &mut awards,
            &supporting_facts,
            national_player_pool(&players, kind, &claimed_all_america),
            format!("award-all-america-{suffix}-{season_year}"),
            kind,
            5,
        )?;
        claimed_all_america.extend(awards[before..].iter().filter_map(
            |award| match &award.winner {
                HistoricalEntity::Player(player_id) => Some(player_id.clone()),
                _ => None,
            },
        ));
    }

    select_tournament_mop(
        &mut awards,
        &supporting_facts,
        &players,
        national_champion_id,
        format!("award-national-tournament-mop-{season_year}"),
    )?;
    select_tournament_mop(
        &mut awards,
        &supporting_facts,
        &players,
        secondary_champion_id,
        format!("award-secondary-tournament-mop-{season_year}"),
    )?;

    for conference in &universe.conferences {
        let conference_players = players
            .iter()
            .filter(|candidate| candidate.conference_id == conference.id)
            .cloned()
            .collect::<Vec<_>>();
        let conference_coaches = coaches
            .iter()
            .filter(|candidate| candidate.conference_id == conference.id)
            .cloned()
            .collect::<Vec<_>>();
        if conference_players.is_empty() || conference_coaches.is_empty() {
            return Err(PostseasonError::InvalidInput(format!(
                "conference {} lacks award candidates",
                conference.id
            )));
        }

        select_player_ballot(
            &mut awards,
            &supporting_facts,
            ranked_player_pool(
                conference_players.clone(),
                AwardKind::ConferencePlayerOfYear,
                &BTreeSet::new(),
            ),
            format!("award-{}-player-{season_year}", conference.id),
            AwardKind::ConferencePlayerOfYear,
            1,
        )?;
        select_player_ballot(
            &mut awards,
            &supporting_facts,
            ranked_player_pool(
                conference_players.clone(),
                AwardKind::ConferenceFreshmanOfYear,
                &BTreeSet::new(),
            ),
            format!("award-{}-freshman-{season_year}", conference.id),
            AwardKind::ConferenceFreshmanOfYear,
            1,
        )?;
        select_player_ballot(
            &mut awards,
            &supporting_facts,
            ranked_player_pool(
                conference_players.clone(),
                AwardKind::ConferenceDefensivePlayerOfYear,
                &BTreeSet::new(),
            ),
            format!("award-{}-defense-{season_year}", conference.id),
            AwardKind::ConferenceDefensivePlayerOfYear,
            1,
        )?;
        select_coach_ballot(
            &mut awards,
            &supporting_facts,
            conference_coaches,
            format!("award-{}-coach-{season_year}", conference.id),
            1,
        )?;

        let mut claimed_all_conference = BTreeSet::new();
        for (kind, suffix) in [
            (AwardKind::AllConferenceFirstTeam, "first"),
            (AwardKind::AllConferenceSecondTeam, "second"),
        ] {
            let before = awards.len();
            select_player_ballot(
                &mut awards,
                &supporting_facts,
                ranked_player_pool(conference_players.clone(), kind, &claimed_all_conference),
                format!(
                    "award-{}-all-conference-{suffix}-{season_year}",
                    conference.id
                ),
                kind,
                5,
            )?;
            claimed_all_conference.extend(awards[before..].iter().filter_map(|award| {
                match &award.winner {
                    HistoricalEntity::Player(player_id) => Some(player_id.clone()),
                    _ => None,
                }
            }));
        }

        if let Some(champion_id) = conference_champions.get(&conference.id) {
            select_tournament_mop(
                &mut awards,
                &supporting_facts,
                &players,
                champion_id,
                format!("award-{}-tournament-mop-{season_year}", conference.id),
            )?;
        }
    }

    awards.sort_by(|left, right| {
        left.award_id
            .cmp(&right.award_id)
            .then_with(|| left.place.cmp(&right.place))
    });
    supporting_facts.sort_by(|left, right| left.fact_id.cmp(&right.fact_id));
    Ok(SeasonAwards {
        awards,
        supporting_facts,
    })
}

fn player_award_candidate(player: &Player, team_success: Score, fact_id: String) -> AwardCandidate {
    let attributes = &player.attributes;
    AwardCandidate {
        subject: HistoricalEntity::Player(player.id.clone()),
        production: average_score(&[
            attributes.finishing.value(),
            attributes.midrange.value(),
            attributes.three_point.value(),
            attributes.free_throw.value(),
            attributes.ball_handling.value(),
            attributes.passing.value(),
        ]),
        efficiency: average_score(&[
            attributes.finishing.value(),
            attributes.three_point.value(),
            attributes.free_throw.value(),
            attributes.basketball_iq.value(),
        ]),
        team_success,
        role: average_score(&[
            player.tendencies.usage.value(),
            attributes.passing.value(),
            attributes.basketball_iq.value(),
            player.personality.presence.value(),
        ]),
        defense: average_score(&[
            attributes.perimeter_defense.value(),
            attributes.interior_defense.value(),
            attributes.offensive_rebounding.value(),
            attributes.defensive_rebounding.value(),
            attributes.athleticism.value(),
        ]),
        reputation: average_score(&[
            attributes.average(),
            player.personality.presence.value(),
            player.personality.drive.value(),
        ]),
        eligible_freshman: player.eligibility.class_year == ClassYear::Freshman,
        supporting_fact_ids: vec![fact_id],
    }
}

fn team_success_score(aggregate: &ProgramSeasonAggregate) -> Score {
    let games = u32::from(aggregate.wins) + u32::from(aggregate.losses);
    if games == 0 {
        return score(500);
    }
    score(((u32::from(aggregate.wins) * 1_000) / games) as u16)
}

fn average_score(values: &[u8]) -> Score {
    let total = values.iter().map(|value| u16::from(*value)).sum::<u16>();
    score((total / u16::try_from(values.len()).unwrap_or(1)) * 10)
}

fn score(value: u16) -> Score {
    Score::new(value.min(Score::MAX)).expect("season-award score is bounded")
}

fn national_player_pool(
    candidates: &[PlayerCandidate],
    kind: AwardKind,
    excluded: &BTreeSet<sim_models::PlayerId>,
) -> Vec<PlayerCandidate> {
    ranked_player_pool(candidates.to_vec(), kind, excluded)
}

fn ranked_player_pool(
    mut candidates: Vec<PlayerCandidate>,
    kind: AwardKind,
    excluded: &BTreeSet<sim_models::PlayerId>,
) -> Vec<PlayerCandidate> {
    candidates.retain(|candidate| {
        !matches!(
            kind,
            AwardKind::FreshmanOfYear | AwardKind::ConferenceFreshmanOfYear
        ) || candidate.candidate.eligible_freshman
    });
    candidates.retain(|candidate| match &candidate.candidate.subject {
        HistoricalEntity::Player(player_id) => !excluded.contains(player_id),
        _ => false,
    });
    candidates.sort_by(|left, right| {
        candidate_score(&right.candidate, kind)
            .cmp(&candidate_score(&left.candidate, kind))
            .then_with(|| left.candidate.subject.cmp(&right.candidate.subject))
    });
    candidates.truncate(MAX_BALLOT_CANDIDATES);
    candidates
}

fn candidate_score(candidate: &AwardCandidate, kind: AwardKind) -> u32 {
    let weights: [u32; 6] = match kind {
        AwardKind::NationalPlayerOfYear => [300, 200, 200, 100, 50, 150],
        AwardKind::FreshmanOfYear | AwardKind::ConferenceFreshmanOfYear => {
            [280, 180, 180, 140, 80, 140]
        }
        AwardKind::DefensivePlayerOfYear | AwardKind::ConferenceDefensivePlayerOfYear => {
            [100, 100, 150, 100, 500, 50]
        }
        AwardKind::AllAmericaFirstTeam
        | AwardKind::AllAmericaSecondTeam
        | AwardKind::AllAmericaThirdTeam
        | AwardKind::AllConferenceFirstTeam
        | AwardKind::AllConferenceSecondTeam => [250, 200, 150, 150, 150, 100],
        AwardKind::ConferencePlayerOfYear => [250, 180, 220, 120, 100, 130],
        AwardKind::TournamentMostOutstandingPlayer => [300, 180, 300, 100, 70, 50],
        AwardKind::CoachOfYear => [50, 100, 450, 100, 50, 250],
    };
    let values = [
        candidate.production.value(),
        candidate.efficiency.value(),
        candidate.team_success.value(),
        candidate.role.value(),
        candidate.defense.value(),
        candidate.reputation.value(),
    ];
    weights
        .iter()
        .zip(values)
        .map(|(weight, value)| *weight * u32::from(value))
        .sum::<u32>()
        / 1_000
}

fn select_player_ballot(
    awards: &mut Vec<AwardResult>,
    facts: &[StoredFact],
    candidates: Vec<PlayerCandidate>,
    award_id: String,
    kind: AwardKind,
    winner_count: u8,
) -> Result<(), PostseasonError> {
    if candidates.len() < usize::from(winner_count) {
        return Ok(());
    }
    let ballot = AwardBallot {
        award_id,
        kind,
        winner_count,
        candidates: candidates
            .into_iter()
            .map(|candidate| candidate.candidate)
            .collect(),
    };
    awards.extend(select_awards(&[ballot], facts)?);
    Ok(())
}

fn select_coach_ballot(
    awards: &mut Vec<AwardResult>,
    facts: &[StoredFact],
    mut candidates: Vec<CoachCandidate>,
    award_id: String,
    winner_count: u8,
) -> Result<(), PostseasonError> {
    candidates.sort_by(|left, right| {
        candidate_score(&right.candidate, AwardKind::CoachOfYear)
            .cmp(&candidate_score(&left.candidate, AwardKind::CoachOfYear))
            .then_with(|| left.candidate.subject.cmp(&right.candidate.subject))
    });
    candidates.truncate(MAX_BALLOT_CANDIDATES);
    let ballot = AwardBallot {
        award_id,
        kind: AwardKind::CoachOfYear,
        winner_count,
        candidates: candidates
            .into_iter()
            .map(|candidate| candidate.candidate)
            .collect(),
    };
    awards.extend(select_awards(&[ballot], facts)?);
    Ok(())
}

fn select_tournament_mop(
    awards: &mut Vec<AwardResult>,
    facts: &[StoredFact],
    candidates: &[PlayerCandidate],
    champion_id: &ProgramId,
    award_id: String,
) -> Result<(), PostseasonError> {
    let champion_candidates = candidates
        .iter()
        .filter(|candidate| &candidate.program_id == champion_id)
        .cloned()
        .collect::<Vec<_>>();
    select_player_ballot(
        awards,
        facts,
        ranked_player_pool(
            champion_candidates,
            AwardKind::TournamentMostOutstandingPlayer,
            &BTreeSet::new(),
        ),
        award_id,
        AwardKind::TournamentMostOutstandingPlayer,
        1,
    )
}

#[cfg(test)]
mod tests {
    use super::{SeasonAwardContext, build_season_awards};
    use std::collections::{BTreeMap, BTreeSet};

    use sim_models::SeasonId;
    use sim_postseason::{AwardKind, HistoricalEntity, ProgramSeasonAggregate};
    use sim_world::{create_generated_world, generate_basketball_snapshot};

    #[test]
    fn production_universe_publishes_complete_deterministic_award_book() {
        let world = create_generated_world(44_901, 2026).expect("world");
        let basketball = generate_basketball_snapshot(&world.universe, &world.ruleset, 44_901)
            .expect("basketball");
        let aggregates = world
            .universe
            .programs
            .iter()
            .enumerate()
            .map(|(index, program)| ProgramSeasonAggregate {
                program_id: program.id.clone(),
                wins: 12 + u16::try_from(index % 20).expect("bounded"),
                losses: 3 + u16::try_from(index % 8).expect("bounded"),
                points_for: 2_000 + u32::try_from(index).expect("bounded"),
                points_against: 1_700 + u32::try_from(index).expect("bounded"),
            })
            .collect::<Vec<_>>();
        let conference_champions = world
            .universe
            .conferences
            .iter()
            .map(|conference| {
                let champion = world
                    .universe
                    .programs
                    .iter()
                    .find(|program| program.conference_id == conference.id)
                    .expect("conference member");
                (conference.id.clone(), champion.id.clone())
            })
            .collect::<BTreeMap<_, _>>();
        let national_champion = world.universe.programs[0].id.clone();
        let secondary_champion = world.universe.programs[1].id.clone();
        let season_id = SeasonId::new("ssn_00002026").expect("season ID");

        let first = build_season_awards(SeasonAwardContext {
            universe: &world.universe,
            basketball: &basketball,
            aggregates: &aggregates,
            season_id: &season_id,
            season_year: 2026,
            national_champion_id: &national_champion,
            secondary_champion_id: &secondary_champion,
            conference_champions: &conference_champions,
        })
        .expect("awards");
        let repeated = build_season_awards(SeasonAwardContext {
            universe: &world.universe,
            basketball: &basketball,
            aggregates: &aggregates,
            season_id: &season_id,
            season_year: 2026,
            national_champion_id: &national_champion,
            secondary_champion_id: &secondary_champion,
            conference_champions: &conference_champions,
        })
        .expect("repeated awards");

        assert_eq!(first, repeated);
        assert!(first.awards.len() > 400);
        assert_eq!(
            first.supporting_facts.len(),
            basketball.players.len() + basketball.coaches.len()
        );
        for kind in [
            AwardKind::NationalPlayerOfYear,
            AwardKind::FreshmanOfYear,
            AwardKind::DefensivePlayerOfYear,
            AwardKind::CoachOfYear,
            AwardKind::AllAmericaFirstTeam,
            AwardKind::AllAmericaSecondTeam,
            AwardKind::AllAmericaThirdTeam,
            AwardKind::ConferencePlayerOfYear,
            AwardKind::ConferenceFreshmanOfYear,
            AwardKind::ConferenceDefensivePlayerOfYear,
            AwardKind::AllConferenceFirstTeam,
            AwardKind::AllConferenceSecondTeam,
            AwardKind::TournamentMostOutstandingPlayer,
        ] {
            assert!(first.awards.iter().any(|award| award.kind == kind));
        }
        let all_america_winners = first
            .awards
            .iter()
            .filter(|award| {
                matches!(
                    award.kind,
                    AwardKind::AllAmericaFirstTeam
                        | AwardKind::AllAmericaSecondTeam
                        | AwardKind::AllAmericaThirdTeam
                )
            })
            .filter_map(|award| match &award.winner {
                HistoricalEntity::Player(player_id) => Some(player_id.clone()),
                _ => None,
            })
            .collect::<Vec<_>>();
        assert_eq!(all_america_winners.len(), 15);
        assert_eq!(
            all_america_winners.iter().collect::<BTreeSet<_>>().len(),
            all_america_winners.len()
        );
        let controlled_program = &world.universe.programs[0].id;
        let visible_award_count = first
            .awards
            .iter()
            .filter(|award| {
                award.award_id.starts_with("award-national-")
                    || award.award_id.starts_with("award-secondary-")
                    || matches!(
                        award.kind,
                        AwardKind::AllAmericaFirstTeam
                            | AwardKind::AllAmericaSecondTeam
                            | AwardKind::AllAmericaThirdTeam
                    )
                    || first.supporting_facts.iter().any(|fact| {
                        fact.subjects.contains(&award.winner)
                            && fact
                                .subjects
                                .contains(&HistoricalEntity::Program(controlled_program.clone()))
                    })
            })
            .count();
        assert!(visible_award_count > 20);
        assert!(visible_award_count <= 256);
    }
}
