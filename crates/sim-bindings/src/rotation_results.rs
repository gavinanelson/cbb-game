//! Compute on demand from the same verified, finalized games as the box score.
//! Do not persist a second set of totals that can get out of sync on relaunch.
use std::collections::BTreeMap;

use serde::Serialize;
use sim_models::{GameEventKind, GameStatus, PlayerId, ProgramId, SeasonSnapshot};
use sim_world::{DetailedGameRecord, PersistenceError, SaveStore};

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SeasonLineup {
    player_ids: Vec<PlayerId>,
    seconds: u32,
    offense: u32,
    defense: u32,
    points_for: u32,
    points_against: u32,
    turnovers: u32,
}

type Totals = BTreeMap<[PlayerId; 5], SeasonLineup>;

fn add_game(totals: &mut Totals, program: &ProgramId, record: &DetailedGameRecord) {
    for lineup in record
        .analytics
        .lineup_statistics
        .iter()
        .filter(|row| &row.team_id == program)
    {
        let mut ids = lineup.player_ids.clone();
        ids.sort_unstable();
        let row = totals.entry(ids).or_default();
        row.seconds += lineup.seconds;
        row.offense += u32::from(lineup.offensive_possessions);
        row.defense += u32::from(lineup.defensive_possessions);
        row.points_for += u32::from(lineup.points_for);
        row.points_against += u32::from(lineup.points_against);
    }
    // Turnovers belong to the offense at possession start, not to the
    // players in the next substitution window.
    let mut active = None;
    for event in &record.result.events {
        match &event.kind {
            GameEventKind::PossessionStarted {
                offense_id,
                offense_lineup,
                ..
            } => {
                active = (offense_id == program).then_some(offense_lineup);
            }
            GameEventKind::Turnover { team_id, .. } if team_id == program => {
                if let Some(ids) = active {
                    let mut key = ids.clone();
                    key.sort_unstable();
                    if let Some(row) = totals.get_mut(&key) {
                        row.turnovers += 1;
                    }
                }
            }
            _ => {}
        }
    }
}

pub(crate) fn season_lineups(
    store: &SaveStore,
    season: &SeasonSnapshot,
    program: &ProgramId,
) -> Result<Vec<SeasonLineup>, PersistenceError> {
    let mut totals = Totals::new();
    for game in season.schedule.games.iter().filter(|game| {
        game.status == GameStatus::Final
            && (&game.home_program_id == program || &game.away_program_id == program)
    }) {
        if let Some(record) = store.load_detailed_game(game.id.as_str())? {
            add_game(&mut totals, program, &record);
        }
    }
    Ok(totals
        .into_iter()
        .map(|(ids, mut row)| {
            row.player_ids = ids.into();
            row
        })
        .collect())
}
