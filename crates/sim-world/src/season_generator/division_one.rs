//! D-I schedule snapshot. See data/schedule-2026.md for sources and corrections.
//! Future rounds are absent until both entrants qualify. The two teams in a
//! simulated final need not be the two who played in the historical final.
use std::{collections::BTreeMap, sync::LazyLock};

use sim_models::{
    CONFERENCE_FORMAT_SCHEMA_VERSION, ConferenceFormat, GameId, GameStatus, ProgramId,
    ScheduledGame, SeasonModelError, SeasonSnapshot, VenueType, WorldSnapshot,
    division_one_tournament,
};

use super::{SeasonGenerationError, conference_members, protected_rivalries};

struct Fixture {
    id: GameId,
    day: u16,
    conference: bool,
    venue: VenueType,
    campus: Option<ProgramId>,
    entrants: Entrants,
}

enum Entrants {
    Teams(ProgramId, ProgramId),
    Round {
        games: [GameId; 2],
        winners: bool,
    },
    Pods {
        games: [[GameId; 3]; 2],
        place: usize,
    },
}

#[derive(Default)]
struct Slate {
    fixed: Vec<Fixture>,
    rounds: Vec<Fixture>,
    labels: BTreeMap<GameId, &'static str>,
}

// Parse the checked-in, offline table once. Its rows are chronological, so
// every winner/loser reference must identify an already declared event.
static SLATE: LazyLock<Slate> = LazyLock::new(|| {
    let mut slate = Slate::default();
    let mut ids = BTreeMap::<&str, GameId>::new();
    for line in include_str!("../../data/schedule-2026.tsv").lines() {
        let mut fields = line.split('\t');
        let day = fields.next().unwrap().parse::<u16>().unwrap();
        let event = fields.next().unwrap();
        let home = fields.next().unwrap();
        let away = fields.next().unwrap();
        let kind = fields.next().unwrap();
        let id = GameId::new(format!("gam_{day:03}e{event}")).unwrap();
        let entrants = if home.starts_with('P') {
            let (rank, left) = home.split_once(':').unwrap();
            let (other_rank, right) = away.split_once(':').unwrap();
            assert_eq!(rank, other_rank);
            Entrants::Pods {
                games: [left, right].map(|events| {
                    events
                        .split('/')
                        .map(|event| ids[event].clone())
                        .collect::<Vec<_>>()
                        .try_into()
                        .unwrap()
                }),
                place: rank[1..].parse().unwrap(),
            }
        } else if home.starts_with(['W', 'L']) {
            assert_eq!(&home[..1], &away[..1]);
            Entrants::Round {
                games: [home, away].map(|slot| GameId::clone(&ids[&slot[1..]])),
                winners: home.starts_with('W'),
            }
        } else {
            let program = |value: &str| ProgramId::new(format!("prg_{value:0>8}")).unwrap();
            Entrants::Teams(program(home), program(away))
        };
        assert!(ids.insert(event, id.clone()).is_none());
        if let Some(label) = fields.next() {
            slate.labels.insert(id.clone(), label);
        }
        let group = match entrants {
            Entrants::Teams(..) => &mut slate.fixed,
            Entrants::Round { .. } | Entrants::Pods { .. } => &mut slate.rounds,
        };
        group.push(Fixture {
            id,
            day,
            entrants,
            conference: kind.starts_with('C'),
            campus: kind
                .strip_prefix('N')
                .filter(|id| !id.is_empty())
                .map(|id| ProgramId::new(format!("prg_{id:0>8}")).unwrap()),
            venue: if kind.contains('N') {
                VenueType::Neutral
            } else {
                VenueType::Home
            },
        });
    }
    slate
});

#[must_use]
pub fn invitational_label(game_id: &GameId) -> Option<&'static str> {
    SLATE.labels.get(game_id).copied()
}

fn pod_finisher<'a>(
    games: &'a [ScheduledGame],
    pod: &[GameId; 3],
    place: usize,
) -> Option<&'a ProgramId> {
    let mut standings = BTreeMap::new();
    for feed in pod {
        let game = &games[games.binary_search_by(|g| g.id.cmp(feed)).ok()?];
        let score = game.result.as_ref()?;
        let margin = i32::from(score.home_score) - i32::from(score.away_score);
        for (team, difference) in [
            (&game.home_program_id, margin),
            (&game.away_program_id, -margin),
        ] {
            let row = standings.entry(team).or_insert((0, 0));
            row.0 += i32::from(difference > 0);
            row.1 += difference;
        }
    }
    // Three-way ties use point differential. Exact ties retain canonical ID order.
    let mut ranked = standings.into_iter().collect::<Vec<_>>();
    ranked.sort_by_key(|(_, record)| std::cmp::Reverse(*record));
    ranked.get(place - 1).map(|(team, _)| *team)
}

impl Fixture {
    fn pair<'a>(&'a self, games: &'a [ScheduledGame]) -> [Option<&'a ProgramId>; 2] {
        match &self.entrants {
            Entrants::Teams(home, away) => [Some(home), Some(away)],
            Entrants::Pods { games: pods, place } => {
                pods.each_ref().map(|pod| pod_finisher(games, pod, *place))
            }
            Entrants::Round {
                games: feeds,
                winners,
            } => feeds.each_ref().map(|feed| {
                let game = &games[games.binary_search_by(|g| g.id.cmp(feed)).ok()?];
                let score = game.result.as_ref()?;
                Some(if (score.home_score > score.away_score) == *winners {
                    &game.home_program_id
                } else {
                    &game.away_program_id
                })
            }),
        }
    }

    fn possible_entrant(&self, games: &[ScheduledGame], team: &ProgramId) -> bool {
        // A team can complete both campus games before the third pod game.
        // Preserve the placement date even when its final rank is still open.
        if let Entrants::Pods { games: pods, .. } = &self.entrants {
            return pods.iter().flatten().any(|id| {
                games.binary_search_by(|g| g.id.cmp(id)).is_ok_and(|index| {
                    games[index].home_program_id == *team || games[index].away_program_id == *team
                })
            });
        }
        self.pair(games).contains(&Some(team))
    }

    fn game(
        &self,
        world: &WorldSnapshot,
        home: &ProgramId,
        away: &ProgramId,
    ) -> Result<ScheduledGame, SeasonModelError> {
        // Future conference matrices are unpublished. Reuse the date slots
        // and alternate host duties on return trips, preserving neutral sites.
        let (home, away) = if self.conference
            && self.venue == VenueType::Home
            && world.calendar.season_year % 2 == 1
        {
            (away, home)
        } else {
            (home, away)
        };
        let teams = &world.universe.programs;
        let host = teams
            .iter()
            .find(|team| team.id == *home)
            .ok_or_else(|| SeasonModelError::InvalidGame(self.id.clone()))?;
        Ok(ScheduledGame {
            id: self.id.clone(),
            season_id: world.calendar.season_id.clone(),
            day: self.day,
            home_program_id: home.clone(),
            away_program_id: away.clone(),
            arena_id: host.arena_id.clone(),
            venue_type: if self.campus.as_ref() == Some(home) {
                VenueType::Home
            } else {
                self.venue
            },
            conference_id: self.conference.then(|| host.conference_id.clone()),
            status: GameStatus::Scheduled,
            result: None,
        })
    }
}

pub(super) fn schedule(
    world: &WorldSnapshot,
) -> Result<(Vec<ConferenceFormat>, Vec<ScheduledGame>), SeasonGenerationError> {
    let games = SLATE
        .fixed
        .iter()
        .map(|fixture| {
            let Entrants::Teams(home, away) = &fixture.entrants else {
                unreachable!()
            };
            fixture.game(world, home, away)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mut protected = protected_rivalries(&world.universe);
    let mut formats = Vec::new();
    for (conference_id, members) in conference_members(&world.universe) {
        let mut meetings = BTreeMap::new();
        let mut count = 0;
        for game in games
            .iter()
            .filter(|game| game.conference_id.as_ref() == Some(&conference_id))
        {
            let mut pair = [game.home_program_id.clone(), game.away_program_id.clone()];
            pair.sort();
            *meetings.entry(pair).or_insert(0) += 1;
            count += 2;
        }
        let home_and_home_opponents = meetings
            .into_iter()
            .filter_map(|(pair, times)| (times == 2).then_some(pair))
            .collect::<Vec<_>>();
        let mut protected_rivalries = protected.remove(&conference_id).unwrap_or_default();
        protected_rivalries.retain(|pair| home_and_home_opponents.binary_search(pair).is_ok());
        formats.push(ConferenceFormat {
            schema_version: CONFERENCE_FORMAT_SCHEMA_VERSION,
            tournament: division_one_tournament(&conference_id, members.len() as u16),
            conference_games_per_team: (count / members.len()) as u8,
            conference_id,
            member_ids: members,
            division_names: Vec::new(),
            home_and_home_opponents,
            protected_rivalries,
        });
    }
    Ok((formats, games))
}

fn pending_rounds(season: &SeasonSnapshot) -> impl Iterator<Item = &Fixture> {
    SLATE.rounds.iter().filter(|fixture| {
        season
            .schedule
            .games
            .binary_search_by(|game| game.id.cmp(&fixture.id))
            .is_err()
    })
}

/// Stop a multiday advance if the controlled team has qualified but its
/// opponent is still playing. Once paired, the usual due-game check applies.
#[must_use]
pub fn next_invitational_checkpoint(
    season: &SeasonSnapshot,
    program_id: &ProgramId,
) -> Option<u16> {
    if season.current_day >= SLATE.rounds.last()?.day {
        return None;
    }
    pending_rounds(season)
        .find(|game| {
            game.day > season.current_day
                && game.possible_entrant(&season.schedule.games, program_id)
        })
        .map(|fixture| fixture.day)
}

pub(crate) fn advance_invitational_rounds(
    season: &mut SeasonSnapshot,
    world: &WorldSnapshot,
) -> Result<(), SeasonModelError> {
    if world.ruleset.id.as_str() != crate::division_one::RULESET {
        return Ok(());
    }
    let mut additions = Vec::new();
    for fixture in pending_rounds(season) {
        if let [Some(home), Some(away)] = fixture.pair(&season.schedule.games) {
            additions.push(fixture.game(world, home, away)?);
        }
    }
    if !additions.is_empty() {
        season.schedule.games.extend(additions);
        season
            .schedule
            .games
            .sort_by(|left, right| left.id.cmp(&right.id));
    }
    Ok(())
}

// ESPN's week-one 2026–27 AP and coaches' votes, in published order.
// Keep tied vote totals in the order the poll published.
const AP: [(u32, i32); 25] = [
    (57, 1461),
    (150, 1411),
    (356, 1342),
    (41, 1241),
    (12, 1214),
    (127, 1203),
    (251, 1040),
    (2633, 932),
    (258, 874),
    (248, 829),
    (97, 822),
    (8, 760),
    (2599, 669),
    (2390, 650),
    (2250, 637),
    (130, 605),
    (2305, 504),
    (66, 475),
    (2641, 466),
    (333, 374),
    (30, 306),
    (26, 250),
    (96, 243),
    (238, 241),
    (252, 179),
];
const COACHES: [(u32, i32); 25] = [
    (57, 732),
    (150, 725),
    (356, 683),
    (12, 634),
    (41, 612),
    (127, 570),
    (251, 527),
    (248, 486),
    (2633, 436),
    (258, 409),
    (97, 369),
    (2250, 361),
    (8, 345),
    (2599, 316),
    (66, 316),
    (2641, 314),
    (2390, 292),
    (2305, 286),
    (333, 286),
    (130, 219),
    (238, 164),
    (30, 103),
    (96, 100),
    (2509, 83),
    (252, 76),
];

pub(crate) fn opening_polls(
    rankings: &mut sim_models::RankingsSnapshot,
    year: u16,
) -> Result<(), super::SeasonGenerationError> {
    use sim_models::{PollKind, ProgramId, RankingEntry};
    for (kind, entries) in &mut rankings.polls {
        // No real in-season data in preseason slots. Model slots are hidden
        // by the renderer until the first results publication.
        let poll = match kind {
            PollKind::Coaches => COACHES,
            _ => AP,
        };
        entries.clear();
        for (i, (id, score_basis_points)) in poll.into_iter().enumerate() {
            entries.push(RankingEntry {
                rank: i as u16 + 1,
                program_id: ProgramId::new(format!("prg_{id:08}"))?,
                score_basis_points: if year == 2026 {
                    score_basis_points
                } else {
                    25 - i as i32
                },
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        ScheduledGameResult, create_division_one_world, generate_season_snapshot,
        record_game_result, record_game_results, rollover_world_to_next_season,
    };

    #[test]
    fn actual_dates_venues_and_conference_memberships_survive_rollover() {
        let world = create_division_one_world(42).unwrap();
        let season = generate_season_snapshot(&world).unwrap();
        assert_eq!(season.schedule.games.len(), 5409);
        assert_eq!(season.national_bracket.field_size, 76);
        let auburn = ProgramId::new("prg_00000002").unwrap();
        let alabama = ProgramId::new("prg_00000333").unwrap();
        let sec = season
            .conference_formats
            .iter()
            .find(|f| f.member_ids.contains(&auburn))
            .unwrap();
        assert_eq!(sec.member_ids.len(), 16);
        assert_eq!(sec.conference_games_per_team, 18);
        assert!(
            sec.home_and_home_opponents
                .contains(&[auburn.clone(), alabama.clone()])
        );
        for (season, reverse) in [
            (&season, false),
            (
                &generate_season_snapshot(&rollover_world_to_next_season(&world).unwrap()).unwrap(),
                true,
            ),
        ] {
            let meetings = season
                .schedule
                .games
                .iter()
                .filter(|game| {
                    (game.home_program_id == auburn && game.away_program_id == alabama)
                        || (game.home_program_id == alabama && game.away_program_id == auburn)
                })
                .collect::<Vec<_>>();
            assert_eq!(meetings.len(), 2);
            assert_eq!((meetings[0].day, meetings[1].day), (250, 285));
            assert_eq!(meetings[0].home_program_id == auburn, reverse);
            assert_eq!(meetings[1].home_program_id == alabama, reverse);
            assert!(
                meetings
                    .iter()
                    .all(|m| m.conference_id.as_ref() == Some(&sec.conference_id))
            );
            let tobacco_road = season
                .schedule
                .games
                .iter()
                .find(|game| game.id.as_str().ends_with("e401912713"))
                .unwrap();
            assert!(!tobacco_road.is_conference_game());
            assert_eq!(tobacco_road.venue_type, VenueType::Neutral);
        }
        let mut tampered = season.clone();
        tampered
            .schedule
            .games
            .retain(|game| game.id.as_str() != "gam_250e401902364");
        assert!(tampered.validate(&world.universe, &world.ruleset).is_err());
    }

    #[test]
    fn players_era_qualifiers_follow_dynasty_scores_and_reopen() {
        let mut world = create_division_one_world(43).unwrap();
        let mut season = generate_season_snapshot(&world).unwrap();
        world.calendar.advance_days(176, &world.ruleset).unwrap();
        season.current_day = 176;
        season.rankings.as_of_day = 176;
        let auburn = ProgramId::new("prg_00000002").unwrap();
        let opener = GameId::new("gam_176e401920512").unwrap();
        let other = GameId::new("gam_176e401909787").unwrap();
        let semifinal = GameId::new("gam_177e401920515").unwrap();
        assert_eq!(invitational_label(&opener), Some("Players Era 8"));
        for (score, won) in [(84, true), (74, false)] {
            let partial = record_game_result(&season, &world, &opener, score, 79).unwrap();
            assert!(!partial.schedule.games.iter().any(|g| g.id == semifinal));
            assert_eq!(next_invitational_checkpoint(&partial, &auburn), Some(177));
            let resumed = serde_json::from_slice(&serde_json::to_vec(&partial).unwrap()).unwrap();
            let updated = record_game_result(&resumed, &world, &other, 75, 62).unwrap();
            let semi = updated
                .schedule
                .games
                .iter()
                .find(|g| g.id == semifinal)
                .unwrap();
            assert_eq!(semi.home_program_id == auburn, won);
            assert_eq!(semi.venue_type, VenueType::Neutral);
            assert_eq!(
                invitational_label(&semi.id),
                Some("Players Era 8 - Semifinal")
            );
            assert_eq!(next_invitational_checkpoint(&updated, &auburn), None);
            assert_eq!(
                updated.schedule.games.len(),
                season.schedule.games.len() + 2
            );
        }
    }

    #[test]
    fn every_conditional_game_materializes_once_without_date_conflicts() {
        let mut world = create_division_one_world(44).unwrap();
        let mut season = generate_season_snapshot(&world).unwrap();
        world.calendar.advance_days(210, &world.ruleset).unwrap();
        season.current_day = 210;
        season.rankings.as_of_day = 210;
        for _ in 0..4 {
            let due = season
                .schedule
                .games
                .iter()
                .filter(|game| game.day <= 210 && game.status == GameStatus::Scheduled)
                .map(|game| ScheduledGameResult {
                    game_id: game.id.clone(),
                    home_score: 80,
                    away_score: 70,
                })
                .collect::<Vec<_>>();
            season = record_game_results(&season, &world, &due).unwrap();
        }
        assert_eq!(season.schedule.games.len(), 5471);
        assert!(
            season
                .schedule
                .games
                .iter()
                .filter(|game| game.day <= 210)
                .all(|game| game.status == GameStatus::Final)
        );
        assert_eq!(pending_rounds(&season).count(), 0);
        let sun_bowl = season
            .schedule
            .games
            .iter()
            .find(|g| g.id.as_str() == "gam_210esunbowl02")
            .unwrap();
        assert_eq!(sun_bowl.home_program_id.as_str(), "prg_00002638");
        assert_eq!(sun_bowl.venue_type, VenueType::Home);
        let title = season
            .schedule
            .games
            .iter()
            .find(|g| g.id.as_str() == "gam_194e401929280")
            .unwrap();
        // Every campus host won with an equal margin, so each pod is
        // 1–1 throughout and the deterministic final tiebreak decides.
        assert_eq!(title.home_program_id.as_str(), "prg_00000219");
        assert_eq!(title.away_program_id.as_str(), "prg_00000218");
    }
}
