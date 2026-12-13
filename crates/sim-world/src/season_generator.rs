pub(crate) mod division_one;
pub(crate) use division_one::advance_invitational_rounds;
pub use division_one::{invitational_label, next_invitational_checkpoint};

use std::collections::{BTreeMap, BTreeSet};

use sim_models::{
    BRACKET_SCHEMA_VERSION, BracketId, BracketKind, BracketStatus,
    CONFERENCE_FORMAT_SCHEMA_VERSION, ConferenceFormat, ConferenceId, ConferenceTournamentFormat,
    GameId, GameStatus, PollKind, ProgramId, RANKINGS_SCHEMA_VERSION, RNG_VERSION, RankingEntry,
    RankingsSnapshot, SCHEDULE_SCHEMA_VERSION, SEASON_GENERATOR_VERSION, SEASON_SCHEMA_VERSION,
    STANDINGS_SCHEMA_VERSION, ScheduleSnapshot, ScheduledGame, SeasonModelError, SeasonSnapshot,
    StandingEntry, StandingsSnapshot, TournamentBracket, UniverseSnapshot, VenueType,
    WorldSnapshot,
};
use thiserror::Error;

const NONCONFERENCE_START_DAY: u16 = 160;
const CONFERENCE_START_DAY: u16 = 220;
const NATIONAL_FIELD_SIZE: u16 = 68;

#[derive(Debug, Error)]
pub enum SeasonGenerationError {
    #[error(transparent)]
    Model(#[from] SeasonModelError),
    #[error(transparent)]
    StableId(#[from] sim_models::StableIdError),
    #[error("conference {0} cannot satisfy the configured schedule")]
    UnsupportedConferenceFormat(ConferenceId),
    #[error("conference schedule requires too many conflict-free date slots")]
    ConferenceDateOverflow,
}

#[derive(Debug, Clone)]
struct Matchup {
    home: ProgramId,
    away: ProgramId,
    conference_id: Option<ConferenceId>,
    day: u16,
}

#[derive(Debug, Clone)]
struct UndirectedMatchup {
    left: ProgramId,
    right: ProgramId,
    day: u16,
}

pub fn generate_season_snapshot(
    world: &WorldSnapshot,
) -> Result<SeasonSnapshot, SeasonGenerationError> {
    let universe = &world.universe;
    let ruleset = &world.ruleset;
    let real = ruleset.id.as_str() == crate::division_one::RULESET;
    let (conference_formats, games) = if real {
        division_one::schedule(world)?
    } else {
        generated_schedule(world)?
    };
    let standings = StandingsSnapshot {
        schema_version: STANDINGS_SCHEMA_VERSION,
        entries: universe
            .programs
            .iter()
            .map(|program| StandingEntry::empty(program.id.clone()))
            .collect(),
    };
    let mut rankings = initial_rankings(universe, 0);
    if real {
        division_one::opening_polls(&mut rankings, world.calendar.season_year)?;
    }
    let conference_brackets = conference_formats
        .iter()
        .enumerate()
        .map(|(index, format)| {
            Ok(TournamentBracket {
                schema_version: BRACKET_SCHEMA_VERSION,
                id: BracketId::new(format!("brk_{:08}", index + 1))?,
                kind: BracketKind::Conference {
                    conference_id: format.conference_id.clone(),
                },
                field_size: format.tournament.field_size,
                status: BracketStatus::Pending,
                neutral_site: format.tournament.neutral_site,
                entrants: Vec::new(),
                games: Vec::new(),
            })
        })
        .collect::<Result<Vec<_>, sim_models::StableIdError>>()?;
    let national_bracket = TournamentBracket {
        schema_version: BRACKET_SCHEMA_VERSION,
        id: BracketId::new(format!("brk_{:08}", conference_formats.len() + 1))?,
        kind: BracketKind::National,
        field_size: if real { 76 } else { NATIONAL_FIELD_SIZE },
        status: BracketStatus::Pending,
        neutral_site: true,
        entrants: Vec::new(),
        games: Vec::new(),
    };
    let snapshot = SeasonSnapshot {
        schema_version: SEASON_SCHEMA_VERSION,
        generator_version: SEASON_GENERATOR_VERSION.to_owned(),
        rng_version: RNG_VERSION.to_owned(),
        generator_seed: world.save_seed.clone(),
        revision: 0,
        season_id: world.calendar.season_id.clone(),
        season_year: world.calendar.season_year,
        current_day: world.calendar.day_of_season,
        conference_formats,
        schedule: ScheduleSnapshot {
            schema_version: SCHEDULE_SCHEMA_VERSION,
            season_id: world.calendar.season_id.clone(),
            games,
        },
        standings,
        rankings,
        conference_brackets,
        national_bracket,
    }
    .canonicalize();
    snapshot.validate(universe, ruleset)?;
    Ok(snapshot)
}

fn generated_schedule(
    world: &WorldSnapshot,
) -> Result<(Vec<ConferenceFormat>, Vec<ScheduledGame>), SeasonGenerationError> {
    let universe = &world.universe;
    let ruleset = &world.ruleset;
    let members_by_conference = conference_members(universe);
    let protected_by_conference = protected_rivalries(universe);
    let mut conference_formats = Vec::with_capacity(universe.conferences.len());
    let mut matchups = generate_nonconference_matchups(universe)?;

    for conference in &universe.conferences {
        let members = members_by_conference
            .get(&conference.id)
            .expect("validated universe conference membership");
        let protected = protected_by_conference
            .get(&conference.id)
            .cloned()
            .unwrap_or_default();
        let (home_and_home_opponents, conference_matchups) = generate_conference_matchups(
            &conference.id,
            members,
            ruleset.scheduling.conference_games,
        )?;
        let field_size = members.len() as u16;
        let bracket_size = field_size.next_power_of_two();
        conference_formats.push(ConferenceFormat {
            schema_version: CONFERENCE_FORMAT_SCHEMA_VERSION,
            conference_id: conference.id.clone(),
            member_ids: members.clone(),
            division_names: Vec::new(),
            conference_games_per_team: ruleset.scheduling.conference_games,
            home_and_home_opponents,
            protected_rivalries: protected,
            tournament: ConferenceTournamentFormat {
                field_size,
                single_elimination: true,
                bye_count: bracket_size - field_size,
                double_bye_count: 0,
                neutral_site: true,
                automatic_bid: true,
            },
        });
        matchups.extend(conference_matchups);
    }

    matchups.sort_by(|left, right| {
        (left.day, &left.home, &left.away).cmp(&(right.day, &right.home, &right.away))
    });
    let games = matchups
        .into_iter()
        .enumerate()
        .map(|(index, matchup)| {
            let home = universe
                .programs
                .iter()
                .find(|program| program.id == matchup.home)
                .expect("generated program exists");
            Ok(ScheduledGame {
                id: GameId::new(format!("gam_{:08}", index + 1))?,
                season_id: world.calendar.season_id.clone(),
                day: matchup.day,
                home_program_id: matchup.home,
                away_program_id: matchup.away,
                arena_id: home.arena_id.clone(),
                venue_type: VenueType::Home,
                conference_id: matchup.conference_id,
                status: GameStatus::Scheduled,
                result: None,
            })
        })
        .collect::<Result<Vec<_>, sim_models::StableIdError>>()?;
    Ok((conference_formats, games))
}

fn conference_members(universe: &UniverseSnapshot) -> BTreeMap<ConferenceId, Vec<ProgramId>> {
    let mut members = BTreeMap::<ConferenceId, Vec<ProgramId>>::new();
    for program in &universe.programs {
        members
            .entry(program.conference_id.clone())
            .or_default()
            .push(program.id.clone());
    }
    for conference_members in members.values_mut() {
        conference_members.sort();
    }
    members
}

fn protected_rivalries(universe: &UniverseSnapshot) -> BTreeMap<ConferenceId, Vec<[ProgramId; 2]>> {
    let program_conferences = universe
        .programs
        .iter()
        .map(|program| (program.id.clone(), program.conference_id.clone()))
        .collect::<BTreeMap<_, _>>();
    let mut rivalries = BTreeMap::<ConferenceId, Vec<[ProgramId; 2]>>::new();
    for rivalry in &universe.rivalries {
        let left_conference = program_conferences
            .get(&rivalry.program_ids[0])
            .expect("validated rivalry program");
        let right_conference = program_conferences
            .get(&rivalry.program_ids[1])
            .expect("validated rivalry program");
        if left_conference == right_conference {
            rivalries
                .entry(left_conference.clone())
                .or_default()
                .push(rivalry.program_ids.clone());
        }
    }
    for pairs in rivalries.values_mut() {
        pairs.sort();
    }
    rivalries
}

fn generate_nonconference_matchups(
    universe: &UniverseSnapshot,
) -> Result<Vec<Matchup>, SeasonGenerationError> {
    let members = conference_members(universe);
    let conference_ids = universe
        .conferences
        .iter()
        .map(|conference| conference.id.clone())
        .collect::<Vec<_>>();
    let rounds = round_robin_rounds(&conference_ids);
    let mut matchups = Vec::new();
    for (round_index, conference_pairs) in rounds.into_iter().take(11).enumerate() {
        let day = NONCONFERENCE_START_DAY + round_index as u16 * 5;
        for (left_conference, right_conference) in conference_pairs {
            let left = members.get(&left_conference).expect("conference members");
            let right = members.get(&right_conference).expect("conference members");
            if left.len() != right.len() {
                return Err(SeasonGenerationError::UnsupportedConferenceFormat(
                    left_conference,
                ));
            }
            let shift = round_index % left.len();
            for member_index in 0..left.len() {
                let left_program = left[member_index].clone();
                let right_program = right[(member_index + shift) % right.len()].clone();
                matchups.push(UndirectedMatchup {
                    left: left_program,
                    right: right_program,
                    day,
                });
            }
        }
    }
    Ok(orient_balanced_matchups(
        &universe
            .programs
            .iter()
            .map(|program| program.id.clone())
            .collect::<Vec<_>>(),
        matchups,
    ))
}

fn orient_balanced_matchups(
    program_ids: &[ProgramId],
    matchups: Vec<UndirectedMatchup>,
) -> Vec<Matchup> {
    let indices = program_ids
        .iter()
        .enumerate()
        .map(|(index, program_id)| (program_id.clone(), index))
        .collect::<BTreeMap<_, _>>();
    let real_edge_count = matchups.len();
    let mut edges = matchups
        .iter()
        .map(|matchup| {
            (
                *indices.get(&matchup.left).expect("program index"),
                *indices.get(&matchup.right).expect("program index"),
            )
        })
        .collect::<Vec<_>>();
    for pair in (0..program_ids.len()).step_by(2) {
        edges.push((pair, pair + 1));
    }
    let mut adjacency = vec![Vec::new(); program_ids.len()];
    for (edge_index, (left, right)) in edges.iter().copied().enumerate() {
        adjacency[left].push(edge_index);
        adjacency[right].push(edge_index);
    }
    for incident_edges in &mut adjacency {
        incident_edges.reverse();
    }
    let mut used = vec![false; edges.len()];
    let mut orientations = vec![(0_usize, 0_usize); edges.len()];

    fn traverse(
        vertex: usize,
        adjacency: &mut [Vec<usize>],
        edges: &[(usize, usize)],
        used: &mut [bool],
        orientations: &mut [(usize, usize)],
    ) {
        while let Some(edge_index) = adjacency[vertex].pop() {
            if used[edge_index] {
                continue;
            }
            used[edge_index] = true;
            let (left, right) = edges[edge_index];
            let other = if left == vertex { right } else { left };
            orientations[edge_index] = (vertex, other);
            traverse(other, adjacency, edges, used, orientations);
        }
    }

    for vertex in 0..program_ids.len() {
        traverse(vertex, &mut adjacency, &edges, &mut used, &mut orientations);
    }
    matchups
        .into_iter()
        .zip(orientations.into_iter().take(real_edge_count))
        .map(|(matchup, (home, away))| Matchup {
            home: program_ids[home].clone(),
            away: program_ids[away].clone(),
            conference_id: None,
            day: matchup.day,
        })
        .collect()
}

fn generate_conference_matchups(
    conference_id: &ConferenceId,
    members: &[ProgramId],
    conference_games: u8,
) -> Result<(Vec<[ProgramId; 2]>, Vec<Matchup>), SeasonGenerationError> {
    if members.len() != 13 || conference_games != 20 {
        return Err(SeasonGenerationError::UnsupportedConferenceFormat(
            conference_id.clone(),
        ));
    }
    let round_items = (0..members.len())
        .map(Some)
        .chain(std::iter::once(None))
        .collect::<Vec<_>>();
    let base_rounds = round_robin_rounds(&round_items);
    let base_slots = base_rounds
        .iter()
        .enumerate()
        .flat_map(|(round, pairs)| {
            pairs.iter().filter_map(move |(left, right)| {
                left.zip(*right)
                    .map(|(left, right)| ((left.min(right), left.max(right)), round))
            })
        })
        .collect::<BTreeMap<_, _>>();
    let mut home_and_home = Vec::new();
    let mut repeat_games = Vec::new();
    let mut scheduled = Vec::with_capacity(130);
    for left in 0..members.len() {
        for right in left + 1..members.len() {
            let forward = right - left;
            let distance = forward.min(members.len() - forward);
            let repeats = distance <= 4;
            if repeats {
                home_and_home.push([members[left].clone(), members[right].clone()]);
                scheduled.push((
                    *base_slots
                        .get(&(left, right))
                        .expect("complete round robin contains pair"),
                    left,
                    right,
                ));
                repeat_games.push((right, left));
            } else {
                let left_is_home = matches!(forward, 5 | 6);
                let (home, away) = if left_is_home {
                    (left, right)
                } else {
                    (right, left)
                };
                scheduled.push((
                    *base_slots
                        .get(&(left, right))
                        .expect("complete round robin contains pair"),
                    home,
                    away,
                ));
            }
        }
    }
    home_and_home.sort();

    let mut repeat_used_by_slot = Vec::<BTreeSet<usize>>::new();
    for (home, away) in repeat_games {
        let slot = (0..)
            .find(|slot| {
                repeat_used_by_slot
                    .get(*slot)
                    .is_none_or(|used| !used.contains(&home) && !used.contains(&away))
            })
            .expect("unbounded slot search");
        if slot >= repeat_used_by_slot.len() {
            repeat_used_by_slot.push(BTreeSet::new());
        }
        repeat_used_by_slot[slot].insert(home);
        repeat_used_by_slot[slot].insert(away);
        scheduled.push((base_rounds.len() + slot, home, away));
    }

    let mut matchups = Vec::with_capacity(scheduled.len());
    for (slot, home, away) in scheduled {
        let day = CONFERENCE_START_DAY + slot as u16 * 3;
        if day >= 300 {
            return Err(SeasonGenerationError::ConferenceDateOverflow);
        }
        matchups.push(Matchup {
            home: members[home].clone(),
            away: members[away].clone(),
            conference_id: Some(conference_id.clone()),
            day,
        });
    }
    Ok((home_and_home, matchups))
}

fn round_robin_rounds<T: Clone>(items: &[T]) -> Vec<Vec<(T, T)>> {
    assert!(items.len().is_multiple_of(2));
    let mut rotation = items.to_vec();
    let mut rounds = Vec::with_capacity(items.len() - 1);
    for _ in 0..items.len() - 1 {
        rounds.push(
            (0..items.len() / 2)
                .map(|index| {
                    (
                        rotation[index].clone(),
                        rotation[items.len() - 1 - index].clone(),
                    )
                })
                .collect(),
        );
        let last = rotation.pop().expect("even non-empty round robin");
        rotation.insert(1, last);
    }
    rounds
}

fn initial_rankings(universe: &UniverseSnapshot, as_of_day: u16) -> RankingsSnapshot {
    let polls = PollKind::ALL
        .into_iter()
        .map(|kind| {
            let mut scored = universe
                .programs
                .iter()
                .map(|program| {
                    let digest = blake3::hash(
                        format!(
                            "season-ranking-v1|{}|{kind:?}|{}",
                            universe.generator_seed, program.id
                        )
                        .as_bytes(),
                    );
                    let mut bytes = [0_u8; 4];
                    bytes.copy_from_slice(&digest.as_bytes()[..4]);
                    (i32::from_le_bytes(bytes).unsigned_abs(), program.id.clone())
                })
                .collect::<Vec<_>>();
            scored.sort_by(|left, right| right.0.cmp(&left.0).then_with(|| left.1.cmp(&right.1)));
            let entries = scored
                .into_iter()
                .take(25)
                .enumerate()
                .map(|(index, (score, program_id))| RankingEntry {
                    rank: index as u16 + 1,
                    program_id,
                    score_basis_points: (score % i32::MAX as u32) as i32,
                })
                .collect();
            (kind, entries)
        })
        .collect();
    RankingsSnapshot {
        schema_version: RANKINGS_SCHEMA_VERSION,
        as_of_day,
        polls,
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use crate::{create_generated_world, season_snapshot_digest};

    use super::generate_season_snapshot;

    #[test]
    fn full_schedule_has_exact_counts_balance_and_no_conflicts() {
        let world = create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let mut counts = BTreeMap::new();
        let mut home_counts = BTreeMap::new();
        let mut day_programs = BTreeSet::new();
        let mut day_arenas = BTreeSet::new();

        assert_eq!(season.schedule.games.len(), 5_642);
        for game in &season.schedule.games {
            let program_counts = counts.entry(game.home_program_id.clone()).or_insert((0, 0));
            program_counts.0 += 1;
            program_counts.1 += usize::from(game.is_conference_game());
            let away_counts = counts.entry(game.away_program_id.clone()).or_insert((0, 0));
            away_counts.0 += 1;
            away_counts.1 += usize::from(game.is_conference_game());
            let home = home_counts
                .entry(game.home_program_id.clone())
                .or_insert((0, 0));
            if game.is_conference_game() {
                home.0 += 1;
            } else {
                home.1 += 1;
            }
            assert!(day_programs.insert((game.day, game.home_program_id.clone())));
            assert!(day_programs.insert((game.day, game.away_program_id.clone())));
            assert!(day_arenas.insert((game.day, game.arena_id.clone())));
        }
        assert!(
            counts
                .values()
                .all(|counts| *counts == (31_usize, 20_usize))
        );
        assert!(
            home_counts
                .values()
                .all(|home| home.0 == 10 && matches!(home.1, 5 | 6))
        );
        for format in &season.conference_formats {
            for protected in &format.protected_rivalries {
                let games = season
                    .schedule
                    .games
                    .iter()
                    .filter(|game| {
                        let mut programs =
                            [game.home_program_id.clone(), game.away_program_id.clone()];
                        programs.sort();
                        programs == *protected
                    })
                    .collect::<Vec<_>>();
                assert_eq!(games.len(), 2);
                assert_ne!(games[0].home_program_id, games[1].home_program_id);
            }
        }
        season
            .validate(&world.universe, &world.ruleset)
            .expect("season validates");
    }

    #[test]
    fn same_seed_is_byte_exact() {
        let world = create_generated_world(42, 2026).expect("world");
        let first = generate_season_snapshot(&world).expect("first");
        let second = generate_season_snapshot(&world).expect("second");

        assert_eq!(first, second);
        assert_eq!(
            serde_json::to_vec(&first).expect("first JSON"),
            serde_json::to_vec(&second).expect("second JSON")
        );
        assert_eq!(
            season_snapshot_digest(&first, &world).expect("first digest"),
            season_snapshot_digest(&second, &world).expect("second digest")
        );
    }

    #[test]
    fn representative_seed_schedules_preserve_every_invariant() {
        for seed in [0, 1, 2, 42, u32::MAX as u64, u64::MAX] {
            let world = create_generated_world(seed, 2026).expect("world");
            let season = generate_season_snapshot(&world).expect("season");

            assert_eq!(season.schedule.games.len(), 5_642);
            season
                .validate(&world.universe, &world.ruleset)
                .expect("valid schedule");
        }
    }
}
