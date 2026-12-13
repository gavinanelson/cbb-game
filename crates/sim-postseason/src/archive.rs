use std::collections::{BTreeMap, BTreeSet};

use crate::{
    ArchivedGameResult, AwardBallot, AwardCandidate, AwardKind, AwardResult, ExplanationFactor,
    FactKind, HistoricalEntity, HistoryHit, HistoryHitKind, HistoryQuery, HistoryStore, NewsClaim,
    NewsItem, PostseasonError, ProgramHistoryAggregate, ProgramSeasonAggregate, RecordEntry, Score,
    SeasonArchive, SeasonArchiveInput, SeasonRollover, StoredFact, TournamentKind,
    TournamentStatus, digest, validate_bracket, validate_explanations, validate_schema,
    validate_selection_snapshot, validate_text, verify_bracket_digest, verify_selection_digest,
};

const ARCHIVE_INPUT_DIGEST_DOMAIN: &str = "cbb-dynasty/season-archive-input/v1";
const ARCHIVE_DIGEST_DOMAIN: &str = "cbb-dynasty/season-archive/v1";
const HISTORY_DIGEST_DOMAIN: &str = "cbb-dynasty/history-store/v1";
const ROLLOVER_DIGEST_DOMAIN: &str = "cbb-dynasty/season-rollover/v1";

pub fn select_awards(
    ballots: &[AwardBallot],
    facts: &[StoredFact],
) -> Result<Vec<AwardResult>, PostseasonError> {
    let fact_ids = facts
        .iter()
        .map(|fact| fact.fact_id.as_str())
        .collect::<BTreeSet<_>>();
    let mut award_ids = BTreeSet::new();
    let mut results = Vec::new();
    for ballot in ballots {
        validate_text(&ballot.award_id, "award ID", 128)?;
        if !award_ids.insert(ballot.award_id.as_str())
            || ballot.winner_count == 0
            || ballot.winner_count > 5
            || ballot.candidates.len() < usize::from(ballot.winner_count)
            || ballot.candidates.len() > 100
        {
            return Err(PostseasonError::InvalidInput(
                "award ballot has invalid identity, size, or winner count".to_owned(),
            ));
        }
        let candidate_subjects = ballot
            .candidates
            .iter()
            .map(|candidate| &candidate.subject)
            .collect::<BTreeSet<_>>();
        if candidate_subjects.len() != ballot.candidates.len()
            || ballot
                .candidates
                .iter()
                .any(|candidate| !award_subject_is_valid(ballot.kind, &candidate.subject))
        {
            return Err(PostseasonError::InvalidInput(
                "award ballot has duplicate candidates or an invalid subject type".to_owned(),
            ));
        }
        let mut eligible = ballot
            .candidates
            .iter()
            .filter(|candidate| {
                !matches!(
                    ballot.kind,
                    AwardKind::FreshmanOfYear | AwardKind::ConferenceFreshmanOfYear
                ) || candidate.eligible_freshman
            })
            .map(|candidate| {
                let supporting_fact_ids = candidate
                    .supporting_fact_ids
                    .iter()
                    .map(String::as_str)
                    .collect::<BTreeSet<_>>();
                if candidate.supporting_fact_ids.is_empty()
                    || supporting_fact_ids.len() != candidate.supporting_fact_ids.len()
                    || candidate.supporting_fact_ids.iter().any(|fact_id| {
                        !fact_ids.contains(fact_id.as_str())
                            || !facts.iter().any(|fact| {
                                fact.fact_id == *fact_id
                                    && fact.subjects.contains(&candidate.subject)
                            })
                    })
                {
                    return Err(PostseasonError::InvalidInput(
                        "award candidate references missing supporting facts".to_owned(),
                    ));
                }
                Ok((candidate, award_score(candidate, ballot.kind)))
            })
            .collect::<Result<Vec<_>, PostseasonError>>()?;
        eligible.sort_by(
            |(left_candidate, left_score), (right_candidate, right_score)| {
                right_score
                    .cmp(left_score)
                    .then_with(|| left_candidate.subject.cmp(&right_candidate.subject))
            },
        );
        if eligible.len() < usize::from(ballot.winner_count) {
            return Err(PostseasonError::InvalidInput(
                "award ballot lacks enough eligible candidates".to_owned(),
            ));
        }
        for (place, (candidate, vote_score)) in eligible
            .into_iter()
            .take(usize::from(ballot.winner_count))
            .enumerate()
        {
            let explanations = award_explanations(candidate, vote_score, ballot.kind);
            validate_explanations(&explanations)?;
            results.push(AwardResult {
                award_id: ballot.award_id.clone(),
                kind: ballot.kind,
                place: u8::try_from(place + 1).unwrap_or(u8::MAX),
                winner: candidate.subject.clone(),
                vote_score,
                explanations,
                supporting_fact_ids: candidate.supporting_fact_ids.clone(),
            });
        }
    }
    results.sort_by(|left, right| {
        left.award_id
            .cmp(&right.award_id)
            .then_with(|| left.place.cmp(&right.place))
    });
    Ok(results)
}

pub fn archive_season(
    history: &HistoryStore,
    input: &SeasonArchiveInput,
) -> Result<HistoryStore, PostseasonError> {
    validate_history(history)?;
    let source_digest = archive_input_digest(input)?;
    if let Some(existing) = history
        .archives
        .iter()
        .find(|archive| archive.season_id == input.season_id)
    {
        return if existing.source_digest == source_digest {
            Ok(history.clone())
        } else {
            Err(PostseasonError::ConflictingArchive(
                input.season_id.to_string(),
            ))
        };
    }
    validate_archive_input(input)?;
    let aggregates = aggregate_games(&input.game_results)?;
    let mut expected = input.expected_aggregates.clone();
    expected.sort_by(|left, right| left.program_id.cmp(&right.program_id));
    if aggregates != expected {
        return Err(PostseasonError::Reconciliation(
            "expected program aggregates do not reconcile with immutable game results".to_owned(),
        ));
    }
    let facts = input
        .facts
        .iter()
        .map(|fact| (fact.fact_id.as_str(), fact))
        .collect::<BTreeMap<_, _>>();
    validate_result_facts(input, &facts)?;
    validate_award_facts(&input.awards, &facts)?;
    let (archive_records, history_records) = update_records(&history.records, input, &facts)?;
    let news = generate_news(&input.facts)?;
    validate_news_items(&news, &input.facts)?;
    let mut archive = SeasonArchive {
        schema_version: crate::POSTSEASON_SCHEMA_VERSION,
        season_id: input.season_id.clone(),
        season_year: input.season_year,
        ruleset_id: input.ruleset_id.clone(),
        era: input.era.clone(),
        game_results: input.game_results.clone(),
        aggregates,
        selection: input.selection.clone(),
        national_bracket: input.national_bracket.clone(),
        secondary_bracket: input.secondary_bracket.clone(),
        awards: input.awards.clone(),
        records: archive_records,
        facts: input.facts.clone(),
        news,
        source_digest,
        authoritative_digest: String::new(),
    };
    canonicalize_archive(&mut archive);
    archive.authoritative_digest = season_archive_digest(&archive)?;
    let mut updated = history.clone();
    updated.archives.push(archive);
    updated
        .archives
        .sort_by_key(|archive| (archive.season_year, archive.season_id.clone()));
    updated.records = history_records;
    updated.program_index = rebuild_program_index(&updated.archives);
    updated.authoritative_digest = history_digest(&updated)?;
    validate_history(&updated)?;
    Ok(updated)
}

pub fn begin_next_season(
    history: &HistoryStore,
    next_season_id: sim_models::SeasonId,
    next_season_year: u16,
) -> Result<SeasonRollover, PostseasonError> {
    validate_history(history)?;
    let last = history.archives.last().ok_or_else(|| {
        PostseasonError::InvalidInput("cannot roll over an empty history".to_owned())
    })?;
    if next_season_year != last.season_year.saturating_add(1)
        || history
            .archives
            .iter()
            .any(|archive| archive.season_id == next_season_id)
    {
        return Err(PostseasonError::InvalidInput(
            "next season must have a unique ID and follow the latest archived year".to_owned(),
        ));
    }
    let national = last.national_bracket.champion_id.clone().ok_or_else(|| {
        PostseasonError::Reconciliation("archived national bracket has no champion".to_owned())
    })?;
    let secondary = last.secondary_bracket.champion_id.clone().ok_or_else(|| {
        PostseasonError::Reconciliation("archived secondary bracket has no champion".to_owned())
    })?;
    let mut rollover = SeasonRollover {
        schema_version: crate::POSTSEASON_SCHEMA_VERSION,
        next_season_id,
        next_season_year,
        archived_season_count: u16::try_from(history.archives.len()).unwrap_or(u16::MAX),
        defending_national_champion: national,
        defending_secondary_champion: secondary,
        history_digest: history.authoritative_digest.clone(),
        authoritative_digest: String::new(),
    };
    rollover.authoritative_digest = rollover_digest(&rollover)?;
    Ok(rollover)
}

pub fn search_history(
    history: &HistoryStore,
    query: &HistoryQuery,
) -> Result<Vec<HistoryHit>, PostseasonError> {
    validate_history(history)?;
    if let Some(text) = &query.text {
        validate_text(text, "history search text", 160)?;
    }
    let mut hits = Vec::new();
    for archive in &history.archives {
        if query
            .season_id
            .as_ref()
            .is_some_and(|season| season != &archive.season_id)
        {
            continue;
        }
        if query.entity.is_none() && query.award_kind.is_none() && query.record_scope.is_none() {
            hits.push(HistoryHit {
                kind: HistoryHitKind::Season,
                season_id: archive.season_id.clone(),
                reference_id: archive.season_id.to_string(),
                summary: format!(
                    "{} season: national champion {}.",
                    archive.season_year,
                    archive
                        .national_bracket
                        .champion_id
                        .as_ref()
                        .expect("validated archive")
                ),
            });
        }
        for award in &archive.awards {
            if query.award_kind.is_some_and(|kind| kind != award.kind)
                || query
                    .entity
                    .as_ref()
                    .is_some_and(|entity| entity != &award.winner)
                || query.record_scope.is_some()
            {
                continue;
            }
            hits.push(HistoryHit {
                kind: HistoryHitKind::Award,
                season_id: archive.season_id.clone(),
                reference_id: award.award_id.clone(),
                summary: format!("{:?}: {:?}", award.kind, award.winner),
            });
        }
        for record in &archive.records {
            if query
                .record_scope
                .is_some_and(|scope| scope != record.scope)
                || query
                    .entity
                    .as_ref()
                    .is_some_and(|entity| entity != &record.holder)
                || query.award_kind.is_some()
            {
                continue;
            }
            hits.push(HistoryHit {
                kind: HistoryHitKind::Record,
                season_id: archive.season_id.clone(),
                reference_id: record.record_id.clone(),
                summary: format!("{}: {}", record.category, record.value),
            });
        }
        for game in &archive.game_results {
            if query.award_kind.is_some() || query.record_scope.is_some() {
                continue;
            }
            if let Some(entity) = &query.entity
                && !matches!(
                    entity,
                    HistoricalEntity::Program(program)
                        if program == &game.home_program_id || program == &game.away_program_id
                )
            {
                continue;
            }
            hits.push(HistoryHit {
                kind: HistoryHitKind::Game,
                season_id: archive.season_id.clone(),
                reference_id: game.game_id.to_string(),
                summary: format!(
                    "{} {}-{} {}",
                    game.home_program_id, game.home_score, game.away_score, game.away_program_id
                ),
            });
        }
        for news in &archive.news {
            if query.award_kind.is_some() || query.record_scope.is_some() {
                continue;
            }
            if let Some(entity) = &query.entity {
                let supporting = news
                    .claims
                    .iter()
                    .flat_map(|claim| claim.supporting_fact_ids.iter())
                    .collect::<BTreeSet<_>>();
                if !archive.facts.iter().any(|fact| {
                    supporting.contains(&fact.fact_id) && fact.subjects.contains(entity)
                }) {
                    continue;
                }
            }
            hits.push(HistoryHit {
                kind: HistoryHitKind::News,
                season_id: archive.season_id.clone(),
                reference_id: news.news_id.clone(),
                summary: news.headline.clone(),
            });
        }
    }
    if let Some(text) = &query.text {
        let needle = text.to_ascii_lowercase();
        hits.retain(|hit| hit.summary.to_ascii_lowercase().contains(&needle));
    }
    hits.sort_by(|left, right| {
        left.season_id
            .cmp(&right.season_id)
            .then_with(|| left.reference_id.cmp(&right.reference_id))
            .then_with(|| format!("{:?}", left.kind).cmp(&format!("{:?}", right.kind)))
    });
    Ok(hits)
}

pub fn validate_news_items(news: &[NewsItem], facts: &[StoredFact]) -> Result<(), PostseasonError> {
    let fact_by_id = facts
        .iter()
        .map(|fact| (fact.fact_id.as_str(), fact))
        .collect::<BTreeMap<_, _>>();
    let mut news_ids = BTreeSet::new();
    for item in news {
        validate_text(&item.news_id, "news ID", 128)?;
        validate_text(&item.headline, "news headline", 240)?;
        if !news_ids.insert(item.news_id.as_str())
            || item.claims.is_empty()
            || item.claims.len() > 8
        {
            return Err(PostseasonError::InvalidInput(
                "news item identity or claim count is invalid".to_owned(),
            ));
        }
        if !item.claims.iter().any(|claim| {
            claim.supporting_fact_ids.iter().any(|fact_id| {
                fact_by_id
                    .get(fact_id.as_str())
                    .is_some_and(|fact| fact.summary == item.headline)
            })
        }) {
            return Err(PostseasonError::InvalidInput(
                "news headline must exactly match a referenced stored fact".to_owned(),
            ));
        }
        for claim in &item.claims {
            validate_text(&claim.text, "news claim", 320)?;
            if claim.supporting_fact_ids.is_empty()
                || claim.supporting_fact_ids.len() > 8
                || !claim.supporting_fact_ids.iter().any(|fact_id| {
                    fact_by_id
                        .get(fact_id.as_str())
                        .is_some_and(|fact| fact.summary == claim.text)
                })
                || claim
                    .supporting_fact_ids
                    .iter()
                    .any(|fact_id| !fact_by_id.contains_key(fact_id.as_str()))
            {
                return Err(PostseasonError::InvalidInput(
                    "every news claim must exactly match at least one referenced stored fact"
                        .to_owned(),
                ));
            }
        }
    }
    Ok(())
}

pub fn archive_input_digest(input: &SeasonArchiveInput) -> Result<String, PostseasonError> {
    digest(&(ARCHIVE_INPUT_DIGEST_DOMAIN, input))
}

pub fn season_archive_digest(archive: &SeasonArchive) -> Result<String, PostseasonError> {
    digest(&(
        ARCHIVE_DIGEST_DOMAIN,
        archive.schema_version,
        &archive.season_id,
        archive.season_year,
        &archive.ruleset_id,
        &archive.era,
        &archive.game_results,
        &archive.aggregates,
        &archive.selection,
        &archive.national_bracket,
        &archive.secondary_bracket,
        &archive.awards,
        &archive.records,
        &archive.facts,
        &archive.news,
        &archive.source_digest,
    ))
}

pub fn verify_season_archive_digest(archive: &SeasonArchive) -> bool {
    season_archive_digest(archive).is_ok_and(|digest| digest == archive.authoritative_digest)
}

pub fn history_digest(history: &HistoryStore) -> Result<String, PostseasonError> {
    digest(&(
        HISTORY_DIGEST_DOMAIN,
        history.schema_version,
        &history.archives,
        &history.records,
        &history.program_index,
    ))
}

pub fn verify_history_digest(history: &HistoryStore) -> bool {
    history_digest(history).is_ok_and(|digest| digest == history.authoritative_digest)
}

pub fn rollover_digest(rollover: &SeasonRollover) -> Result<String, PostseasonError> {
    digest(&(
        ROLLOVER_DIGEST_DOMAIN,
        rollover.schema_version,
        &rollover.next_season_id,
        rollover.next_season_year,
        rollover.archived_season_count,
        &rollover.defending_national_champion,
        &rollover.defending_secondary_champion,
        &rollover.history_digest,
    ))
}

pub fn verify_rollover_digest(rollover: &SeasonRollover) -> bool {
    rollover_digest(rollover).is_ok_and(|digest| digest == rollover.authoritative_digest)
}

fn award_score(candidate: &AwardCandidate, kind: AwardKind) -> Score {
    let weights: [u16; 6] = match kind {
        AwardKind::NationalPlayerOfYear => [300, 200, 200, 100, 50, 150],
        AwardKind::FreshmanOfYear => [280, 180, 180, 140, 80, 140],
        AwardKind::DefensivePlayerOfYear => [100, 100, 150, 100, 500, 50],
        AwardKind::CoachOfYear => [50, 100, 450, 100, 50, 250],
        AwardKind::AllAmericaFirstTeam
        | AwardKind::AllAmericaSecondTeam
        | AwardKind::AllAmericaThirdTeam
        | AwardKind::AllConferenceFirstTeam
        | AwardKind::AllConferenceSecondTeam => [250, 200, 150, 150, 150, 100],
        AwardKind::ConferencePlayerOfYear => [250, 180, 220, 120, 100, 130],
        AwardKind::ConferenceFreshmanOfYear => [280, 180, 180, 140, 80, 140],
        AwardKind::ConferenceDefensivePlayerOfYear => [100, 100, 150, 100, 500, 50],
        AwardKind::TournamentMostOutstandingPlayer => [300, 180, 300, 100, 70, 50],
    };
    let values = [
        candidate.production.value(),
        candidate.efficiency.value(),
        candidate.team_success.value(),
        candidate.role.value(),
        candidate.defense.value(),
        candidate.reputation.value(),
    ];
    let total = weights
        .iter()
        .zip(values)
        .map(|(weight, value)| u32::from(*weight) * u32::from(value))
        .sum::<u32>()
        / 1_000;
    Score::new(total.min(u32::from(Score::MAX)) as u16).expect("award score is bounded")
}

fn award_subject_is_valid(kind: AwardKind, subject: &HistoricalEntity) -> bool {
    match kind {
        AwardKind::CoachOfYear => matches!(subject, HistoricalEntity::Coach(_)),
        AwardKind::NationalPlayerOfYear
        | AwardKind::FreshmanOfYear
        | AwardKind::DefensivePlayerOfYear
        | AwardKind::AllAmericaFirstTeam
        | AwardKind::AllAmericaSecondTeam
        | AwardKind::AllAmericaThirdTeam
        | AwardKind::ConferencePlayerOfYear
        | AwardKind::ConferenceFreshmanOfYear
        | AwardKind::ConferenceDefensivePlayerOfYear
        | AwardKind::AllConferenceFirstTeam
        | AwardKind::AllConferenceSecondTeam
        | AwardKind::TournamentMostOutstandingPlayer => {
            matches!(subject, HistoricalEntity::Player(_))
        }
    }
}

fn award_explanations(
    candidate: &AwardCandidate,
    score: Score,
    kind: AwardKind,
) -> Vec<ExplanationFactor> {
    vec![
        ExplanationFactor {
            code: "award-vote-score".to_owned(),
            impact: (i32::from(score.value()) - 500).clamp(-1_000, 1_000) as i16,
            summary: format!(
                "{kind:?} voting produced a {} / 1000 score from published dimensions.",
                score.value()
            ),
        },
        ExplanationFactor {
            code: "production-efficiency".to_owned(),
            impact: ((i32::from(candidate.production.value())
                + i32::from(candidate.efficiency.value()))
                / 2
                - 500)
                .clamp(-1_000, 1_000) as i16,
            summary: "Production and efficiency support the award result.".to_owned(),
        },
        ExplanationFactor {
            code: "team-defense-context".to_owned(),
            impact: ((i32::from(candidate.team_success.value())
                + i32::from(candidate.defense.value()))
                / 2
                - 500)
                .clamp(-1_000, 1_000) as i16,
            summary: "Team success and defensive impact provide contextual evidence.".to_owned(),
        },
    ]
}

fn validate_archive_input(input: &SeasonArchiveInput) -> Result<(), PostseasonError> {
    validate_schema(input.schema_version)?;
    validate_text(&input.era, "record era", 80)?;
    if input.season_year < 1900
        || input.game_results.is_empty()
        || input.game_results.len() > 20_000
        || input.expected_aggregates.is_empty()
        || input.expected_aggregates.len() > 500
        || input.facts.is_empty()
        || input.facts.len() > 25_000
    {
        return Err(PostseasonError::InvalidInput(
            "archive year or collection bounds are invalid".to_owned(),
        ));
    }
    for (bracket, kind) in [
        (&input.national_bracket, TournamentKind::National),
        (&input.secondary_bracket, TournamentKind::Secondary),
    ] {
        validate_bracket(bracket)?;
        if !verify_bracket_digest(bracket)
            || bracket.season_id != input.season_id
            || bracket.kind != kind
            || bracket.status != TournamentStatus::Complete
            || bracket.champion_id.is_none()
        {
            return Err(PostseasonError::Reconciliation(
                "archive requires verified completed national and secondary brackets".to_owned(),
            ));
        }
    }
    validate_selection_snapshot(&input.selection)?;
    if !verify_selection_digest(&input.selection)
        || input.selection.season_id != input.season_id
        || input
            .national_bracket
            .entrants
            .iter()
            .map(|entrant| &entrant.program_id)
            .collect::<BTreeSet<_>>()
            != input
                .selection
                .national_field
                .iter()
                .collect::<BTreeSet<_>>()
        || input
            .secondary_bracket
            .entrants
            .iter()
            .map(|entrant| &entrant.program_id)
            .collect::<BTreeSet<_>>()
            != input
                .selection
                .secondary_field
                .iter()
                .collect::<BTreeSet<_>>()
    {
        return Err(PostseasonError::Reconciliation(
            "archived selection snapshot does not reconcile with tournament entrants".to_owned(),
        ));
    }
    let game_ids = input
        .game_results
        .iter()
        .map(|game| &game.game_id)
        .collect::<BTreeSet<_>>();
    let game_fact_ids = input
        .game_results
        .iter()
        .map(|game| game.source_fact_id.as_str())
        .collect::<BTreeSet<_>>();
    if game_ids.len() != input.game_results.len()
        || game_fact_ids.len() != input.game_results.len()
        || input.game_results.iter().any(|game| {
            game.home_program_id == game.away_program_id
                || game.home_score == game.away_score
                || game.home_score > Score::MAX
                || game.away_score > Score::MAX
        })
    {
        return Err(PostseasonError::InvalidInput(
            "archived games contain duplicate IDs, duplicate teams, or ties".to_owned(),
        ));
    }
    let fact_ids = input
        .facts
        .iter()
        .map(|fact| fact.fact_id.as_str())
        .collect::<BTreeSet<_>>();
    if fact_ids.len() != input.facts.len() {
        return Err(PostseasonError::InvalidInput(
            "stored facts contain duplicate IDs".to_owned(),
        ));
    }
    for fact in &input.facts {
        validate_text(&fact.fact_id, "fact ID", 128)?;
        validate_text(&fact.summary, "fact summary", 320)?;
        if fact.season_id != input.season_id
            || fact.subjects.is_empty()
            || fact.subjects.len() > 16
            || fact.subjects.iter().collect::<BTreeSet<_>>().len() != fact.subjects.len()
        {
            return Err(PostseasonError::InvalidInput(
                "stored facts must belong to the archive season and name unique subjects"
                    .to_owned(),
            ));
        }
    }
    validate_postseason_facts(input)?;
    validate_seeded_entrants(input)?;
    Ok(())
}

fn validate_postseason_facts(input: &SeasonArchiveInput) -> Result<(), PostseasonError> {
    let facts = input
        .facts
        .iter()
        .map(|fact| (fact.fact_id.as_str(), fact))
        .collect::<BTreeMap<_, _>>();
    for bid in &input.selection.automatic_bids {
        let fact = facts.get(bid.source_fact_id.as_str()).ok_or_else(|| {
            PostseasonError::Reconciliation(
                "automatic bid is missing its conference-champion fact".to_owned(),
            )
        })?;
        if fact.kind != FactKind::ConferenceChampion
            || fact.subjects != [HistoricalEntity::Program(bid.champion_id.clone())]
            || fact.numeric_value.is_some()
        {
            return Err(PostseasonError::Reconciliation(
                "automatic bid fact does not identify its conference champion".to_owned(),
            ));
        }
    }
    let mut champion_fact_ids = BTreeSet::new();
    for bracket in [&input.national_bracket, &input.secondary_bracket] {
        let champion = bracket.champion_id.as_ref().ok_or_else(|| {
            PostseasonError::Reconciliation("completed bracket has no champion".to_owned())
        })?;
        let matches = input
            .facts
            .iter()
            .filter(|fact| {
                fact.kind == FactKind::TournamentChampion
                    && fact.subjects == [HistoricalEntity::Program(champion.clone())]
                    && fact.numeric_value.is_none()
            })
            .collect::<Vec<_>>();
        if matches.len() != 1 || !champion_fact_ids.insert(matches[0].fact_id.as_str()) {
            return Err(PostseasonError::Reconciliation(
                "tournament champion requires one unique exact stored fact".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_seeded_entrants(input: &SeasonArchiveInput) -> Result<(), PostseasonError> {
    let decisions = input
        .selection
        .decisions
        .iter()
        .map(|decision| (&decision.program_id, decision))
        .collect::<BTreeMap<_, _>>();
    for entrant in input
        .national_bracket
        .entrants
        .iter()
        .chain(&input.secondary_bracket.entrants)
    {
        let decision = decisions.get(&entrant.program_id).ok_or_else(|| {
            PostseasonError::Reconciliation(
                "bracket entrant is missing its selection decision".to_owned(),
            )
        })?;
        if entrant.conference_id != decision.conference_id
            || entrant.qualification != decision.status
            || entrant.overall_rank != decision.committee_rank
            || entrant.resume_rating != decision.resume_rating
        {
            return Err(PostseasonError::Reconciliation(
                "seeded entrant does not match its selection decision".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_result_facts(
    input: &SeasonArchiveInput,
    facts: &BTreeMap<&str, &StoredFact>,
) -> Result<(), PostseasonError> {
    validate_result_facts_parts(
        &input.game_results,
        [&input.national_bracket, &input.secondary_bracket],
        facts,
    )
}

fn validate_result_facts_parts(
    game_results: &[ArchivedGameResult],
    brackets: [&crate::PostseasonBracket; 2],
    facts: &BTreeMap<&str, &StoredFact>,
) -> Result<(), PostseasonError> {
    let mut game_fact_ids = BTreeSet::new();
    for game in game_results {
        let fact = facts
            .get(game.source_fact_id.as_str())
            .ok_or_else(|| PostseasonError::Reconciliation("game fact is missing".to_owned()))?;
        let expected_subjects = [
            HistoricalEntity::Program(game.home_program_id.clone()),
            HistoricalEntity::Program(game.away_program_id.clone()),
        ]
        .into_iter()
        .collect::<BTreeSet<_>>();
        let actual_subjects = fact.subjects.iter().cloned().collect::<BTreeSet<_>>();
        if fact.kind != FactKind::GameResult
            || actual_subjects != expected_subjects
            || fact.numeric_value
                != Some((i64::from(game.home_score) - i64::from(game.away_score)).abs())
            || !game_fact_ids.insert(game.source_fact_id.as_str())
        {
            return Err(PostseasonError::Reconciliation(
                "game fact does not uniquely identify its participants and margin".to_owned(),
            ));
        }
    }
    let games = game_results
        .iter()
        .map(|game| (&game.game_id, game))
        .collect::<BTreeMap<_, _>>();
    for result in brackets
        .into_iter()
        .flat_map(|bracket| bracket.games.iter())
        .filter_map(|game| game.result.as_ref())
    {
        let game = games.get(&result.source_game_id).ok_or_else(|| {
            PostseasonError::Reconciliation(
                "completed bracket result is missing from archived games".to_owned(),
            )
        })?;
        let participants = [&game.home_program_id, &game.away_program_id]
            .into_iter()
            .collect::<BTreeSet<_>>();
        let bracket_participants = [&result.winner_id, &result.loser_id]
            .into_iter()
            .collect::<BTreeSet<_>>();
        let scores_match = (game.home_program_id == result.winner_id
            && game.home_score == result.winner_score
            && game.away_score == result.loser_score)
            || (game.away_program_id == result.winner_id
                && game.away_score == result.winner_score
                && game.home_score == result.loser_score);
        if participants != bracket_participants
            || !scores_match
            || game.source_fact_id != result.fact_id
        {
            return Err(PostseasonError::Reconciliation(
                "bracket and archived game result disagree".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_award_facts(
    awards: &[AwardResult],
    facts: &BTreeMap<&str, &StoredFact>,
) -> Result<(), PostseasonError> {
    let mut award_places = BTreeSet::new();
    let mut award_winners = BTreeSet::new();
    let mut award_fact_ids = BTreeSet::new();
    for award in awards {
        validate_text(&award.award_id, "award ID", 128)?;
        validate_explanations(&award.explanations)?;
        let explanation_codes = award
            .explanations
            .iter()
            .map(|factor| factor.code.as_str())
            .collect::<BTreeSet<_>>();
        let supporting_fact_ids = award
            .supporting_fact_ids
            .iter()
            .map(String::as_str)
            .collect::<BTreeSet<_>>();
        if award.place == 0
            || !award_places.insert((award.award_id.as_str(), award.place))
            || !award_winners.insert((award.award_id.as_str(), &award.winner))
            || !award_subject_is_valid(award.kind, &award.winner)
            || explanation_codes.len() != award.explanations.len()
            || ![
                "award-vote-score",
                "production-efficiency",
                "team-defense-context",
            ]
            .iter()
            .all(|code| explanation_codes.contains(code))
            || award.supporting_fact_ids.is_empty()
            || supporting_fact_ids.len() != award.supporting_fact_ids.len()
            || award.supporting_fact_ids.iter().any(|fact_id| {
                facts
                    .get(fact_id.as_str())
                    .is_none_or(|fact| !fact.subjects.contains(&award.winner))
            })
        {
            return Err(PostseasonError::Reconciliation(
                "award result identity, subject, explanation, or supporting facts are invalid"
                    .to_owned(),
            ));
        }
        let expected_summary = format!("{:?} won {:?}.", award.winner, award.kind);
        let matching_fact = facts
            .values()
            .find(|fact| {
                fact.kind == FactKind::Award
                    && fact.subjects == [award.winner.clone()]
                    && fact.numeric_value == Some(i64::from(award.vote_score.value()))
                    && fact.summary == expected_summary
                    && !award_fact_ids.contains(fact.fact_id.as_str())
            })
            .ok_or_else(|| {
                PostseasonError::Reconciliation(
                    "award result lacks a distinct fact with its category, winner, and vote score"
                        .to_owned(),
                )
            })?;
        if !award_fact_ids.insert(matching_fact.fact_id.as_str()) {
            return Err(PostseasonError::Reconciliation(
                "award result facts must reconcile one-to-one with award results".to_owned(),
            ));
        }
    }
    let stored_award_fact_ids = facts
        .values()
        .filter(|fact| fact.kind == FactKind::Award)
        .map(|fact| fact.fact_id.as_str())
        .collect::<BTreeSet<_>>();
    if award_fact_ids != stored_award_fact_ids {
        return Err(PostseasonError::Reconciliation(
            "award result facts must reconcile one-to-one with award results".to_owned(),
        ));
    }
    let mut by_award = BTreeMap::<&str, Vec<&AwardResult>>::new();
    for award in awards {
        by_award.entry(&award.award_id).or_default().push(award);
    }
    if by_award.values().any(|results| {
        let kind = results[0].kind;
        results.iter().any(|result| result.kind != kind)
            || results
                .iter()
                .map(|result| result.place)
                .collect::<BTreeSet<_>>()
                != (1..=u8::try_from(results.len()).unwrap_or(u8::MAX)).collect()
    }) {
        return Err(PostseasonError::Reconciliation(
            "award places must be contiguous and share one award kind".to_owned(),
        ));
    }
    Ok(())
}

fn update_records(
    existing: &[RecordEntry],
    input: &SeasonArchiveInput,
    facts: &BTreeMap<&str, &StoredFact>,
) -> Result<(Vec<RecordEntry>, Vec<RecordEntry>), PostseasonError> {
    let mut record_book = existing.to_vec();
    let mut current = Vec::new();
    let mut candidate_keys = BTreeSet::new();
    let mut candidate_ids = BTreeSet::new();
    let mut candidate_fact_ids = BTreeSet::new();
    for candidate in &input.record_candidates {
        validate_text(&candidate.record_id, "record ID", 128)?;
        validate_text(&candidate.category, "record category", 120)?;
        if !candidate_keys.insert((candidate.category.as_str(), candidate.scope))
            || !candidate_ids.insert(candidate.record_id.as_str())
            || !candidate_fact_ids.insert(candidate.source_fact_id.as_str())
        {
            return Err(PostseasonError::InvalidInput(
                "record candidates duplicate identity, category, or scope".to_owned(),
            ));
        }
        let fact = facts
            .get(candidate.source_fact_id.as_str())
            .ok_or_else(|| {
                PostseasonError::Reconciliation("record source fact is missing".to_owned())
            })?;
        if fact.kind != FactKind::Record
            || fact.numeric_value != Some(candidate.value)
            || fact.subjects != [candidate.holder.clone()]
            || !fact_summary_supports_record(&fact.summary, &candidate.category, candidate.value)
        {
            return Err(PostseasonError::Reconciliation(
                "record holder or value does not match its stored fact".to_owned(),
            ));
        }
        let existing_index = record_book.iter().position(|record| {
            record.category == candidate.category && record.scope == candidate.scope
        });
        if existing_index
            .is_some_and(|index| record_book[index].higher_is_better != candidate.higher_is_better)
        {
            return Err(PostseasonError::Reconciliation(
                "record comparison direction cannot change within a category and scope".to_owned(),
            ));
        }
        let is_record =
            candidate_beats_record(existing_index.map(|index| &record_book[index]), candidate);
        if is_record {
            let entry = RecordEntry {
                record_id: candidate.record_id.clone(),
                category: candidate.category.clone(),
                scope: candidate.scope,
                holder: candidate.holder.clone(),
                value: candidate.value,
                higher_is_better: candidate.higher_is_better,
                source_fact_id: candidate.source_fact_id.clone(),
                season_id: input.season_id.clone(),
                ruleset_id: input.ruleset_id.clone(),
                era: input.era.clone(),
            };
            if let Some(index) = existing_index {
                record_book[index] = entry.clone();
            } else {
                record_book.push(entry.clone());
            }
            current.push(entry);
        }
    }
    record_book.sort_by(|left, right| {
        left.category
            .cmp(&right.category)
            .then_with(|| left.scope.cmp(&right.scope))
    });
    current.sort_by(|left, right| {
        left.category
            .cmp(&right.category)
            .then_with(|| left.scope.cmp(&right.scope))
    });
    Ok((current, record_book))
}

fn candidate_beats_record(
    existing: Option<&RecordEntry>,
    candidate: &crate::RecordCandidate,
) -> bool {
    existing.is_none_or(|record| {
        if candidate.higher_is_better {
            candidate.value > record.value
        } else {
            candidate.value < record.value
        }
    })
}

fn aggregate_games(
    games: &[ArchivedGameResult],
) -> Result<Vec<ProgramSeasonAggregate>, PostseasonError> {
    let mut aggregates = BTreeMap::<sim_models::ProgramId, ProgramSeasonAggregate>::new();
    for game in games {
        let home_won = game.home_score > game.away_score;
        let home = aggregates
            .entry(game.home_program_id.clone())
            .or_insert_with(|| ProgramSeasonAggregate {
                program_id: game.home_program_id.clone(),
                wins: 0,
                losses: 0,
                points_for: 0,
                points_against: 0,
            });
        home.wins = home.wins.saturating_add(u16::from(home_won));
        home.losses = home.losses.saturating_add(u16::from(!home_won));
        home.points_for = home.points_for.saturating_add(u32::from(game.home_score));
        home.points_against = home
            .points_against
            .saturating_add(u32::from(game.away_score));
        let away = aggregates
            .entry(game.away_program_id.clone())
            .or_insert_with(|| ProgramSeasonAggregate {
                program_id: game.away_program_id.clone(),
                wins: 0,
                losses: 0,
                points_for: 0,
                points_against: 0,
            });
        away.wins = away.wins.saturating_add(u16::from(!home_won));
        away.losses = away.losses.saturating_add(u16::from(home_won));
        away.points_for = away.points_for.saturating_add(u32::from(game.away_score));
        away.points_against = away
            .points_against
            .saturating_add(u32::from(game.home_score));
    }
    Ok(aggregates.into_values().collect())
}

fn generate_news(facts: &[StoredFact]) -> Result<Vec<NewsItem>, PostseasonError> {
    facts
        .iter()
        .filter(|fact| {
            matches!(
                fact.kind,
                FactKind::TournamentChampion
                    | FactKind::Award
                    | FactKind::Record
                    | FactKind::Milestone
            )
        })
        .enumerate()
        .map(|(index, fact)| {
            Ok(NewsItem {
                news_id: format!("news-{:04}-{}", index + 1, fact.fact_id),
                season_id: fact.season_id.clone(),
                headline: fact.summary.clone(),
                claims: vec![NewsClaim {
                    text: fact.summary.clone(),
                    supporting_fact_ids: vec![fact.fact_id.clone()],
                }],
            })
        })
        .collect()
}

fn rebuild_program_index(archives: &[SeasonArchive]) -> Vec<ProgramHistoryAggregate> {
    let mut index = BTreeMap::<sim_models::ProgramId, ProgramHistoryAggregate>::new();
    for archive in archives {
        for aggregate in &archive.aggregates {
            let history = index
                .entry(aggregate.program_id.clone())
                .or_insert_with(|| ProgramHistoryAggregate {
                    program_id: aggregate.program_id.clone(),
                    seasons: 0,
                    wins: 0,
                    losses: 0,
                    national_titles: 0,
                    secondary_titles: 0,
                    award_count: 0,
                });
            history.seasons = history.seasons.saturating_add(1);
            history.wins = history.wins.saturating_add(u32::from(aggregate.wins));
            history.losses = history.losses.saturating_add(u32::from(aggregate.losses));
        }
        if let Some(champion) = &archive.national_bracket.champion_id {
            index
                .entry(champion.clone())
                .or_insert_with(|| empty_program_history(champion))
                .national_titles += 1;
        }
        if let Some(champion) = &archive.secondary_bracket.champion_id {
            index
                .entry(champion.clone())
                .or_insert_with(|| empty_program_history(champion))
                .secondary_titles += 1;
        }
        for award in &archive.awards {
            if let HistoricalEntity::Program(program_id) = &award.winner {
                index
                    .entry(program_id.clone())
                    .or_insert_with(|| empty_program_history(program_id))
                    .award_count += 1;
            }
        }
    }
    index.into_values().collect()
}

fn empty_program_history(program_id: &sim_models::ProgramId) -> ProgramHistoryAggregate {
    ProgramHistoryAggregate {
        program_id: program_id.clone(),
        seasons: 0,
        wins: 0,
        losses: 0,
        national_titles: 0,
        secondary_titles: 0,
        award_count: 0,
    }
}

fn canonicalize_archive(archive: &mut SeasonArchive) {
    archive
        .game_results
        .sort_by(|left, right| left.game_id.cmp(&right.game_id));
    archive
        .aggregates
        .sort_by(|left, right| left.program_id.cmp(&right.program_id));
    archive.awards.sort_by(|left, right| {
        left.award_id
            .cmp(&right.award_id)
            .then_with(|| left.place.cmp(&right.place))
    });
    archive.records.sort_by(|left, right| {
        left.category
            .cmp(&right.category)
            .then_with(|| left.scope.cmp(&right.scope))
    });
    archive
        .facts
        .sort_by(|left, right| left.fact_id.cmp(&right.fact_id));
    archive
        .news
        .sort_by(|left, right| left.news_id.cmp(&right.news_id));
}

fn validate_history(history: &HistoryStore) -> Result<(), PostseasonError> {
    validate_schema(history.schema_version)?;
    if history.archives.len() > 500
        || history.records.len() > 10_000
        || history.program_index.len() > 1_000
    {
        return Err(PostseasonError::InvalidInput(
            "history collection exceeds supported bounds".to_owned(),
        ));
    }
    if history.archives.is_empty() {
        if history.records.is_empty()
            && history.program_index.is_empty()
            && history.authoritative_digest.is_empty()
        {
            return Ok(());
        }
        return Err(PostseasonError::Reconciliation(
            "empty history has derived state".to_owned(),
        ));
    }
    for archive in &history.archives {
        validate_archived_season(archive)?;
    }
    let seasons = history
        .archives
        .iter()
        .map(|archive| &archive.season_id)
        .collect::<BTreeSet<_>>();
    let years = history
        .archives
        .iter()
        .map(|archive| archive.season_year)
        .collect::<BTreeSet<_>>();
    let ordered = history.archives.windows(2).all(|window| {
        (window[0].season_year, &window[0].season_id)
            < (window[1].season_year, &window[1].season_id)
    });
    let record_keys = history
        .records
        .iter()
        .map(|record| (&record.category, record.scope))
        .collect::<BTreeSet<_>>();
    let record_ids = history
        .records
        .iter()
        .map(|record| record.record_id.as_str())
        .collect::<BTreeSet<_>>();
    let records_referenced = history.records.iter().all(|record| {
        history.archives.iter().any(|archive| {
            archive.season_id == record.season_id && archive.records.contains(record)
        })
    });
    let records_are_canonical = history.records.windows(2).all(|window| {
        (&window[0].category, window[0].scope) < (&window[1].category, window[1].scope)
    });
    if seasons.len() != history.archives.len()
        || years.len() != history.archives.len()
        || !ordered
        || record_keys.len() != history.records.len()
        || record_ids.len() != history.records.len()
        || !records_referenced
        || !records_are_canonical
        || rebuild_program_index(&history.archives) != history.program_index
        || !verify_history_digest(history)
    {
        return Err(PostseasonError::Reconciliation(
            "history indexes, archives, or digests do not reconcile".to_owned(),
        ));
    }
    Ok(())
}

fn validate_archived_season(archive: &SeasonArchive) -> Result<(), PostseasonError> {
    validate_schema(archive.schema_version)?;
    validate_text(&archive.era, "record era", 80)?;
    if archive.season_year < 1900
        || archive.game_results.is_empty()
        || archive.game_results.len() > 20_000
        || archive.aggregates.is_empty()
        || archive.aggregates.len() > 500
        || archive.facts.is_empty()
        || archive.facts.len() > 25_000
    {
        return Err(PostseasonError::Reconciliation(
            "archived season collection bounds are invalid".to_owned(),
        ));
    }
    let archive_is_canonical = archive
        .game_results
        .windows(2)
        .all(|window| window[0].game_id < window[1].game_id)
        && archive
            .aggregates
            .windows(2)
            .all(|window| window[0].program_id < window[1].program_id)
        && archive.awards.windows(2).all(|window| {
            (&window[0].award_id, window[0].place) < (&window[1].award_id, window[1].place)
        })
        && archive.records.windows(2).all(|window| {
            (&window[0].category, window[0].scope) < (&window[1].category, window[1].scope)
        })
        && archive
            .facts
            .windows(2)
            .all(|window| window[0].fact_id < window[1].fact_id)
        && archive
            .news
            .windows(2)
            .all(|window| window[0].news_id < window[1].news_id);
    if !archive_is_canonical {
        return Err(PostseasonError::Reconciliation(
            "archived season collections are not canonically ordered".to_owned(),
        ));
    }
    validate_selection_snapshot(&archive.selection)?;
    for (bracket, kind) in [
        (&archive.national_bracket, TournamentKind::National),
        (&archive.secondary_bracket, TournamentKind::Secondary),
    ] {
        validate_bracket(bracket)?;
        if bracket.kind != kind
            || bracket.season_id != archive.season_id
            || bracket.status != TournamentStatus::Complete
            || bracket.champion_id.is_none()
        {
            return Err(PostseasonError::Reconciliation(
                "archived bracket envelope is inconsistent".to_owned(),
            ));
        }
    }
    if archive.selection.season_id != archive.season_id
        || aggregate_games(&archive.game_results)? != archive.aggregates
        || !valid_digest(&archive.source_digest)
        || !verify_season_archive_digest(archive)
    {
        return Err(PostseasonError::Reconciliation(
            "archived selection, aggregates, or digests do not reconcile".to_owned(),
        ));
    }
    let facts = archive
        .facts
        .iter()
        .map(|fact| (fact.fact_id.as_str(), fact))
        .collect::<BTreeMap<_, _>>();
    let game_ids = archive
        .game_results
        .iter()
        .map(|game| &game.game_id)
        .collect::<BTreeSet<_>>();
    let game_fact_ids = archive
        .game_results
        .iter()
        .map(|game| game.source_fact_id.as_str())
        .collect::<BTreeSet<_>>();
    if facts.len() != archive.facts.len()
        || game_ids.len() != archive.game_results.len()
        || game_fact_ids.len() != archive.game_results.len()
        || archive.game_results.iter().any(|game| {
            game.home_program_id == game.away_program_id
                || game.home_score == game.away_score
                || game.home_score > Score::MAX
                || game.away_score > Score::MAX
        })
        || archive.facts.iter().any(|fact| {
            fact.season_id != archive.season_id
                || validate_text(&fact.fact_id, "fact ID", 128).is_err()
                || validate_text(&fact.summary, "fact summary", 320).is_err()
                || fact.subjects.is_empty()
                || fact.subjects.len() > 16
                || fact.subjects.iter().collect::<BTreeSet<_>>().len() != fact.subjects.len()
        })
    {
        return Err(PostseasonError::Reconciliation(
            "archived facts are duplicated or belong to another season".to_owned(),
        ));
    }
    validate_result_facts_parts(
        &archive.game_results,
        [&archive.national_bracket, &archive.secondary_bracket],
        &facts,
    )?;
    for bid in &archive.selection.automatic_bids {
        let Some(fact) = facts.get(bid.source_fact_id.as_str()) else {
            return Err(PostseasonError::Reconciliation(
                "archived automatic bid is missing its fact".to_owned(),
            ));
        };
        if fact.kind != FactKind::ConferenceChampion
            || fact.subjects != [HistoricalEntity::Program(bid.champion_id.clone())]
            || fact.numeric_value.is_some()
        {
            return Err(PostseasonError::Reconciliation(
                "archived automatic bid fact does not identify its champion".to_owned(),
            ));
        }
    }
    let decisions = archive
        .selection
        .decisions
        .iter()
        .map(|decision| (&decision.program_id, decision))
        .collect::<BTreeMap<_, _>>();
    let mut champion_fact_ids = BTreeSet::new();
    for bracket in [&archive.national_bracket, &archive.secondary_bracket] {
        let champion = bracket.champion_id.as_ref().expect("validated bracket");
        let matches = archive
            .facts
            .iter()
            .filter(|fact| {
                fact.kind == FactKind::TournamentChampion
                    && fact.subjects == [HistoricalEntity::Program(champion.clone())]
                    && fact.numeric_value.is_none()
            })
            .collect::<Vec<_>>();
        if matches.len() != 1 || !champion_fact_ids.insert(matches[0].fact_id.as_str()) {
            return Err(PostseasonError::Reconciliation(
                "archived tournament champion requires one unique exact fact".to_owned(),
            ));
        }
        for entrant in &bracket.entrants {
            let Some(decision) = decisions.get(&entrant.program_id) else {
                return Err(PostseasonError::Reconciliation(
                    "archived entrant is missing its selection decision".to_owned(),
                ));
            };
            if entrant.conference_id != decision.conference_id
                || entrant.qualification != decision.status
                || entrant.overall_rank != decision.committee_rank
                || entrant.resume_rating != decision.resume_rating
            {
                return Err(PostseasonError::Reconciliation(
                    "archived entrant does not match its selection decision".to_owned(),
                ));
            }
        }
    }
    validate_award_facts(&archive.awards, &facts)?;
    validate_news_items(&archive.news, &archive.facts)?;
    if archive
        .news
        .iter()
        .any(|item| item.season_id != archive.season_id)
    {
        return Err(PostseasonError::Reconciliation(
            "archived news belongs to another season".to_owned(),
        ));
    }
    let record_ids = archive
        .records
        .iter()
        .map(|record| record.record_id.as_str())
        .collect::<BTreeSet<_>>();
    let record_keys = archive
        .records
        .iter()
        .map(|record| (&record.category, record.scope))
        .collect::<BTreeSet<_>>();
    let record_fact_ids = archive
        .records
        .iter()
        .map(|record| record.source_fact_id.as_str())
        .collect::<BTreeSet<_>>();
    if record_ids.len() != archive.records.len()
        || record_keys.len() != archive.records.len()
        || record_fact_ids.len() != archive.records.len()
    {
        return Err(PostseasonError::Reconciliation(
            "archived records duplicate identity, category, or provenance".to_owned(),
        ));
    }
    for record in &archive.records {
        validate_text(&record.record_id, "record ID", 128)?;
        validate_text(&record.category, "record category", 120)?;
        validate_text(&record.era, "record era", 80)?;
        let Some(fact) = facts.get(record.source_fact_id.as_str()) else {
            return Err(PostseasonError::Reconciliation(
                "archived record is missing its fact".to_owned(),
            ));
        };
        if fact.kind != FactKind::Record
            || fact.numeric_value != Some(record.value)
            || fact.subjects != [record.holder.clone()]
            || !fact_summary_supports_record(&fact.summary, &record.category, record.value)
            || record.season_id != archive.season_id
            || record.ruleset_id != archive.ruleset_id
            || record.era != archive.era
        {
            return Err(PostseasonError::Reconciliation(
                "archived record context does not match its fact or season".to_owned(),
            ));
        }
    }
    Ok(())
}

fn fact_summary_supports_record(summary: &str, category: &str, value: i64) -> bool {
    let normalized_summary = summary.to_ascii_lowercase();
    normalized_summary.contains(&category.to_ascii_lowercase())
        && normalized_summary.contains(&value.to_string())
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

#[cfg(test)]
mod record_tests {
    use std::collections::BTreeMap;

    use sim_models::{CoachId, ProgramId, RulesetId, SeasonId};

    use super::{candidate_beats_record, validate_award_facts};
    use crate::{
        AwardKind, AwardResult, ExplanationFactor, FactKind, HistoricalEntity, RecordCandidate,
        RecordEntry, RecordScope, Score, StoredFact,
    };

    fn program(value: u32) -> ProgramId {
        ProgramId::new(format!("prg_{value:08}")).expect("valid program id")
    }

    fn candidate(holder: u32, value: i64) -> RecordCandidate {
        RecordCandidate {
            record_id: "record-national-season-wins".to_owned(),
            category: "season wins".to_owned(),
            scope: RecordScope::National,
            holder: HistoricalEntity::Program(program(holder)),
            value,
            higher_is_better: true,
            source_fact_id: format!("fact-season-wins-{value}"),
        }
    }

    #[test]
    fn stable_two_season_record_keeps_or_replaces_the_right_owner() {
        let prior = RecordEntry {
            record_id: "record-national-season-wins".to_owned(),
            category: "season wins".to_owned(),
            scope: RecordScope::National,
            holder: HistoricalEntity::Program(program(1)),
            value: 31,
            higher_is_better: true,
            source_fact_id: "fact-season-wins-2026".to_owned(),
            season_id: SeasonId::new("ssn_00002026").expect("season id"),
            ruleset_id: RulesetId::new("rul_00000001").expect("ruleset id"),
            era: "generated-modern-2026".to_owned(),
        };
        let lower_year_two = candidate(2, 30);
        let better_year_two = candidate(3, 32);

        assert!(!candidate_beats_record(Some(&prior), &lower_year_two));
        assert!(candidate_beats_record(Some(&prior), &better_year_two));
        assert_eq!(prior.record_id, better_year_two.record_id);
        assert_eq!(
            better_year_two.holder,
            HistoricalEntity::Program(program(3))
        );
    }

    #[test]
    fn same_winner_and_score_can_reconcile_distinct_award_facts() {
        let season_id = SeasonId::new("ssn_00002026").expect("season id");
        let winner = HistoricalEntity::Coach(CoachId::new("coa_00000001").expect("coach id"));
        let supporting_fact_id = "fact-coach-season".to_owned();
        let explanations = vec![
            ExplanationFactor {
                code: "award-vote-score".to_owned(),
                impact: 0,
                summary: "Vote score".to_owned(),
            },
            ExplanationFactor {
                code: "production-efficiency".to_owned(),
                impact: 0,
                summary: "Production and efficiency".to_owned(),
            },
            ExplanationFactor {
                code: "team-defense-context".to_owned(),
                impact: 0,
                summary: "Team and defense context".to_owned(),
            },
        ];
        let vote_score = Score::new(800).expect("vote score");
        let awards =
            ["award-national-coach", "award-conference-coach"].map(|award_id| AwardResult {
                award_id: award_id.to_owned(),
                kind: AwardKind::CoachOfYear,
                place: 1,
                winner: winner.clone(),
                vote_score,
                explanations: explanations.clone(),
                supporting_fact_ids: vec![supporting_fact_id.clone()],
            });
        let expected_summary = format!("{winner:?} won {:?}.", AwardKind::CoachOfYear);
        let facts = [
            StoredFact {
                fact_id: supporting_fact_id,
                season_id: season_id.clone(),
                kind: FactKind::Milestone,
                subjects: vec![winner.clone()],
                numeric_value: Some(800),
                summary: "Coach season evidence".to_owned(),
            },
            StoredFact {
                fact_id: "fact-national-coach-award".to_owned(),
                season_id: season_id.clone(),
                kind: FactKind::Award,
                subjects: vec![winner.clone()],
                numeric_value: Some(800),
                summary: expected_summary.clone(),
            },
            StoredFact {
                fact_id: "fact-conference-coach-award".to_owned(),
                season_id,
                kind: FactKind::Award,
                subjects: vec![winner],
                numeric_value: Some(800),
                summary: expected_summary,
            },
        ];
        let facts_by_id = facts
            .iter()
            .map(|fact| (fact.fact_id.as_str(), fact))
            .collect::<BTreeMap<_, _>>();

        validate_award_facts(&awards, &facts_by_id)
            .expect("distinct awards may share a winner, kind, and score");
    }
}
