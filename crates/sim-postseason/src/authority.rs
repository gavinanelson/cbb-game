use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use sim_models::{ConferenceId, ProgramId, SeasonId};

use crate::{
    BracketGame, ConferenceAutoBid, ExplanationFactor, PostseasonError, Score, SlotSource,
    TournamentGameResult, TournamentRound, TournamentStatus, digest, validate_explanations,
    validate_schema, validate_text,
};

const RANKING_DIGEST_DOMAIN: &str = "cbb-dynasty/team-ranking/v1";
const CONFERENCE_BRACKET_DIGEST_DOMAIN: &str = "cbb-dynasty/conference-tournament-bracket/v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RankingKind {
    MediaPoll,
    CoachesPoll,
    Analytics,
    TournamentResume,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RankingTeamProfile {
    pub program_id: ProgramId,
    pub results: Score,
    pub reputation: Score,
    pub analytics: Score,
    pub tournament_resume: Score,
    pub previous_rank: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RankingInput {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub kind: RankingKind,
    pub published_limit: u16,
    pub teams: Vec<RankingTeamProfile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RankingEntry {
    pub program_id: ProgramId,
    pub rank: u16,
    pub score: Score,
    pub previous_rank: Option<u16>,
    pub movement: Option<i16>,
    pub explanations: Vec<ExplanationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RankingSnapshot {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub kind: RankingKind,
    pub published_limit: u16,
    pub source_profiles: Vec<RankingTeamProfile>,
    pub entries: Vec<RankingEntry>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceTournamentFormat {
    pub participant_limit: u8,
    pub neutral_site: bool,
    pub automatic_bid: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceTournamentSeed {
    pub program_id: ProgramId,
    pub regular_season_rank: u8,
    pub conference_wins: u16,
    pub conference_losses: u16,
    pub tiebreak_score: Score,
    pub tiebreak_explanations: Vec<ExplanationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceTournamentInput {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub conference_id: ConferenceId,
    pub format: ConferenceTournamentFormat,
    pub seeds: Vec<ConferenceTournamentSeed>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceTournamentBracket {
    pub schema_version: u16,
    pub bracket_id: String,
    pub season_id: SeasonId,
    pub conference_id: ConferenceId,
    pub format: ConferenceTournamentFormat,
    pub entrants: Vec<ConferenceTournamentSeed>,
    pub games: Vec<BracketGame>,
    pub status: TournamentStatus,
    pub champion_id: Option<ProgramId>,
    pub automatic_bid: Option<ConferenceAutoBid>,
    pub format_explanations: Vec<ExplanationFactor>,
    pub authoritative_digest: String,
}

pub fn publish_ranking(input: &RankingInput) -> Result<RankingSnapshot, PostseasonError> {
    validate_ranking_input(input)?;
    let mut source_profiles = input.teams.clone();
    source_profiles.sort_by(|left, right| left.program_id.cmp(&right.program_id));
    let entries = ranking_entries(&source_profiles, input.kind, input.published_limit);
    let mut snapshot = RankingSnapshot {
        schema_version: crate::POSTSEASON_SCHEMA_VERSION,
        season_id: input.season_id.clone(),
        kind: input.kind,
        published_limit: input.published_limit,
        source_profiles,
        entries,
        authoritative_digest: String::new(),
    };
    snapshot.authoritative_digest = ranking_digest(&snapshot)?;
    validate_ranking_snapshot(&snapshot)?;
    Ok(snapshot)
}

pub fn ranking_digest(snapshot: &RankingSnapshot) -> Result<String, PostseasonError> {
    digest(&(
        RANKING_DIGEST_DOMAIN,
        snapshot.schema_version,
        &snapshot.season_id,
        snapshot.kind,
        snapshot.published_limit,
        &snapshot.source_profiles,
        &snapshot.entries,
    ))
}

pub fn verify_ranking_digest(snapshot: &RankingSnapshot) -> bool {
    ranking_digest(snapshot).is_ok_and(|digest| digest == snapshot.authoritative_digest)
}

pub fn validate_ranking_snapshot(snapshot: &RankingSnapshot) -> Result<(), PostseasonError> {
    validate_schema(snapshot.schema_version)?;
    if snapshot.published_limit == 0
        || snapshot.published_limit > 100
        || snapshot.entries.len() != usize::from(snapshot.published_limit)
        || snapshot.source_profiles.len() < snapshot.entries.len()
        || snapshot.source_profiles.len() > 500
    {
        return Err(PostseasonError::InvalidInput(
            "ranking publication size is invalid".to_owned(),
        ));
    }
    let source_programs = snapshot
        .source_profiles
        .iter()
        .map(|profile| &profile.program_id)
        .collect::<BTreeSet<_>>();
    let source_is_canonical = snapshot
        .source_profiles
        .windows(2)
        .all(|window| window[0].program_id < window[1].program_id);
    let expected = ranking_entries(
        &snapshot.source_profiles,
        snapshot.kind,
        snapshot.published_limit,
    );
    if source_programs.len() != snapshot.source_profiles.len()
        || !source_is_canonical
        || snapshot.source_profiles.iter().any(|profile| {
            profile
                .previous_rank
                .is_some_and(|rank| rank == 0 || rank > 500)
        })
        || snapshot.entries != expected
        || (!snapshot.authoritative_digest.is_empty() && !verify_ranking_digest(snapshot))
    {
        return Err(PostseasonError::InvalidInput(
            "ranking entries, order, explanations, or digest are invalid".to_owned(),
        ));
    }
    Ok(())
}

fn ranking_entries(
    profiles: &[RankingTeamProfile],
    kind: RankingKind,
    published_limit: u16,
) -> Vec<RankingEntry> {
    let mut ranked = profiles
        .iter()
        .map(|team| (team, ranking_score(team, kind)))
        .collect::<Vec<_>>();
    ranked.sort_by(|(left, left_score), (right, right_score)| {
        right_score
            .cmp(left_score)
            .then_with(|| right.results.cmp(&left.results))
            .then_with(|| left.program_id.cmp(&right.program_id))
    });
    ranked
        .into_iter()
        .take(usize::from(published_limit))
        .enumerate()
        .map(|(index, (team, score))| {
            let rank = u16::try_from(index + 1).unwrap_or(u16::MAX);
            RankingEntry {
                program_id: team.program_id.clone(),
                rank,
                score,
                previous_rank: team.previous_rank,
                movement: team.previous_rank.map(|previous| {
                    i32::from(previous)
                        .saturating_sub(i32::from(rank))
                        .clamp(i32::from(i16::MIN), i32::from(i16::MAX)) as i16
                }),
                explanations: ranking_explanations(team, kind, score),
            }
        })
        .collect()
}

pub fn build_conference_tournament(
    input: &ConferenceTournamentInput,
) -> Result<ConferenceTournamentBracket, PostseasonError> {
    validate_conference_input(input)?;
    let mut entrants = input.seeds.clone();
    entrants.sort_by_key(|seed| (seed.regular_season_rank, seed.program_id.clone()));
    entrants.truncate(usize::from(input.format.participant_limit));
    let games = conference_games(&input.conference_id, &entrants)?;
    let bye_count = conference_byes(&input.conference_id, entrants.len());
    let format_explanations =
        conference_format_explanations(&input.format, entrants.len(), bye_count);
    let mut bracket = ConferenceTournamentBracket {
        schema_version: crate::POSTSEASON_SCHEMA_VERSION,
        bracket_id: format!(
            "conference-{}-{}",
            input.conference_id.as_str(),
            input.season_id.as_str()
        ),
        season_id: input.season_id.clone(),
        conference_id: input.conference_id.clone(),
        format: input.format.clone(),
        entrants,
        games,
        status: TournamentStatus::Seeded,
        champion_id: None,
        automatic_bid: None,
        format_explanations,
        authoritative_digest: String::new(),
    };
    bracket.authoritative_digest = conference_bracket_digest(&bracket)?;
    validate_conference_bracket(&bracket)?;
    Ok(bracket)
}

pub fn apply_conference_tournament_results(
    bracket: &ConferenceTournamentBracket,
    results: &[TournamentGameResult],
) -> Result<ConferenceTournamentBracket, PostseasonError> {
    validate_conference_bracket(bracket)?;
    if results.len() > bracket.games.len()
        || results
            .iter()
            .map(|result| result.game_id.as_str())
            .collect::<BTreeSet<_>>()
            .len()
            != results.len()
    {
        return Err(PostseasonError::ResultConflict(
            "conference result batch contains too many or duplicate games".to_owned(),
        ));
    }
    let mut updated = bracket.clone();
    let mut pending = results.iter().collect::<Vec<_>>();
    loop {
        let mut made_progress = false;
        let mut next_pending = Vec::new();
        for result in pending {
            let index = updated
                .games
                .iter()
                .position(|game| game.game_id == result.game_id)
                .ok_or_else(|| {
                    PostseasonError::ResultConflict(format!(
                        "unknown conference tournament game {}",
                        result.game_id
                    ))
                })?;
            if let Some(stored) = &updated.games[index].result {
                if stored != result {
                    return Err(PostseasonError::ResultConflict(format!(
                        "conference game {} already has another result",
                        result.game_id
                    )));
                }
                continue;
            }
            let Some(participants) = resolve_conference_sources(&updated, index) else {
                next_pending.push(result);
                continue;
            };
            validate_text(&result.fact_id, "conference result fact ID", 128)?;
            let actual = [&result.winner_id, &result.loser_id]
                .into_iter()
                .collect::<BTreeSet<_>>();
            let expected = [&participants[0], &participants[1]]
                .into_iter()
                .collect::<BTreeSet<_>>();
            if result.winner_id == result.loser_id
                || result.winner_score <= result.loser_score
                || result.winner_score > Score::MAX
                || result.loser_score > Score::MAX
                || actual != expected
            {
                return Err(PostseasonError::ResultConflict(format!(
                    "conference game {} does not match its participants",
                    result.game_id
                )));
            }
            updated.games[index].result = Some(result.clone());
            made_progress = true;
        }
        if next_pending.is_empty() {
            break;
        }
        if !made_progress {
            return Err(PostseasonError::ResultConflict(
                "conference result batch has unresolved predecessors".to_owned(),
            ));
        }
        pending = next_pending;
    }
    let completed = updated
        .games
        .iter()
        .filter(|game| game.result.is_some())
        .count();
    updated.status = if completed == 0 {
        TournamentStatus::Seeded
    } else if completed == updated.games.len() {
        TournamentStatus::Complete
    } else {
        TournamentStatus::InProgress
    };
    updated.champion_id = updated
        .games
        .iter()
        .find(|game| game.round == TournamentRound::Championship)
        .and_then(|game| game.result.as_ref())
        .map(|result| result.winner_id.clone());
    updated.automatic_bid =
        if updated.status == TournamentStatus::Complete && updated.format.automatic_bid {
            Some(ConferenceAutoBid {
                conference_id: updated.conference_id.clone(),
                champion_id: updated
                    .champion_id
                    .clone()
                    .expect("complete conference bracket has a champion"),
                source_fact_id: format!(
                    "fact-conference-champion-{}-{}",
                    updated.season_id.as_str(),
                    updated.conference_id.as_str()
                ),
            })
        } else {
            None
        };
    updated.authoritative_digest = conference_bracket_digest(&updated)?;
    validate_conference_bracket(&updated)?;
    Ok(updated)
}

pub fn ready_conference_games(
    bracket: &ConferenceTournamentBracket,
) -> Result<Vec<BracketGame>, PostseasonError> {
    validate_conference_bracket(bracket)?;
    let active_round = sim_models::division_one_rounds(&bracket.conference_id)
        .and_then(|_| bracket.games.iter().find(|game| game.result.is_none()))
        .map(|game| game.round);
    Ok(bracket
        .games
        .iter()
        .enumerate()
        .filter(|(_, game)| {
            game.result.is_none() && active_round.is_none_or(|round| game.round == round)
        })
        .filter(|(index, _)| resolve_conference_sources(bracket, *index).is_some())
        .map(|(_, game)| game.clone())
        .collect())
}

pub fn resolved_conference_participants(
    bracket: &ConferenceTournamentBracket,
    game_id: &str,
) -> Result<Option<[ProgramId; 2]>, PostseasonError> {
    validate_conference_bracket(bracket)?;
    let index = bracket
        .games
        .iter()
        .position(|game| game.game_id == game_id)
        .ok_or_else(|| {
            PostseasonError::InvalidBracket("game ID is not in the conference bracket".to_owned())
        })?;
    Ok(resolve_conference_sources(bracket, index))
}

pub fn conference_bracket_digest(
    bracket: &ConferenceTournamentBracket,
) -> Result<String, PostseasonError> {
    digest(&(
        CONFERENCE_BRACKET_DIGEST_DOMAIN,
        bracket.schema_version,
        &bracket.bracket_id,
        &bracket.season_id,
        &bracket.conference_id,
        &bracket.format,
        &bracket.entrants,
        &bracket.games,
        bracket.status,
        &bracket.champion_id,
        &bracket.automatic_bid,
        &bracket.format_explanations,
    ))
}

pub fn verify_conference_bracket_digest(bracket: &ConferenceTournamentBracket) -> bool {
    conference_bracket_digest(bracket).is_ok_and(|digest| digest == bracket.authoritative_digest)
}

pub fn validate_conference_bracket(
    bracket: &ConferenceTournamentBracket,
) -> Result<(), PostseasonError> {
    validate_schema(bracket.schema_version)?;
    validate_text(&bracket.bracket_id, "conference bracket ID", 128)?;
    validate_explanations(&bracket.format_explanations)?;
    if bracket.entrants.len() < 2
        || bracket.entrants.len() > 32
        || bracket.entrants.len() != usize::from(bracket.format.participant_limit)
        || bracket.games.len() != bracket.entrants.len() - 1
    {
        return Err(PostseasonError::InvalidBracket(
            "conference tournament field or game count is invalid".to_owned(),
        ));
    }
    validate_conference_seeds(&bracket.entrants)?;
    let expected_explanations = conference_format_explanations(
        &bracket.format,
        bracket.entrants.len(),
        conference_byes(&bracket.conference_id, bracket.entrants.len()),
    );
    if bracket.format_explanations != expected_explanations {
        return Err(PostseasonError::InvalidBracket(
            "conference format explanations are not canonical".to_owned(),
        ));
    }
    let expected_games = conference_games(&bracket.conference_id, &bracket.entrants)?;
    if bracket
        .games
        .iter()
        .zip(&expected_games)
        .any(|(actual, expected)| {
            actual.game_id != expected.game_id
                || actual.round != expected.round
                || actual.ordinal != expected.ordinal
                || actual.region != expected.region
                || actual.sources != expected.sources
        })
    {
        return Err(PostseasonError::InvalidBracket(
            "conference tournament topology does not match its seeds".to_owned(),
        ));
    }
    let programs = bracket
        .entrants
        .iter()
        .map(|entrant| &entrant.program_id)
        .collect::<BTreeSet<_>>();
    let game_ids = bracket
        .games
        .iter()
        .map(|game| game.game_id.as_str())
        .collect::<BTreeSet<_>>();
    let mut source_game_ids = BTreeSet::new();
    let mut fact_ids = BTreeSet::new();
    for (index, game) in bracket.games.iter().enumerate() {
        validate_text(&game.game_id, "conference game ID", 128)?;
        if let Some(result) = &game.result {
            validate_text(&result.fact_id, "conference result fact ID", 128)?;
            let Some(participants) = resolve_conference_sources(bracket, index) else {
                return Err(PostseasonError::InvalidBracket(
                    "conference result has unresolved participants".to_owned(),
                ));
            };
            let actual = [&result.winner_id, &result.loser_id]
                .into_iter()
                .collect::<BTreeSet<_>>();
            let expected = [&participants[0], &participants[1]]
                .into_iter()
                .collect::<BTreeSet<_>>();
            if result.game_id != game.game_id
                || actual != expected
                || result.winner_score <= result.loser_score
                || result.winner_score > Score::MAX
                || result.loser_score > Score::MAX
                || !source_game_ids.insert(&result.source_game_id)
                || !fact_ids.insert(result.fact_id.as_str())
            {
                return Err(PostseasonError::InvalidBracket(
                    "conference result conflicts with participants or provenance".to_owned(),
                ));
            }
        }
    }
    if programs.len() != bracket.entrants.len() || game_ids.len() != bracket.games.len() {
        return Err(PostseasonError::InvalidBracket(
            "conference tournament duplicates a program or game".to_owned(),
        ));
    }
    let completed = bracket
        .games
        .iter()
        .filter(|game| game.result.is_some())
        .count();
    let expected_status = if completed == 0 {
        TournamentStatus::Seeded
    } else if completed == bracket.games.len() {
        TournamentStatus::Complete
    } else {
        TournamentStatus::InProgress
    };
    let expected_champion = bracket
        .games
        .iter()
        .find(|game| game.round == TournamentRound::Championship)
        .and_then(|game| game.result.as_ref())
        .map(|result| &result.winner_id);
    if bracket.status != expected_status
        || bracket.champion_id.as_ref() != expected_champion
        || match (bracket.format.automatic_bid, expected_champion) {
            (true, Some(champion)) => bracket.automatic_bid.as_ref().is_none_or(|bid| {
                bid.conference_id != bracket.conference_id
                    || &bid.champion_id != champion
                    || bid.source_fact_id
                        != format!(
                            "fact-conference-champion-{}-{}",
                            bracket.season_id.as_str(),
                            bracket.conference_id.as_str()
                        )
            }),
            _ => bracket.automatic_bid.is_some(),
        }
        || (!bracket.authoritative_digest.is_empty() && !verify_conference_bracket_digest(bracket))
    {
        return Err(PostseasonError::InvalidBracket(
            "conference status, champion, automatic bid, or digest is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_ranking_input(input: &RankingInput) -> Result<(), PostseasonError> {
    validate_schema(input.schema_version)?;
    let programs = input
        .teams
        .iter()
        .map(|team| &team.program_id)
        .collect::<BTreeSet<_>>();
    if input.published_limit == 0
        || input.published_limit > 100
        || input.teams.len() < usize::from(input.published_limit)
        || input.teams.len() > 500
        || programs.len() != input.teams.len()
        || input.teams.iter().any(|team| {
            team.previous_rank
                .is_some_and(|rank| rank == 0 || rank > 500)
        })
    {
        return Err(PostseasonError::InvalidInput(
            "ranking input contains invalid bounds or duplicate programs".to_owned(),
        ));
    }
    Ok(())
}

fn ranking_score(team: &RankingTeamProfile, kind: RankingKind) -> Score {
    let weights: [u16; 4] = match kind {
        RankingKind::MediaPoll => [350, 300, 150, 200],
        RankingKind::CoachesPoll => [400, 250, 200, 150],
        RankingKind::Analytics => [150, 50, 650, 150],
        RankingKind::TournamentResume => [200, 50, 200, 550],
    };
    let values = [
        team.results.value(),
        team.reputation.value(),
        team.analytics.value(),
        team.tournament_resume.value(),
    ];
    let weighted = weights
        .iter()
        .zip(values)
        .map(|(weight, value)| u32::from(*weight) * u32::from(value))
        .sum::<u32>()
        / 1_000;
    Score::new(u16::try_from(weighted).unwrap_or(Score::MAX)).expect("ranking score is bounded")
}

fn ranking_explanations(
    team: &RankingTeamProfile,
    kind: RankingKind,
    score: Score,
) -> Vec<ExplanationFactor> {
    vec![
        ExplanationFactor {
            code: "ranking-model".to_owned(),
            impact: (i32::from(score.value()) - 500).clamp(-1_000, 1_000) as i16,
            summary: format!(
                "{kind:?} criteria produce a {} / 1000 ranking score.",
                score.value()
            ),
        },
        ExplanationFactor {
            code: "results".to_owned(),
            impact: (i32::from(team.results.value()) - 500).clamp(-1_000, 1_000) as i16,
            summary: format!(
                "Results contribute {} / 1000 before model weighting.",
                team.results.value()
            ),
        },
        ExplanationFactor {
            code: "model-emphasis".to_owned(),
            impact: match kind {
                RankingKind::MediaPoll | RankingKind::CoachesPoll => {
                    (i32::from(team.reputation.value()) - 500).clamp(-1_000, 1_000)
                }
                RankingKind::Analytics => {
                    (i32::from(team.analytics.value()) - 500).clamp(-1_000, 1_000)
                }
                RankingKind::TournamentResume => {
                    (i32::from(team.tournament_resume.value()) - 500).clamp(-1_000, 1_000)
                }
            } as i16,
            summary: match kind {
                RankingKind::MediaPoll | RankingKind::CoachesPoll => {
                    "Poll reputation and results are distinct from pure analytics.".to_owned()
                }
                RankingKind::Analytics => {
                    "Performance analytics receive this model's strongest weight.".to_owned()
                }
                RankingKind::TournamentResume => {
                    "Tournament resume receives this model's strongest weight.".to_owned()
                }
            },
        },
    ]
}

fn validate_conference_input(input: &ConferenceTournamentInput) -> Result<(), PostseasonError> {
    validate_schema(input.schema_version)?;
    if input.format.participant_limit < 2
        || input.format.participant_limit > 32
        || input.seeds.len() < usize::from(input.format.participant_limit)
        || input.seeds.len() > 32
    {
        return Err(PostseasonError::InvalidInput(
            "conference tournament field bounds are invalid".to_owned(),
        ));
    }
    validate_conference_seeds(&input.seeds)
}

fn validate_conference_seeds(seeds: &[ConferenceTournamentSeed]) -> Result<(), PostseasonError> {
    let programs = seeds
        .iter()
        .map(|seed| &seed.program_id)
        .collect::<BTreeSet<_>>();
    let ranks = seeds
        .iter()
        .map(|seed| seed.regular_season_rank)
        .collect::<BTreeSet<_>>();
    if programs.len() != seeds.len()
        || ranks.len() != seeds.len()
        || !seeds
            .windows(2)
            .all(|window| conference_seed_order(&window[0], &window[1]).is_lt())
        || seeds.iter().enumerate().any(|(index, seed)| {
            seed.regular_season_rank != u8::try_from(index + 1).unwrap_or(u8::MAX)
                || seed.tiebreak_explanations != conference_tiebreak_explanations()
        })
    {
        return Err(PostseasonError::InvalidInput(
            "conference seeds must be unique, contiguous, canonical, and explained".to_owned(),
        ));
    }
    Ok(())
}

fn conference_seed_order(
    left: &ConferenceTournamentSeed,
    right: &ConferenceTournamentSeed,
) -> std::cmp::Ordering {
    // Conference records need not contain the same number of games.
    let percentage = |seed: &ConferenceTournamentSeed| {
        let wins = u64::from(seed.conference_wins);
        (wins, (wins + u64::from(seed.conference_losses)).max(1))
    };
    let (lw, lg) = percentage(left);
    let (rw, rg) = percentage(right);
    (rw * lg)
        .cmp(&(lw * rg))
        .then_with(|| right.tiebreak_score.cmp(&left.tiebreak_score))
        .then_with(|| left.program_id.cmp(&right.program_id))
}

fn conference_tiebreak_explanations() -> Vec<ExplanationFactor> {
    vec![ExplanationFactor {
        code: "standings-tiebreak".to_owned(),
        impact: 0,
        summary: "Conference record and configured tiebreakers determine this seed.".to_owned(),
    }]
}

fn conference_format_explanations(
    format: &ConferenceTournamentFormat,
    entrant_count: usize,
    bye_count: usize,
) -> Vec<ExplanationFactor> {
    vec![
        ExplanationFactor {
            code: "single-elimination-format".to_owned(),
            impact: 0,
            summary: format!(
                "{entrant_count} teams qualify for a single-elimination conference tournament."
            ),
        },
        ExplanationFactor {
            code: "seeded-byes".to_owned(),
            impact: i16::try_from(bye_count).unwrap_or(i16::MAX),
            summary: format!(
                "{bye_count} highest seeds receive byes under the configured field size."
            ),
        },
        ExplanationFactor {
            code: "site-format".to_owned(),
            impact: 0,
            summary: if format.neutral_site {
                "Tournament games use the configured neutral-site environment.".to_owned()
            } else {
                "Tournament games use the configured hosted-site environment.".to_owned()
            },
        },
    ]
}

fn conference_byes(id: &ConferenceId, size: usize) -> usize {
    sim_models::division_one_rounds(id).map_or_else(
        || size.next_power_of_two() - size,
        |rounds| usize::from(2 * rounds[1] - rounds[0]),
    )
}

// Seed positions stay fixed as winners advance. For instance, the SEC's
// 9/16 winner faces 8, and that winner enters the quarterfinal against 1.
fn stepped_conference_games(
    id: &ConferenceId,
    entrants: &[ConferenceTournamentSeed],
    rounds: &[u16],
) -> Result<Vec<BracketGame>, PostseasonError> {
    if entrants.len() != usize::from(rounds[0]) {
        return Err(PostseasonError::InvalidBracket(
            "conference tournament field differs from its qualifying cutoff".to_owned(),
        ));
    }
    let labels = [
        TournamentRound::FirstFour,
        TournamentRound::RoundOf64,
        TournamentRound::RoundOf32,
        TournamentRound::Sweet16,
        TournamentRound::Elite8,
        TournamentRound::FinalFour,
        TournamentRound::Championship,
    ];
    let mut sources = entrants
        .iter()
        .map(|seed| SlotSource::Team(seed.program_id.clone()))
        .collect::<Vec<_>>();
    let mut games = Vec::with_capacity(entrants.len() - 1);
    for (index, &round) in labels[labels.len() - rounds.len()..].iter().enumerate() {
        let remaining = rounds.get(index + 1).copied().unwrap_or(1);
        let byes = remaining * 2 - rounds[index];
        for slot in byes..remaining {
            let ordinal = slot - byes + 1;
            let game_id = format!(
                "conference-{}-{}-{ordinal:02}",
                id.as_str(),
                round_label(round)
            );
            let high = usize::from(slot);
            let low = usize::from(2 * remaining - slot - 1);
            games.push(BracketGame {
                game_id: game_id.clone(),
                round,
                ordinal,
                region: None,
                sources: [sources[high].clone(), sources[low].clone()],
                result: None,
            });
            sources[high] = SlotSource::Winner(game_id);
        }
        sources.truncate(usize::from(remaining));
    }
    Ok(games)
}

fn conference_games(
    conference_id: &ConferenceId,
    entrants: &[ConferenceTournamentSeed],
) -> Result<Vec<BracketGame>, PostseasonError> {
    if let Some(rounds) = sim_models::division_one_rounds(conference_id) {
        return stepped_conference_games(conference_id, entrants, rounds);
    }
    let bracket_size = entrants.len().next_power_of_two();
    if bracket_size > 32 {
        return Err(PostseasonError::InvalidBracket(
            "conference bracket exceeds 32 slots".to_owned(),
        ));
    }
    let seed_order = bracket_seed_order(bracket_size)?;
    let by_seed = entrants
        .iter()
        .map(|entrant| {
            (
                usize::from(entrant.regular_season_rank),
                &entrant.program_id,
            )
        })
        .collect::<BTreeMap<_, _>>();
    let mut sources = seed_order
        .into_iter()
        .map(|seed| {
            by_seed
                .get(&seed)
                .map(|program| SlotSource::Team((*program).clone()))
        })
        .collect::<Vec<_>>();
    let mut games = Vec::new();
    let mut round_size = bracket_size;
    while round_size >= 2 {
        let round = round_for_field(round_size)?;
        let mut next_sources = Vec::new();
        for pair in sources.chunks_exact(2) {
            match (&pair[0], &pair[1]) {
                (Some(left), Some(right)) => {
                    let game_id = format!(
                        "conference-{}-{}-{:02}",
                        conference_id.as_str(),
                        round_label(round),
                        next_sources.len() + 1
                    );
                    games.push(BracketGame {
                        game_id: game_id.clone(),
                        round,
                        ordinal: u16::try_from(next_sources.len() + 1).unwrap_or(u16::MAX),
                        region: None,
                        sources: [left.clone(), right.clone()],
                        result: None,
                    });
                    next_sources.push(Some(SlotSource::Winner(game_id)));
                }
                (Some(source), None) | (None, Some(source)) => {
                    next_sources.push(Some(source.clone()));
                }
                (None, None) => {
                    return Err(PostseasonError::InvalidBracket(
                        "conference bracket contains an empty seed pair".to_owned(),
                    ));
                }
            }
        }
        sources = next_sources;
        round_size /= 2;
    }
    if sources.len() != 1 || games.len() != entrants.len().saturating_sub(1) {
        return Err(PostseasonError::InvalidBracket(
            "conference bracket did not reduce to one champion source".to_owned(),
        ));
    }
    Ok(games)
}

fn bracket_seed_order(size: usize) -> Result<Vec<usize>, PostseasonError> {
    let order = match size {
        2 => vec![1, 2],
        4 => vec![1, 4, 2, 3],
        8 => vec![1, 8, 4, 5, 3, 6, 2, 7],
        16 => vec![1, 16, 8, 9, 5, 12, 4, 13, 6, 11, 3, 14, 7, 10, 2, 15],
        32 => vec![
            1, 32, 16, 17, 8, 25, 9, 24, 5, 28, 12, 21, 4, 29, 13, 20, 6, 27, 11, 22, 3, 30, 14,
            19, 7, 26, 10, 23, 2, 31, 15, 18,
        ],
        _ => {
            return Err(PostseasonError::InvalidBracket(
                "conference bracket size is unsupported".to_owned(),
            ));
        }
    };
    Ok(order)
}

fn round_for_field(field_size: usize) -> Result<TournamentRound, PostseasonError> {
    match field_size {
        2 => Ok(TournamentRound::Championship),
        4 => Ok(TournamentRound::FinalFour),
        8 => Ok(TournamentRound::Elite8),
        16 => Ok(TournamentRound::Sweet16),
        32 => Ok(TournamentRound::RoundOf32),
        _ => Err(PostseasonError::InvalidBracket(
            "conference round size is unsupported".to_owned(),
        )),
    }
}

fn round_label(round: TournamentRound) -> &'static str {
    match round {
        TournamentRound::FirstFour => "first-four",
        TournamentRound::RoundOf64 => "r64",
        TournamentRound::RoundOf32 => "r32",
        TournamentRound::Sweet16 => "s16",
        TournamentRound::Elite8 => "e8",
        TournamentRound::FinalFour => "f4",
        TournamentRound::Championship => "championship",
    }
}

fn resolve_conference_sources(
    bracket: &ConferenceTournamentBracket,
    game_index: usize,
) -> Option<[ProgramId; 2]> {
    let resolve = |source: &SlotSource| match source {
        SlotSource::Team(program_id) => Some(program_id.clone()),
        SlotSource::Winner(game_id) => bracket
            .games
            .iter()
            .find(|game| &game.game_id == game_id)
            .and_then(|game| game.result.as_ref())
            .map(|result| result.winner_id.clone()),
    };
    Some([
        resolve(&bracket.games[game_index].sources[0])?,
        resolve(&bracket.games[game_index].sources[1])?,
    ])
}
