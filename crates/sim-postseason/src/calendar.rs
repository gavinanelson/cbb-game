//! Calendar offsets use the 2026–27 ruleset's Nov. 1 = day 160 anchor.
use crate::{BracketGame, PostseasonBracket, Region, SlotSource, TournamentRound};
use sim_models::ConferenceId;

/// Each pod plays on Thursday/Saturday or Friday/Sunday. A pod that receives
/// an opening-round winner must leave the winner a full day off. The 12
/// opening games occupy different pods (seed lines 11, 12, 15 and 16).
pub fn national_game_day(bracket: &PostseasonBracket, game: &BracketGame) -> u16 {
    use TournamentRound::*;
    let late_region = u16::from(matches!(game.region, Some(Region::Midwest | Region::South)));
    match game.round {
        FirstFour => 295 + (game.ordinal - 1) % 2,
        RoundOf64 | RoundOf32 => {
            let pod = if game.round == RoundOf64 {
                game.ordinal.div_ceil(2)
            } else {
                game.ordinal
            };
            let base = if game.round == RoundOf64 { 297 } else { 299 };
            let mut direct_pods = 0;
            for region in Region::ALL {
                for ordinal in 1..=4 {
                    let qualifier = bracket
                        .games
                        .iter()
                        .filter(|g| {
                            g.round == RoundOf64
                                && g.region == Some(region)
                                && g.ordinal.div_ceil(2) == ordinal
                        })
                        .flat_map(|g| &g.sources)
                        .find_map(|source| match source {
                            SlotSource::Winner(id) => {
                                bracket.games.iter().find(|g| &g.game_id == id)
                            }
                            SlotSource::Team(_) => None,
                        });
                    if Some(region) == game.region && ordinal == pod {
                        return base + qualifier.map_or(direct_pods % 2, |g| (g.ordinal - 1) % 2);
                    }
                    direct_pods += u16::from(qualifier.is_none());
                }
            }
            base
        }
        Sweet16 => 304 + late_region,
        Elite8 => 306 + late_region,
        FinalFour => 313,
        Championship => 315,
    }
}

/// Unlike the national tournament, conferences finish on different dates.
/// A round is one day in the default schedule. Split-site tournaments have
/// longer gaps before the championship weekend.
pub fn conference_game_day(id: &ConferenceId, game: &BracketGame) -> u16 {
    use TournamentRound::*;
    let days_before_final = match game.round {
        FirstFour => 6,
        RoundOf64 => 5,
        RoundOf32 => 4,
        Sweet16 => 3,
        Elite8 => 2,
        FinalFour => 1,
        Championship => 0,
    };
    match id.as_str() {
        "cnf_20260004" => [292, 289, 286][days_before_final],
        "cnf_20260014" => [288, 287, 286, 283, 280][days_before_final],
        "cnf_20260024" => [289, 286, 283, 281][days_before_final],
        "cnf_20260003" | "cnf_20260009" | "cnf_20260019" | "cnf_20260029" => {
            286 - days_before_final as u16
        }
        "cnf_20260027" | "cnf_20260030" => 287 - days_before_final as u16,
        "cnf_20260012" | "cnf_20260016" | "cnf_20260021" | "cnf_20260032" => {
            288 - days_before_final as u16
        }
        "cnf_20260008" | "cnf_20260028" => 289 - days_before_final as u16,
        "cnf_20260022" => 285 - days_before_final as u16,
        "cnf_20260001" | "cnf_20260005" | "cnf_20260010" | "cnf_20260015" | "cnf_20260025" => {
            293 - days_before_final as u16
        }
        _ => 292 - days_before_final as u16,
    }
}
