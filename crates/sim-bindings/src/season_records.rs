use sim_models::{ProgramId, SeasonId};
use sim_postseason::{
    ArchivedGameResult, FactKind, HistoricalEntity, ProgramSeasonAggregate, RecordCandidate,
    RecordScope, StoredFact,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SeasonRecords {
    pub candidates: Vec<RecordCandidate>,
    pub facts: Vec<StoredFact>,
}

pub(crate) fn build_season_records(
    games: &[ArchivedGameResult],
    aggregates: &[ProgramSeasonAggregate],
    season_id: &SeasonId,
    season_year: u16,
) -> Option<SeasonRecords> {
    let wins = aggregates.iter().max_by(|left, right| {
        left.wins
            .cmp(&right.wins)
            .then_with(|| right.program_id.cmp(&left.program_id))
    })?;
    let scoring = aggregates.iter().max_by(|left, right| {
        left.points_for
            .cmp(&right.points_for)
            .then_with(|| right.program_id.cmp(&left.program_id))
    })?;
    let defense = aggregates.iter().min_by(|left, right| {
        left.points_against
            .cmp(&right.points_against)
            .then_with(|| left.program_id.cmp(&right.program_id))
    })?;
    let margin = aggregates.iter().max_by(|left, right| {
        scoring_margin(left)
            .cmp(&scoring_margin(right))
            .then_with(|| right.program_id.cmp(&left.program_id))
    })?;
    let single_game_points = games
        .iter()
        .flat_map(|game| {
            [
                (&game.home_program_id, i64::from(game.home_score)),
                (&game.away_program_id, i64::from(game.away_score)),
            ]
        })
        .max_by(|left, right| left.1.cmp(&right.1).then_with(|| right.0.cmp(left.0)))?;
    let single_game_margin = games
        .iter()
        .map(|game| {
            if game.home_score > game.away_score {
                (
                    &game.home_program_id,
                    i64::from(game.home_score - game.away_score),
                )
            } else {
                (
                    &game.away_program_id,
                    i64::from(game.away_score - game.home_score),
                )
            }
        })
        .max_by(|left, right| left.1.cmp(&right.1).then_with(|| right.0.cmp(left.0)))?;

    let definitions = [
        RecordDefinition {
            record_id: "record-national-season-wins",
            category: "season wins",
            scope: RecordScope::National,
            holder: &wins.program_id,
            value: i64::from(wins.wins),
            higher_is_better: true,
        },
        RecordDefinition {
            record_id: "record-national-season-points-for",
            category: "season points scored",
            scope: RecordScope::Season,
            holder: &scoring.program_id,
            value: i64::from(scoring.points_for),
            higher_is_better: true,
        },
        RecordDefinition {
            record_id: "record-national-season-points-against",
            category: "season points allowed",
            scope: RecordScope::Season,
            holder: &defense.program_id,
            value: i64::from(defense.points_against),
            higher_is_better: false,
        },
        RecordDefinition {
            record_id: "record-national-season-scoring-margin",
            category: "season scoring margin",
            scope: RecordScope::Season,
            holder: &margin.program_id,
            value: scoring_margin(margin),
            higher_is_better: true,
        },
        RecordDefinition {
            record_id: "record-national-single-game-points",
            category: "single-game points scored",
            scope: RecordScope::SingleGame,
            holder: single_game_points.0,
            value: single_game_points.1,
            higher_is_better: true,
        },
        RecordDefinition {
            record_id: "record-national-single-game-margin",
            category: "single-game victory margin",
            scope: RecordScope::SingleGame,
            holder: single_game_margin.0,
            value: single_game_margin.1,
            higher_is_better: true,
        },
    ];

    let mut facts = Vec::with_capacity(definitions.len());
    let mut candidates = Vec::with_capacity(definitions.len());
    for definition in definitions {
        let fact_id = format!("fact-{}-{season_year}", definition.record_id);
        facts.push(StoredFact {
            fact_id: fact_id.clone(),
            season_id: season_id.clone(),
            kind: FactKind::Record,
            subjects: vec![HistoricalEntity::Program(definition.holder.clone())],
            numeric_value: Some(definition.value),
            summary: format!(
                "{} set the {} record at {} in {}.",
                definition.holder, definition.category, definition.value, season_year
            ),
        });
        candidates.push(RecordCandidate {
            record_id: definition.record_id.to_owned(),
            category: definition.category.to_owned(),
            scope: definition.scope,
            holder: HistoricalEntity::Program(definition.holder.clone()),
            value: definition.value,
            higher_is_better: definition.higher_is_better,
            source_fact_id: fact_id,
        });
    }
    Some(SeasonRecords { candidates, facts })
}

struct RecordDefinition<'a> {
    record_id: &'static str,
    category: &'static str,
    scope: RecordScope,
    holder: &'a ProgramId,
    value: i64,
    higher_is_better: bool,
}

fn scoring_margin(aggregate: &ProgramSeasonAggregate) -> i64 {
    i64::from(aggregate.points_for) - i64::from(aggregate.points_against)
}

#[cfg(test)]
mod tests {
    use sim_models::{GameId, ProgramId, SeasonId};
    use sim_postseason::{ArchivedGameResult, ProgramSeasonAggregate, RecordScope};

    use super::build_season_records;

    fn program(value: u32) -> ProgramId {
        ProgramId::new(format!("prg_{value:08}")).expect("program ID")
    }

    #[test]
    fn record_book_uses_stable_categories_and_deterministic_ties() {
        let season_id = SeasonId::new("ssn_00002026").expect("season ID");
        let games = vec![ArchivedGameResult {
            game_id: GameId::new("gam_00000001").expect("game ID"),
            home_program_id: program(1),
            away_program_id: program(2),
            home_score: 91,
            away_score: 70,
            source_fact_id: "fact-game-1".to_owned(),
        }];
        let aggregates = vec![
            ProgramSeasonAggregate {
                program_id: program(1),
                wins: 1,
                losses: 0,
                points_for: 91,
                points_against: 70,
            },
            ProgramSeasonAggregate {
                program_id: program(2),
                wins: 0,
                losses: 1,
                points_for: 70,
                points_against: 91,
            },
        ];
        let records =
            build_season_records(&games, &aggregates, &season_id, 2026).expect("season records");

        assert_eq!(records.candidates.len(), 6);
        assert_eq!(records.facts.len(), records.candidates.len());
        assert!(
            records
                .candidates
                .iter()
                .any(|record| record.scope == RecordScope::SingleGame && record.value == 91)
        );
        assert!(records.candidates.iter().all(|candidate| {
            records.facts.iter().any(|fact| {
                fact.fact_id == candidate.source_fact_id
                    && fact.numeric_value == Some(candidate.value)
                    && fact.summary.contains(&candidate.category)
            })
        }));
    }
}
