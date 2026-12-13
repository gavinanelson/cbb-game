//! 2026–27 conference tournament formats. Each entry gives the number of
//! teams still alive before each round, including teams with byes. This
//! describes stepped brackets that cannot be represented by padding to 16.
use crate::{ConferenceId, ConferenceTournamentFormat, ProgramId};

#[must_use]
pub fn division_one_rounds(id: &ConferenceId) -> Option<&'static [u16]> {
    Some(match id.as_str() {
        "cnf_20260001" => &[14, 12, 8, 4, 2],          // Atlantic 10
        "cnf_20260002" => &[15, 12, 8, 4, 2],          // ACC
        "cnf_20260003" | "cnf_20260004" => &[8, 4, 2], // ASUN, America East
        "cnf_20260005" => &[10, 8, 6, 4, 2],           // American
        "cnf_20260006" | "cnf_20260025" => &[16, 12, 8, 4, 2], // Big 12, SEC
        "cnf_20260007" | "cnf_20260008" => &[11, 8, 4, 2], // Big East, Big Sky
        "cnf_20260009" => &[9, 8, 4, 2],               // Big South
        "cnf_20260010" => &[18, 16, 12, 8, 4, 2],      // Big Ten
        "cnf_20260011" => &[8, 6, 4, 2],               // Big West
        "cnf_20260012" => &[13, 12, 8, 4, 2],          // CAA
        "cnf_20260013" => &[10, 8, 4, 2],              // CUSA
        "cnf_20260014" => &[11, 10, 5, 4, 2],          // Horizon
        "cnf_20260015" => &[4, 2],                     // Ivy
        "cnf_20260016" => &[10, 8, 4, 2],              // Metro
        "cnf_20260017" | "cnf_20260018" => &[8, 4, 2], // MAC, MEAC
        "cnf_20260019" => &[11, 8, 4, 2],              // MVC
        "cnf_20260020" => &[10, 8, 4, 2],              // Mountain West
        "cnf_20260021" => &[8, 4, 2],                  // NEC
        "cnf_20260022" => &[8, 6, 4, 2],               // OVC
        "cnf_20260023" => &[9, 8, 4, 2],               // Pac-12
        "cnf_20260024" => &[10, 8, 4, 2],              // Patriot
        "cnf_20260026" => &[12, 8, 4, 2],              // SWAC
        "cnf_20260027" => &[11, 8, 4, 2],              // SoCon
        "cnf_20260028" => &[8, 6, 4, 2],               // Southland
        "cnf_20260029" => &[8, 4, 2],                  // Summit
        "cnf_20260030" => &[14, 12, 10, 8, 6, 4, 2],   // Sun Belt
        "cnf_20260031" => &[9, 8, 4, 2],               // UAC
        "cnf_20260032" => &[10, 8, 6, 4, 2],           // WCC
        _ => return None,
    })
}

#[must_use]
pub fn division_one_tournament(id: &ConferenceId, members: u16) -> ConferenceTournamentFormat {
    let rounds = division_one_rounds(id).unwrap_or_default();
    let field_size = rounds.first().copied().unwrap_or(members);
    let byes = |remaining: &[u16]| match remaining {
        [before, after, ..] => 2 * after - before,
        _ => 0,
    };
    let bye_count = byes(rounds);
    ConferenceTournamentFormat {
        field_size,
        single_elimination: true,
        bye_count,
        double_bye_count: byes(rounds.get(1..).unwrap_or_default()).min(bye_count),
        neutral_site: !matches!(
            id.as_str(),
            "cnf_20260004" | "cnf_20260021" | "cnf_20260024"
        ),
        automatic_bid: true,
    }
}

#[must_use]
pub fn conference_eligible(id: &ConferenceId, program: &ProgramId, season: u16) -> bool {
    // Detroit Mercy's 2027 Horizon League APR restriction.
    !(season == 2026 && id.as_str() == "cnf_20260014" && program.as_str() == "prg_00002174")
}
