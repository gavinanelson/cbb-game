use std::collections::{BTreeMap, BTreeSet};

use crate::{
    BracketGame, ExplanationFactor, PostseasonBracket, PostseasonError, Region, SeededTeam,
    SelectionDecision, SelectionSnapshot, SelectionStatus, SlotSource, TournamentGameResult,
    TournamentKind, TournamentRound, TournamentStatus, digest, validate_explanations,
    validate_schema, validate_selection_snapshot, validate_text, verify_selection_digest,
};

const BRACKET_DIGEST_DOMAIN: &str = "cbb-dynasty/postseason-bracket/v1";

#[derive(Clone)]
struct PlacementUnit<'a> {
    seed_line: u8,
    preliminary_group: Option<u8>,
    decisions: Vec<&'a SelectionDecision>,
}

pub fn build_national_bracket(
    selection: &SelectionSnapshot,
) -> Result<PostseasonBracket, PostseasonError> {
    validate_selection_snapshot(selection)?;
    if !verify_selection_digest(selection) || !matches!(selection.national_field.len(), 68 | 76) {
        return Err(PostseasonError::InvalidInput(
            "national bracket requires a verified supported selection".to_owned(),
        ));
    }
    let national = selection
        .decisions
        .iter()
        .filter(|decision| {
            matches!(
                decision.status,
                SelectionStatus::AutomaticBid | SelectionStatus::AtLarge
            )
        })
        .collect::<Vec<_>>();
    let auto = national
        .iter()
        .copied()
        .filter(|decision| decision.status == SelectionStatus::AutomaticBid)
        .collect::<Vec<_>>();
    let at_large = national
        .iter()
        .copied()
        .filter(|decision| decision.status == SelectionStatus::AtLarge)
        .collect::<Vec<_>>();
    let preliminary_games = selection.national_field.len().saturating_sub(64);
    let automatic_preliminary_games = preliminary_games / 2;
    let at_large_preliminary_games = preliminary_games - automatic_preliminary_games;
    if auto.len() < automatic_preliminary_games * 2
        || at_large.len() < at_large_preliminary_games * 2
    {
        return Err(PostseasonError::IncompleteField(
            "the national bracket lacks enough teams on each qualification path for its opening round"
                .to_owned(),
        ));
    }
    let auto_play_in = auto[auto.len() - automatic_preliminary_games.saturating_mul(2)..].to_vec();
    let at_large_play_in =
        at_large[at_large.len() - at_large_preliminary_games.saturating_mul(2)..].to_vec();
    let mut groups = Vec::with_capacity(preliminary_games);
    for pair_index in 0..automatic_preliminary_games {
        groups.push((
            u8::try_from(pair_index + 1).unwrap_or(u8::MAX),
            16_u8.saturating_sub(u8::try_from(pair_index / 4).unwrap_or(u8::MAX)),
            pair_outer(&auto_play_in, pair_index),
        ));
    }
    for pair_index in 0..at_large_preliminary_games {
        groups.push((
            u8::try_from(automatic_preliminary_games + pair_index + 1).unwrap_or(u8::MAX),
            if pair_index % 2 == 0 { 11 } else { 12 },
            pair_outer(&at_large_play_in, pair_index),
        ));
    }
    let preliminary_programs = groups
        .iter()
        .flat_map(|(_, _, teams)| teams.iter().map(|team| &team.program_id))
        .collect::<BTreeSet<_>>();
    let mut units_by_seed = (1..=16)
        .map(|seed| (seed, Vec::<PlacementUnit<'_>>::new()))
        .collect::<BTreeMap<_, _>>();
    for (group, seed, teams) in groups {
        units_by_seed
            .get_mut(&seed)
            .expect("seed line exists")
            .push(PlacementUnit {
                seed_line: seed,
                preliminary_group: Some(group),
                decisions: teams,
            });
    }
    let remaining = national
        .into_iter()
        .filter(|decision| !preliminary_programs.contains(&decision.program_id))
        .collect::<Vec<_>>();
    let mut remaining_iter = remaining.into_iter();
    for seed_line in 1..=16 {
        let units = units_by_seed.get_mut(&seed_line).expect("seed line exists");
        while units.len() < 4 {
            let decision = remaining_iter.next().ok_or_else(|| {
                PostseasonError::IncompleteField(
                    "national seed lines cannot be filled without an orphan".to_owned(),
                )
            })?;
            units.push(PlacementUnit {
                seed_line,
                preliminary_group: None,
                decisions: vec![decision],
            });
        }
    }
    if remaining_iter.next().is_some() {
        return Err(PostseasonError::InvalidBracket(
            "national seed allocation left unused teams".to_owned(),
        ));
    }
    let (entrants, constraint_avoids, unavoidable_conflicts) = place_units(units_by_seed);
    let games = national_games(&entrants)?;
    let placement_explanations = placement_explanations(
        TournamentKind::National,
        constraint_avoids,
        unavoidable_conflicts,
    );
    validate_explanations(&placement_explanations)?;
    finalize_new_bracket(PostseasonBracket {
        schema_version: crate::POSTSEASON_SCHEMA_VERSION,
        bracket_id: format!("national-{}", selection.season_id.as_str()),
        season_id: selection.season_id.clone(),
        kind: TournamentKind::National,
        entrants,
        games,
        status: TournamentStatus::Seeded,
        champion_id: None,
        placement_explanations,
        authoritative_digest: String::new(),
    })
}

pub fn build_secondary_bracket(
    selection: &SelectionSnapshot,
) -> Result<PostseasonBracket, PostseasonError> {
    validate_selection_snapshot(selection)?;
    if !verify_selection_digest(selection)
        || !matches!(selection.secondary_field.len(), 16 | 32 | 64)
    {
        return Err(PostseasonError::InvalidInput(
            "secondary bracket requires a verified supported selection".to_owned(),
        ));
    }
    let secondary = selection
        .decisions
        .iter()
        .filter(|decision| decision.status == SelectionStatus::Secondary)
        .collect::<Vec<_>>();
    let maximum_seed = u8::try_from(selection.secondary_field.len() / 4).map_err(|_| {
        PostseasonError::InvalidInput("secondary field size cannot be represented".to_owned())
    })?;
    let mut units_by_seed = (1..=maximum_seed)
        .map(|seed| (seed, Vec::<PlacementUnit<'_>>::new()))
        .collect::<BTreeMap<_, _>>();
    let mut decisions = secondary.into_iter();
    for seed_line in 1..=maximum_seed {
        for _ in 0..4 {
            units_by_seed
                .get_mut(&seed_line)
                .expect("seed line exists")
                .push(PlacementUnit {
                    seed_line,
                    preliminary_group: None,
                    decisions: vec![decisions.next().ok_or_else(|| {
                        PostseasonError::IncompleteField(
                            "secondary seed lines cannot be completed".to_owned(),
                        )
                    })?],
                });
        }
    }
    let (entrants, constraint_avoids, unavoidable_conflicts) = place_units(units_by_seed);
    let games = secondary_games(&entrants)?;
    let placement_explanations = placement_explanations(
        TournamentKind::Secondary,
        constraint_avoids,
        unavoidable_conflicts,
    );
    validate_explanations(&placement_explanations)?;
    finalize_new_bracket(PostseasonBracket {
        schema_version: crate::POSTSEASON_SCHEMA_VERSION,
        bracket_id: format!("secondary-{}", selection.season_id.as_str()),
        season_id: selection.season_id.clone(),
        kind: TournamentKind::Secondary,
        entrants,
        games,
        status: TournamentStatus::Seeded,
        champion_id: None,
        placement_explanations,
        authoritative_digest: String::new(),
    })
}

pub fn apply_tournament_results(
    bracket: &PostseasonBracket,
    results: &[TournamentGameResult],
) -> Result<PostseasonBracket, PostseasonError> {
    validate_bracket(bracket)?;
    if results.len() > bracket.games.len() {
        return Err(PostseasonError::ResultConflict(
            "result batch exceeds bracket game count".to_owned(),
        ));
    }
    let unique_results = results
        .iter()
        .map(|result| &result.game_id)
        .collect::<BTreeSet<_>>();
    if unique_results.len() != results.len() {
        return Err(PostseasonError::ResultConflict(
            "result batch contains duplicate game IDs".to_owned(),
        ));
    }
    let mut updated = bracket.clone();
    let mut pending = results.iter().collect::<Vec<_>>();
    loop {
        let mut made_progress = false;
        let mut next_pending = Vec::new();
        for result in pending {
            let game_index = updated
                .games
                .iter()
                .position(|game| game.game_id == result.game_id)
                .ok_or_else(|| {
                    PostseasonError::ResultConflict(format!(
                        "unknown bracket game {}",
                        result.game_id
                    ))
                })?;
            if let Some(stored) = &updated.games[game_index].result {
                if stored != result {
                    return Err(PostseasonError::ResultConflict(format!(
                        "game {} already has a different result",
                        result.game_id
                    )));
                }
                continue;
            }
            let Some(participants) = resolve_sources(&updated, game_index) else {
                next_pending.push(result);
                continue;
            };
            let result_teams = [&result.winner_id, &result.loser_id]
                .into_iter()
                .collect::<BTreeSet<_>>();
            let participant_set = [&participants[0], &participants[1]]
                .into_iter()
                .collect::<BTreeSet<_>>();
            validate_text(&result.fact_id, "tournament result fact ID", 128)?;
            if result.game_id != updated.games[game_index].game_id
                || result.winner_id == result.loser_id
                || result.winner_score <= result.loser_score
                || result.winner_score > crate::Score::MAX
                || result.loser_score > crate::Score::MAX
                || result_teams != participant_set
            {
                return Err(PostseasonError::ResultConflict(format!(
                    "game {} result does not match its resolved participants",
                    result.game_id
                )));
            }
            updated.games[game_index].result = Some(result.clone());
            made_progress = true;
        }
        if next_pending.is_empty() {
            break;
        }
        if !made_progress {
            return Err(PostseasonError::ResultConflict(
                "result batch has unresolved predecessor games".to_owned(),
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
    updated.authoritative_digest = bracket_digest(&updated)?;
    validate_bracket(&updated)?;
    Ok(updated)
}

pub fn ready_games(bracket: &PostseasonBracket) -> Result<Vec<BracketGame>, PostseasonError> {
    validate_bracket(bracket)?;
    // A first-round matchup without a play-in dependency must still wait for
    // the opening round to finish. Preserve the legacy 68-team replay order.
    let active_round = bracket
        .games
        .iter()
        .filter(|game| game.result.is_none())
        .map(|game| game.round)
        .min()
        .filter(|_| {
            bracket.entrants.len() == 76
                && bracket
                    .entrants
                    .iter()
                    .any(|team| sim_models::division_one_rounds(&team.conference_id).is_some())
        });
    Ok(bracket
        .games
        .iter()
        .enumerate()
        .filter(|(_, game)| {
            game.result.is_none() && active_round.is_none_or(|round| game.round == round)
        })
        .filter(|(index, _)| resolve_sources(bracket, *index).is_some())
        .map(|(_, game)| game.clone())
        .collect())
}

pub fn resolved_participants(
    bracket: &PostseasonBracket,
    game_id: &str,
) -> Result<Option<[sim_models::ProgramId; 2]>, PostseasonError> {
    validate_bracket(bracket)?;
    let index = bracket
        .games
        .iter()
        .position(|game| game.game_id == game_id)
        .ok_or_else(|| PostseasonError::InvalidBracket("game ID is not in bracket".to_owned()))?;
    Ok(resolve_sources(bracket, index))
}

pub fn bracket_digest(bracket: &PostseasonBracket) -> Result<String, PostseasonError> {
    digest(&(
        BRACKET_DIGEST_DOMAIN,
        bracket.schema_version,
        &bracket.bracket_id,
        &bracket.season_id,
        bracket.kind,
        &bracket.entrants,
        &bracket.games,
        bracket.status,
        &bracket.champion_id,
        &bracket.placement_explanations,
    ))
}

pub fn verify_bracket_digest(bracket: &PostseasonBracket) -> bool {
    bracket_digest(bracket).is_ok_and(|digest| digest == bracket.authoritative_digest)
}

pub fn validate_bracket(bracket: &PostseasonBracket) -> Result<(), PostseasonError> {
    validate_schema(bracket.schema_version)?;
    validate_text(&bracket.bracket_id, "bracket ID", 128)?;
    validate_explanations(&bracket.placement_explanations)?;
    let supported_field = match bracket.kind {
        TournamentKind::National => matches!(bracket.entrants.len(), 68 | 76),
        TournamentKind::Secondary => matches!(bracket.entrants.len(), 16 | 32 | 64),
    };
    if !supported_field || bracket.games.len() != bracket.entrants.len().saturating_sub(1) {
        return Err(PostseasonError::InvalidBracket(
            "field or game count is inconsistent with tournament kind".to_owned(),
        ));
    }
    let entrants = bracket
        .entrants
        .iter()
        .map(|entrant| &entrant.program_id)
        .collect::<BTreeSet<_>>();
    if entrants.len() != bracket.entrants.len() {
        return Err(PostseasonError::InvalidBracket(
            "entrant list contains duplicate programs".to_owned(),
        ));
    }
    let maximum_seed = match bracket.kind {
        TournamentKind::National => 16,
        TournamentKind::Secondary => u8::try_from(bracket.entrants.len() / 4).unwrap_or(u8::MAX),
    };
    let overall_ranks = bracket
        .entrants
        .iter()
        .map(|entrant| entrant.overall_rank)
        .collect::<BTreeSet<_>>();
    for entrant in &bracket.entrants {
        validate_explanations(&entrant.seed_explanations)?;
        let expected_seed_explanations = seed_explanations(
            &SelectionDecision {
                program_id: entrant.program_id.clone(),
                conference_id: entrant.conference_id.clone(),
                status: entrant.qualification,
                resume_rating: entrant.resume_rating,
                committee_rank: entrant.overall_rank,
                explanations: Vec::new(),
            },
            entrant.seed_line,
            entrant.region,
            entrant.preliminary_group,
        );
        if entrant.overall_rank == 0
            || entrant.overall_rank == u16::MAX
            || !(1..=maximum_seed).contains(&entrant.seed_line)
            || entrant.seed_explanations != expected_seed_explanations
            || match bracket.kind {
                TournamentKind::National => !matches!(
                    entrant.qualification,
                    SelectionStatus::AutomaticBid | SelectionStatus::AtLarge
                ),
                TournamentKind::Secondary => {
                    entrant.qualification != SelectionStatus::Secondary
                        || entrant.preliminary_group.is_some()
                }
            }
        {
            return Err(PostseasonError::InvalidBracket(
                "entrant rank, seed, qualification, or opening-round placement is invalid"
                    .to_owned(),
            ));
        }
    }
    if overall_ranks.len() != bracket.entrants.len() {
        return Err(PostseasonError::InvalidBracket(
            "entrant committee ranks must be unique".to_owned(),
        ));
    }
    let (constraint_avoids, unavoidable_conflicts) = replay_placement_metrics(&bracket.entrants)?;
    if bracket.placement_explanations
        != placement_explanations(bracket.kind, constraint_avoids, unavoidable_conflicts)
    {
        return Err(PostseasonError::InvalidBracket(
            "bracket placement explanations are not canonical".to_owned(),
        ));
    }
    let preliminary_groups = bracket
        .entrants
        .iter()
        .filter_map(|entrant| entrant.preliminary_group)
        .collect::<BTreeSet<_>>();
    if bracket.kind == TournamentKind::National {
        let expected_preliminary = bracket.entrants.len().saturating_sub(64);
        if preliminary_groups.len() != expected_preliminary
            || preliminary_groups
                .iter()
                .enumerate()
                .any(|(index, group)| usize::from(*group) != index + 1)
            || preliminary_groups.iter().any(|group| {
                let teams = bracket
                    .entrants
                    .iter()
                    .filter(|entrant| entrant.preliminary_group == Some(*group))
                    .collect::<Vec<_>>();
                teams.len() != 2
                    || teams[0].seed_line != teams[1].seed_line
                    || teams[0].region != teams[1].region
                    || teams[0].qualification != teams[1].qualification
            })
        {
            return Err(PostseasonError::InvalidBracket(
                "national preliminary groups do not reconcile with the configured field".to_owned(),
            ));
        }
    }
    validate_seed_allocation(bracket)?;
    let expected_games = match bracket.kind {
        TournamentKind::National => national_games(&bracket.entrants)?,
        TournamentKind::Secondary => secondary_games(&bracket.entrants)?,
    };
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
            "bracket topology does not match its seeded entrants".to_owned(),
        ));
    }
    let game_ids = bracket
        .games
        .iter()
        .map(|game| game.game_id.as_str())
        .collect::<BTreeSet<_>>();
    let slots = bracket
        .games
        .iter()
        .map(|game| (game.round, game.region, game.ordinal))
        .collect::<BTreeSet<_>>();
    if game_ids.len() != bracket.games.len() || slots.len() != bracket.games.len() {
        return Err(PostseasonError::InvalidBracket(
            "bracket contains duplicate game IDs or round slots".to_owned(),
        ));
    }
    let game_order = bracket
        .games
        .iter()
        .enumerate()
        .map(|(index, game)| (game.game_id.as_str(), index))
        .collect::<BTreeMap<_, _>>();
    let mut direct_teams = Vec::new();
    let mut winner_references = BTreeMap::<&str, usize>::new();
    let mut source_game_ids = BTreeSet::new();
    let mut result_fact_ids = BTreeSet::new();
    for (index, game) in bracket.games.iter().enumerate() {
        validate_text(&game.game_id, "bracket game ID", 128)?;
        for source in &game.sources {
            match source {
                SlotSource::Team(program_id) => {
                    if !entrants.contains(program_id) {
                        return Err(PostseasonError::InvalidBracket(
                            "game references a non-entrant team".to_owned(),
                        ));
                    }
                    direct_teams.push(program_id);
                }
                SlotSource::Winner(source_game_id) => {
                    let Some(source_index) = game_order.get(source_game_id.as_str()) else {
                        return Err(PostseasonError::InvalidBracket(
                            "winner source references an unknown game".to_owned(),
                        ));
                    };
                    if *source_index >= index {
                        return Err(PostseasonError::InvalidBracket(
                            "winner source must reference an earlier game".to_owned(),
                        ));
                    }
                    *winner_references.entry(source_game_id).or_default() += 1;
                }
            }
        }
        if let Some(result) = &game.result {
            validate_text(&result.fact_id, "tournament result fact ID", 128)?;
            if result.game_id != game.game_id {
                return Err(PostseasonError::InvalidBracket(
                    "stored result game ID does not match bracket game".to_owned(),
                ));
            }
            let Some(participants) = resolve_sources(bracket, index) else {
                return Err(PostseasonError::InvalidBracket(
                    "stored result has unresolved participants".to_owned(),
                ));
            };
            let teams = [&result.winner_id, &result.loser_id]
                .into_iter()
                .collect::<BTreeSet<_>>();
            let expected = [&participants[0], &participants[1]]
                .into_iter()
                .collect::<BTreeSet<_>>();
            if teams != expected
                || result.winner_score <= result.loser_score
                || result.winner_score > crate::Score::MAX
                || result.loser_score > crate::Score::MAX
                || !source_game_ids.insert(&result.source_game_id)
                || !result_fact_ids.insert(result.fact_id.as_str())
            {
                return Err(PostseasonError::InvalidBracket(
                    "stored result conflicts with participants or duplicates a result source"
                        .to_owned(),
                ));
            }
        }
    }
    let direct = direct_teams.into_iter().collect::<BTreeSet<_>>();
    if direct.len() != entrants.len() || direct != entrants {
        return Err(PostseasonError::InvalidBracket(
            "every entrant must occupy exactly one direct bracket source".to_owned(),
        ));
    }
    let championship_id = bracket
        .games
        .iter()
        .find(|game| game.round == TournamentRound::Championship)
        .map(|game| game.game_id.as_str())
        .ok_or_else(|| {
            PostseasonError::InvalidBracket("bracket has no championship game".to_owned())
        })?;
    for game in &bracket.games {
        let references = winner_references
            .get(game.game_id.as_str())
            .copied()
            .unwrap_or(0);
        if (game.game_id == championship_id && references != 0)
            || (game.game_id != championship_id && references != 1)
        {
            return Err(PostseasonError::InvalidBracket(
                "game winner sources contain an orphan or duplicate slot".to_owned(),
            ));
        }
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
    if bracket.status != expected_status || bracket.champion_id.as_ref() != expected_champion {
        return Err(PostseasonError::InvalidBracket(
            "status and champion do not match completed results".to_owned(),
        ));
    }
    if !bracket.authoritative_digest.is_empty() && !verify_bracket_digest(bracket) {
        return Err(PostseasonError::InvalidBracket(
            "authoritative bracket digest does not verify".to_owned(),
        ));
    }
    Ok(())
}

fn validate_seed_allocation(bracket: &PostseasonBracket) -> Result<(), PostseasonError> {
    if bracket.kind == TournamentKind::Secondary {
        let mut ordered = bracket.entrants.iter().collect::<Vec<_>>();
        ordered.sort_by_key(|entrant| entrant.overall_rank);
        if ordered.iter().enumerate().any(|(index, entrant)| {
            entrant.seed_line != u8::try_from(index / 4 + 1).unwrap_or(u8::MAX)
        }) {
            return Err(PostseasonError::InvalidBracket(
                "secondary seed lines do not follow committee order".to_owned(),
            ));
        }
        return Ok(());
    }

    let preliminary_games = bracket.entrants.len().saturating_sub(64);
    let automatic_games = preliminary_games / 2;
    let at_large_games = preliminary_games - automatic_games;
    let mut expected_groups = BTreeMap::<sim_models::ProgramId, (u8, u8)>::new();
    for (qualification, game_count, group_offset) in [
        (SelectionStatus::AutomaticBid, automatic_games, 0_usize),
        (SelectionStatus::AtLarge, at_large_games, automatic_games),
    ] {
        let mut path = bracket
            .entrants
            .iter()
            .filter(|entrant| entrant.qualification == qualification)
            .collect::<Vec<_>>();
        path.sort_by_key(|entrant| entrant.overall_rank);
        let opening = &path[path.len().saturating_sub(game_count * 2)..];
        for pair_index in 0..game_count {
            let group = u8::try_from(group_offset + pair_index + 1).unwrap_or(u8::MAX);
            let seed = if qualification == SelectionStatus::AutomaticBid {
                16_u8.saturating_sub(u8::try_from(pair_index / 4).unwrap_or(u8::MAX))
            } else if pair_index % 2 == 0 {
                11
            } else {
                12
            };
            for entrant in [opening[pair_index], opening[opening.len() - pair_index - 1]] {
                expected_groups.insert(entrant.program_id.clone(), (group, seed));
            }
        }
    }
    if bracket.entrants.iter().any(|entrant| {
        expected_groups
            .get(&entrant.program_id)
            .map(|(group, seed)| {
                entrant.preliminary_group != Some(*group) || entrant.seed_line != *seed
            })
            .unwrap_or_else(|| entrant.preliminary_group.is_some())
    }) {
        return Err(PostseasonError::InvalidBracket(
            "opening-round teams are not the lowest-ranked teams on each qualification path"
                .to_owned(),
        ));
    }

    let mut occupied_units = (1_u8..=16)
        .map(|seed| {
            (
                seed,
                bracket
                    .entrants
                    .iter()
                    .filter_map(|entrant| {
                        entrant
                            .preliminary_group
                            .filter(|_| entrant.seed_line == seed)
                    })
                    .collect::<BTreeSet<_>>()
                    .len(),
            )
        })
        .collect::<BTreeMap<_, _>>();
    let mut remaining = bracket
        .entrants
        .iter()
        .filter(|entrant| entrant.preliminary_group.is_none())
        .collect::<Vec<_>>();
    remaining.sort_by_key(|entrant| entrant.overall_rank);
    let mut iterator = remaining.into_iter();
    for seed in 1_u8..=16 {
        let occupied = occupied_units.remove(&seed).unwrap_or_default();
        for _ in occupied..4 {
            let entrant = iterator.next().ok_or_else(|| {
                PostseasonError::InvalidBracket(
                    "national seed allocation has an orphan slot".to_owned(),
                )
            })?;
            if entrant.seed_line != seed {
                return Err(PostseasonError::InvalidBracket(
                    "national seed lines do not follow committee order".to_owned(),
                ));
            }
        }
    }
    if iterator.next().is_some() {
        return Err(PostseasonError::InvalidBracket(
            "national seed allocation leaves unused teams".to_owned(),
        ));
    }
    Ok(())
}

fn pair_outer<'a>(
    teams: &[&'a SelectionDecision],
    pair_index: usize,
) -> Vec<&'a SelectionDecision> {
    vec![teams[pair_index], teams[teams.len() - pair_index - 1]]
}

fn place_units(
    mut units_by_seed: BTreeMap<u8, Vec<PlacementUnit<'_>>>,
) -> (Vec<SeededTeam>, u16, u16) {
    let mut conference_counts = BTreeMap::<(Region, sim_models::ConferenceId), u16>::new();
    let mut placed_by_slot = BTreeMap::<(Region, u8), Vec<sim_models::ConferenceId>>::new();
    let mut entrants = Vec::new();
    let mut avoided = 0_u16;
    let mut conflicts = 0_u16;
    for (seed_line, units) in &mut units_by_seed {
        units.sort_by_key(|unit| {
            unit.decisions
                .iter()
                .map(|decision| decision.committee_rank)
                .min()
                .unwrap_or(u16::MAX)
        });
        let opponent_seed = 17_u8.saturating_sub(*seed_line);
        for unit in units {
            let mut choices = Region::ALL
                .into_iter()
                .filter(|region| !placed_by_slot.contains_key(&(*region, *seed_line)))
                .map(|region| {
                    let regional = unit
                        .decisions
                        .iter()
                        .map(|decision| {
                            conference_counts
                                .get(&(region, decision.conference_id.clone()))
                                .copied()
                                .unwrap_or(0)
                        })
                        .sum::<u16>();
                    let matchup = placed_by_slot
                        .get(&(region, opponent_seed))
                        .map(|opponents| {
                            unit.decisions
                                .iter()
                                .filter(|decision| opponents.contains(&decision.conference_id))
                                .count() as u16
                        })
                        .unwrap_or(0);
                    (regional + matchup * 100, region)
                })
                .collect::<Vec<_>>();
            choices.sort_by_key(|choice| *choice);
            let best_score = choices.first().map(|choice| choice.0).unwrap_or(0);
            let worst_score = choices.last().map(|choice| choice.0).unwrap_or(0);
            avoided = avoided.saturating_add(worst_score.saturating_sub(best_score).min(1));
            conflicts = conflicts.saturating_add(u16::from(best_score >= 100));
            let region = choices
                .first()
                .map(|choice| choice.1)
                .unwrap_or(Region::East);
            let conferences = unit
                .decisions
                .iter()
                .map(|decision| decision.conference_id.clone())
                .collect::<Vec<_>>();
            placed_by_slot.insert((region, *seed_line), conferences);
            for decision in &unit.decisions {
                *conference_counts
                    .entry((region, decision.conference_id.clone()))
                    .or_default() += 1;
                entrants.push(SeededTeam {
                    program_id: decision.program_id.clone(),
                    conference_id: decision.conference_id.clone(),
                    qualification: decision.status,
                    overall_rank: decision.committee_rank,
                    seed_line: unit.seed_line,
                    region,
                    preliminary_group: unit.preliminary_group,
                    resume_rating: decision.resume_rating,
                    seed_explanations: seed_explanations(
                        decision,
                        unit.seed_line,
                        region,
                        unit.preliminary_group,
                    ),
                });
            }
        }
    }
    entrants.sort_by_key(|entrant| {
        (
            entrant.seed_line,
            entrant.region,
            entrant.preliminary_group,
            entrant.overall_rank,
        )
    });
    (entrants, avoided, conflicts)
}

fn replay_placement_metrics(entrants: &[SeededTeam]) -> Result<(u16, u16), PostseasonError> {
    let mut units_by_seed = BTreeMap::<u8, Vec<Vec<&SeededTeam>>>::new();
    for seed_line in entrants
        .iter()
        .map(|entrant| entrant.seed_line)
        .collect::<BTreeSet<_>>()
    {
        let mut grouped = BTreeMap::<u8, Vec<&SeededTeam>>::new();
        let mut units = Vec::new();
        for entrant in entrants
            .iter()
            .filter(|entrant| entrant.seed_line == seed_line)
        {
            if let Some(group) = entrant.preliminary_group {
                grouped.entry(group).or_default().push(entrant);
            } else {
                units.push(vec![entrant]);
            }
        }
        units.extend(grouped.into_values());
        units.sort_by_key(|unit| {
            unit.iter()
                .map(|entrant| entrant.overall_rank)
                .min()
                .unwrap_or(u16::MAX)
        });
        units_by_seed.insert(seed_line, units);
    }

    let mut conference_counts = BTreeMap::<(Region, sim_models::ConferenceId), u16>::new();
    let mut placed_by_slot = BTreeMap::<(Region, u8), Vec<sim_models::ConferenceId>>::new();
    let mut avoided = 0_u16;
    let mut conflicts = 0_u16;
    for (seed_line, units) in units_by_seed {
        let opponent_seed = 17_u8.saturating_sub(seed_line);
        for unit in units {
            let actual_region = unit.first().map(|entrant| entrant.region).ok_or_else(|| {
                PostseasonError::InvalidBracket("placement contains an empty unit".to_owned())
            })?;
            if unit.iter().any(|entrant| entrant.region != actual_region) {
                return Err(PostseasonError::InvalidBracket(
                    "one placement unit spans multiple regions".to_owned(),
                ));
            }
            let mut choices = Region::ALL
                .into_iter()
                .filter(|region| !placed_by_slot.contains_key(&(*region, seed_line)))
                .map(|region| {
                    let regional = unit
                        .iter()
                        .map(|entrant| {
                            conference_counts
                                .get(&(region, entrant.conference_id.clone()))
                                .copied()
                                .unwrap_or(0)
                        })
                        .sum::<u16>();
                    let matchup = placed_by_slot
                        .get(&(region, opponent_seed))
                        .map(|opponents| {
                            unit.iter()
                                .filter(|entrant| opponents.contains(&entrant.conference_id))
                                .count() as u16
                        })
                        .unwrap_or(0);
                    (regional + matchup * 100, region)
                })
                .collect::<Vec<_>>();
            choices.sort_by_key(|choice| *choice);
            let Some((best_score, expected_region)) = choices.first().copied() else {
                return Err(PostseasonError::InvalidBracket(
                    "seed line contains more than four placement units".to_owned(),
                ));
            };
            if actual_region != expected_region {
                return Err(PostseasonError::InvalidBracket(
                    "regional placement does not follow deterministic conference separation"
                        .to_owned(),
                ));
            }
            let worst_score = choices.last().map(|choice| choice.0).unwrap_or(best_score);
            avoided = avoided.saturating_add(worst_score.saturating_sub(best_score).min(1));
            conflicts = conflicts.saturating_add(u16::from(best_score >= 100));
            let conferences = unit
                .iter()
                .map(|entrant| entrant.conference_id.clone())
                .collect::<Vec<_>>();
            placed_by_slot.insert((actual_region, seed_line), conferences);
            for entrant in unit {
                *conference_counts
                    .entry((actual_region, entrant.conference_id.clone()))
                    .or_default() += 1;
            }
        }
    }
    Ok((avoided, conflicts))
}

fn placement_explanations(
    kind: TournamentKind,
    constraint_avoids: u16,
    unavoidable_conflicts: u16,
) -> Vec<ExplanationFactor> {
    let (avoided_summary, conflict_summary) = match kind {
        TournamentKind::National => (
            format!(
                "Greedy regional placement avoided {constraint_avoids} same-conference placements where alternatives existed."
            ),
            format!(
                "{unavoidable_conflicts} placement conflicts remained after feasible conference separation."
            ),
        ),
        TournamentKind::Secondary => (
            format!(
                "Secondary placement avoided {constraint_avoids} same-conference placements where feasible."
            ),
            format!(
                "{unavoidable_conflicts} secondary placement conflicts remained after feasible separation."
            ),
        ),
    };
    vec![
        ExplanationFactor {
            code: "conference-separation".to_owned(),
            impact: i16::try_from(constraint_avoids.min(1_000)).unwrap_or(1_000),
            summary: avoided_summary,
        },
        ExplanationFactor {
            code: "unavoidable-conflicts".to_owned(),
            impact: -i16::try_from(unavoidable_conflicts.min(1_000)).unwrap_or(1_000),
            summary: conflict_summary,
        },
    ]
}

fn seed_explanations(
    decision: &SelectionDecision,
    seed_line: u8,
    region: Region,
    preliminary_group: Option<u8>,
) -> Vec<ExplanationFactor> {
    let mut explanations = vec![
        ExplanationFactor {
            code: "committee-rank-to-seed".to_owned(),
            impact: (500_i32 - i32::from(decision.committee_rank) * 10).clamp(-1_000, 1_000) as i16,
            summary: format!(
                "Committee rank {} placed the team on seed line {seed_line}.",
                decision.committee_rank
            ),
        },
        ExplanationFactor {
            code: "regional-placement".to_owned(),
            impact: 0,
            summary: format!(
                "The team was assigned to the {region:?} region after conference-separation constraints."
            ),
        },
    ];
    if preliminary_group.is_some() {
        explanations.push(ExplanationFactor {
            code: "preliminary-placement".to_owned(),
            impact: -100,
            summary: "The team is in an opening-round game because it was among the lowest-ranked teams on its qualification path.".to_owned(),
        });
    }
    explanations
}

fn national_games(entrants: &[SeededTeam]) -> Result<Vec<BracketGame>, PostseasonError> {
    let mut games = Vec::new();
    let mut preliminary_ids = BTreeMap::<u8, String>::new();
    let preliminary_groups = entrants
        .iter()
        .filter_map(|entrant| entrant.preliminary_group)
        .collect::<BTreeSet<_>>();
    for group in preliminary_groups {
        let teams = entrants
            .iter()
            .filter(|entrant| entrant.preliminary_group == Some(group))
            .collect::<Vec<_>>();
        if teams.len() != 2 {
            return Err(PostseasonError::InvalidBracket(
                "each First Four group must contain exactly two teams".to_owned(),
            ));
        }
        let game_id = format!("national-first-four-{group:02}");
        preliminary_ids.insert(group, game_id.clone());
        games.push(game(
            game_id,
            TournamentRound::FirstFour,
            u16::from(group),
            Some(teams[0].region),
            [
                SlotSource::Team(teams[0].program_id.clone()),
                SlotSource::Team(teams[1].program_id.clone()),
            ],
        ));
    }
    let matchups = [
        (1, 16),
        (8, 9),
        (5, 12),
        (4, 13),
        (6, 11),
        (3, 14),
        (7, 10),
        (2, 15),
    ];
    let mut regional_round = BTreeMap::<(Region, TournamentRound), Vec<String>>::new();
    for region in Region::ALL {
        let mut ids = Vec::new();
        for (index, (high_seed, low_seed)) in matchups.iter().enumerate() {
            let high = source_for_slot(entrants, region, *high_seed, &preliminary_ids)?;
            let low = source_for_slot(entrants, region, *low_seed, &preliminary_ids)?;
            let game_id = format!("national-{}-r64-{:02}", region_name(region), index + 1);
            games.push(game(
                game_id.clone(),
                TournamentRound::RoundOf64,
                u16::try_from(index + 1).unwrap_or(u16::MAX),
                Some(region),
                [high, low],
            ));
            ids.push(game_id);
        }
        regional_round.insert((region, TournamentRound::RoundOf64), ids);
    }
    append_regional_round(
        &mut games,
        &mut regional_round,
        TournamentRound::RoundOf64,
        TournamentRound::RoundOf32,
        "r32",
    );
    append_regional_round(
        &mut games,
        &mut regional_round,
        TournamentRound::RoundOf32,
        TournamentRound::Sweet16,
        "s16",
    );
    append_regional_round(
        &mut games,
        &mut regional_round,
        TournamentRound::Sweet16,
        TournamentRound::Elite8,
        "e8",
    );
    append_final_four(&mut games, &regional_round, "national");
    Ok(games)
}

fn secondary_games(entrants: &[SeededTeam]) -> Result<Vec<BracketGame>, PostseasonError> {
    let mut games = Vec::new();
    let maximum_seed = u8::try_from(entrants.len() / 4)
        .map_err(|_| PostseasonError::InvalidBracket("secondary field is too large".to_owned()))?;
    let (matchups, opening_round) = match maximum_seed {
        4 => (vec![(1, 4), (2, 3)], TournamentRound::Sweet16),
        8 => (
            vec![(1, 8), (4, 5), (3, 6), (2, 7)],
            TournamentRound::RoundOf32,
        ),
        16 => (
            vec![
                (1, 16),
                (8, 9),
                (5, 12),
                (4, 13),
                (6, 11),
                (3, 14),
                (7, 10),
                (2, 15),
            ],
            TournamentRound::RoundOf64,
        ),
        _ => {
            return Err(PostseasonError::InvalidBracket(
                "secondary tournament must contain 16, 32, or 64 teams".to_owned(),
            ));
        }
    };
    let preliminary_ids = BTreeMap::new();
    let mut regional_round = BTreeMap::<(Region, TournamentRound), Vec<String>>::new();
    for region in Region::ALL {
        let mut ids = Vec::new();
        for (index, (high_seed, low_seed)) in matchups.iter().enumerate() {
            let game_id = format!(
                "secondary-{}-{}-{:02}",
                region_name(region),
                round_label(opening_round),
                index + 1
            );
            games.push(game(
                game_id.clone(),
                opening_round,
                u16::try_from(index + 1).unwrap_or(u16::MAX),
                Some(region),
                [
                    source_for_slot(entrants, region, *high_seed, &preliminary_ids)?,
                    source_for_slot(entrants, region, *low_seed, &preliminary_ids)?,
                ],
            ));
            ids.push(game_id);
        }
        regional_round.insert((region, opening_round), ids);
    }
    if opening_round == TournamentRound::RoundOf64 {
        append_regional_round(
            &mut games,
            &mut regional_round,
            TournamentRound::RoundOf64,
            TournamentRound::RoundOf32,
            "r32",
        );
    }
    if matches!(
        opening_round,
        TournamentRound::RoundOf64 | TournamentRound::RoundOf32
    ) {
        append_regional_round(
            &mut games,
            &mut regional_round,
            TournamentRound::RoundOf32,
            TournamentRound::Sweet16,
            "s16",
        );
    }
    append_regional_round(
        &mut games,
        &mut regional_round,
        TournamentRound::Sweet16,
        TournamentRound::Elite8,
        "e8",
    );
    append_final_four(&mut games, &regional_round, "secondary");
    Ok(games)
}

fn round_label(round: TournamentRound) -> &'static str {
    match round {
        TournamentRound::FirstFour => "first-four",
        TournamentRound::RoundOf64 => "r64",
        TournamentRound::RoundOf32 => "r32",
        TournamentRound::Sweet16 => "s16",
        TournamentRound::Elite8 => "e8",
        TournamentRound::FinalFour => "final-four",
        TournamentRound::Championship => "championship",
    }
}

fn source_for_slot(
    entrants: &[SeededTeam],
    region: Region,
    seed_line: u8,
    preliminary_ids: &BTreeMap<u8, String>,
) -> Result<SlotSource, PostseasonError> {
    let teams = entrants
        .iter()
        .filter(|entrant| entrant.region == region && entrant.seed_line == seed_line)
        .collect::<Vec<_>>();
    match teams.as_slice() {
        [team] => Ok(SlotSource::Team(team.program_id.clone())),
        [first, second]
            if first.preliminary_group.is_some()
                && first.preliminary_group == second.preliminary_group =>
        {
            let group = first.preliminary_group.expect("checked group");
            Ok(SlotSource::Winner(
                preliminary_ids.get(&group).cloned().ok_or_else(|| {
                    PostseasonError::InvalidBracket(
                        "First Four slot has no preliminary game".to_owned(),
                    )
                })?,
            ))
        }
        _ => Err(PostseasonError::InvalidBracket(
            "regional seed slot must resolve to one team or one First Four game".to_owned(),
        )),
    }
}

fn append_regional_round(
    games: &mut Vec<BracketGame>,
    rounds: &mut BTreeMap<(Region, TournamentRound), Vec<String>>,
    source_round: TournamentRound,
    target_round: TournamentRound,
    label: &str,
) {
    for region in Region::ALL {
        let source_ids = rounds
            .get(&(region, source_round))
            .cloned()
            .expect("source round exists");
        let mut target_ids = Vec::new();
        for (index, chunk) in source_ids.chunks_exact(2).enumerate() {
            let game_id = format!(
                "{}-{}-{label}-{:02}",
                tournament_prefix(games),
                region_name(region),
                index + 1
            );
            games.push(game(
                game_id.clone(),
                target_round,
                u16::try_from(index + 1).unwrap_or(u16::MAX),
                Some(region),
                [
                    SlotSource::Winner(chunk[0].clone()),
                    SlotSource::Winner(chunk[1].clone()),
                ],
            ));
            target_ids.push(game_id);
        }
        rounds.insert((region, target_round), target_ids);
    }
}

fn append_final_four(
    games: &mut Vec<BracketGame>,
    rounds: &BTreeMap<(Region, TournamentRound), Vec<String>>,
    prefix: &str,
) {
    let east = &rounds[&(Region::East, TournamentRound::Elite8)][0];
    let west = &rounds[&(Region::West, TournamentRound::Elite8)][0];
    let south = &rounds[&(Region::South, TournamentRound::Elite8)][0];
    let midwest = &rounds[&(Region::Midwest, TournamentRound::Elite8)][0];
    let first = format!("{prefix}-final-four-01");
    let second = format!("{prefix}-final-four-02");
    games.push(game(
        first.clone(),
        TournamentRound::FinalFour,
        1,
        None,
        [
            SlotSource::Winner(east.clone()),
            SlotSource::Winner(west.clone()),
        ],
    ));
    games.push(game(
        second.clone(),
        TournamentRound::FinalFour,
        2,
        None,
        [
            SlotSource::Winner(south.clone()),
            SlotSource::Winner(midwest.clone()),
        ],
    ));
    games.push(game(
        format!("{prefix}-championship"),
        TournamentRound::Championship,
        1,
        None,
        [SlotSource::Winner(first), SlotSource::Winner(second)],
    ));
}

fn tournament_prefix(games: &[BracketGame]) -> &'static str {
    if games
        .first()
        .is_some_and(|game| game.game_id.starts_with("national"))
    {
        "national"
    } else {
        "secondary"
    }
}

fn game(
    game_id: String,
    round: TournamentRound,
    ordinal: u16,
    region: Option<Region>,
    sources: [SlotSource; 2],
) -> BracketGame {
    BracketGame {
        game_id,
        round,
        ordinal,
        region,
        sources,
        result: None,
    }
}

fn region_name(region: Region) -> &'static str {
    match region {
        Region::East => "east",
        Region::West => "west",
        Region::South => "south",
        Region::Midwest => "midwest",
    }
}

fn finalize_new_bracket(
    mut bracket: PostseasonBracket,
) -> Result<PostseasonBracket, PostseasonError> {
    bracket.authoritative_digest = bracket_digest(&bracket)?;
    validate_bracket(&bracket)?;
    Ok(bracket)
}

fn resolve_sources(
    bracket: &PostseasonBracket,
    game_index: usize,
) -> Option<[sim_models::ProgramId; 2]> {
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
