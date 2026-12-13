//! Frozen opening identities. After creation the saved universe and players own
//! all simulated changes, including transfers, graduation and coaching moves.
use serde::Deserialize;
use sim_models::{
    ArenaId, ArenaIdentity, BasketballModelError, ClassYear, ConferenceId, ConferenceIdentity,
    Player, PlayerId, PlayerIdentity, Position, ProgramId, ProgramIdentity, RNG_VERSION, Rating,
    RivalryId, RivalryIdentity, UNIVERSE_GENERATOR_VERSION, UNIVERSE_SCHEMA_VERSION,
    UniverseSnapshot, WorldModelError, canonical_seed,
};
use std::sync::LazyLock;

pub const RULESET: &str = "rul_20262027";
pub const TEAM_COUNT: usize = 365;
const LEAGUES: [&str; 32] = [
    "A10",
    "ACC",
    "ASUN",
    "America East",
    "American",
    "Big 12",
    "Big East",
    "Big Sky",
    "Big South",
    "Big Ten",
    "Big West",
    "CAA",
    "CUSA",
    "Horizon",
    "Ivy",
    "MAAC",
    "MAC",
    "MEAC",
    "MVC",
    "Mountain West",
    "NEC",
    "OVC",
    "Pac-12",
    "Patriot",
    "SEC",
    "SWAC",
    "SoCon",
    "Southland",
    "Summit",
    "Sun Belt",
    "UAC",
    "WCC",
];

#[derive(Deserialize)]
pub(crate) struct Team {
    pub id: u32,
    name: String,
    display: String,
    league: usize,
    colors: [String; 2],
    arena: String,
    city: String,
    capacity: u32,
    pub coach: [String; 2],
    pub strength: f32,
    pub players: Vec<Athlete>,
}

#[derive(Deserialize)]
pub(crate) struct Athlete {
    pub id: u32,
    first: String,
    last: String,
    jersey: Option<String>,
    pos: String,
    year: u8,
    height: u8,
    weight: u16,
    region: String,
    country: String,
    stats: [f32; 10],
}

pub(crate) static TEAMS: LazyLock<Vec<Team>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../data/division1-2026.json"))
        .expect("validated 2026-27 data")
});

pub fn jersey_number(id: &PlayerId, index: usize) -> String {
    static NUMBERS: LazyLock<std::collections::BTreeMap<u32, &'static str>> = LazyLock::new(|| {
        TEAMS
            .iter()
            .flat_map(|t| &t.players)
            .filter_map(|p| Some((p.id, p.jersey.as_deref()?)))
            .collect()
    });
    id.as_str()
        .strip_prefix("ply_e")
        .and_then(|s| s.parse::<u32>().ok())
        .and_then(|id| NUMBERS.get(&id))
        .map_or_else(
            || format!("{:02}", (index + 1) % 100),
            |number| number.to_string(),
        )
}

pub(crate) fn universe(seed: u64) -> Result<UniverseSnapshot, WorldModelError> {
    let mut conferences = Vec::new();
    for (i, name) in LEAGUES.iter().enumerate() {
        conferences.push(ConferenceIdentity {
            id: ConferenceId::new(format!("cnf_2026{:04}", i + 1))?,
            display_name: name.to_string(),
            short_name: name.to_string(),
        });
    }
    let mut programs = Vec::new();
    let mut arenas = Vec::new();
    for team in TEAMS.iter() {
        let arena_id = ArenaId::new(format!("arn_{:08}", team.id))?;
        arenas.push(ArenaIdentity {
            id: arena_id.clone(),
            display_name: team.arena.clone(),
            location_name: team.city.clone(),
            capacity: team.capacity,
        });
        programs.push(ProgramIdentity {
            id: ProgramId::new(format!("prg_{:08}", team.id))?,
            display_name: team.display.clone(),
            location_name: team.name.clone(),
            short_name: team.name.clone(),
            conference_id: conferences[team.league - 1].id.clone(),
            arena_id,
            primary_color: team.colors[0].clone(),
            secondary_color: team.colors[1].clone(),
        });
    }
    let mut rivalries = Vec::new();
    for (left, right) in [
        (2, 333),
        (150, 153),
        (127, 130),
        (84, 2509),
        (2305, 2306),
        (26, 30),
        (12, 9),
        (145, 344),
        (245, 251),
        (96, 97),
        (2132, 2752),
        (57, 52),
        (130, 194),
        (201, 197),
        (2250, 2608),
        (46, 183),
    ] {
        let find = |id| {
            programs
                .iter()
                .find(|p| p.id.as_str() == format!("prg_{id:08}"))
                .expect("rival program")
        };
        let (a, b) = (find(left), find(right));
        rivalries.push(RivalryIdentity {
            id: RivalryId::new(format!("rvl_{:08}", rivalries.len() + 1))?,
            display_name: format!("{} vs. {}", a.short_name, b.short_name),
            program_ids: [a.id.clone(), b.id.clone()],
        });
    }
    let universe = UniverseSnapshot {
        schema_version: UNIVERSE_SCHEMA_VERSION,
        generator_version: UNIVERSE_GENERATOR_VERSION.to_owned(),
        rng_version: RNG_VERSION.to_owned(),
        generator_seed: canonical_seed(seed),
        programs,
        arenas,
        conferences,
        rivalries,
    }
    .canonicalize();
    universe.validate()?;
    Ok(universe)
}

impl Athlete {
    pub fn position(&self) -> Position {
        match self.pos.as_str() {
            "PG" => Position::PointGuard,
            "SG" => Position::ShootingGuard,
            "SF" => Position::SmallForward,
            "PF" => Position::PowerForward,
            "C" => Position::Center,
            _ => unreachable!("validated roster position"),
        }
    }

    pub fn apply(&self, player: &mut Player, strength: f32) -> Result<(), BasketballModelError> {
        player.identity = PlayerIdentity {
            first_name: self.first.clone(),
            last_name: self.last.clone(),
            home_region: self.region.clone(),
            country: self.country.clone(),
        };
        let m = &mut player.measurements;
        m.wingspan_inches = self.height + (m.wingspan_inches - m.height_inches);
        m.height_inches = self.height;
        if self.weight != 0 {
            m.weight_pounds = self.weight;
        }
        player.eligibility.class_year = match self.year {
            1 => ClassYear::Freshman,
            2 => ClassYear::Sophomore,
            3 => ClassYear::Junior,
            _ => ClassYear::Senior,
        };
        player.eligibility.seasons_played = self.year - 1;
        player.eligibility.remaining_seasons = 5 - self.year;

        // Estimate ability from role, opponent-adjusted team margin and per-game
        // production. Shrink shooting percentages towards league baselines for
        // small samples. No real scores enter the simulated standings.
        let [
            minutes,
            points,
            assists,
            rebounds,
            steals,
            blocks,
            threes,
            attempts,
            ft,
            fta,
        ] = self.stats;
        let base = 48.0 + minutes.min(34.0) * 0.65 + points.min(22.0) * 0.45 + strength * 0.48;
        let rating = |extra: f32| Rating::new((base + extra).round().clamp(25.0, 99.0) as u8);
        let guard = matches!(
            self.position(),
            Position::PointGuard | Position::ShootingGuard
        );
        let size = f32::from(self.height) - 78.0;
        let a = &mut player.attributes;
        a.finishing = rating(size * 0.8 + points * 0.3)?;
        a.midrange = rating(points * 0.3)?;
        a.three_point = rating(
            ((threes + 6.6) / (attempts + 20.0) - 0.33) * 90.0 + attempts.min(55.0) * 0.2 - 5.0,
        )?;
        a.free_throw = rating(((ft + 14.0) / (fta + 20.0) - 0.70) * 80.0)?;
        a.ball_handling = rating(if guard { assists * 2.0 + 3.0 } else { -size })?;
        a.passing = rating(assists * 3.0 - 4.0)?;
        a.perimeter_defense = rating(steals * 5.0 - size)?;
        a.interior_defense = rating(blocks * 6.0 + size * 1.4)?;
        a.offensive_rebounding = rating(rebounds * 1.6 + size - 6.0)?;
        a.defensive_rebounding = rating(rebounds * 1.8 + size - 6.0)?;
        a.speed = rating(-size * 1.4)?;
        a.strength = rating((f32::from(m.weight_pounds) - 205.0) * 0.18)?;
        a.athleticism = rating(steals + blocks)?;
        a.stamina = rating(minutes * 0.4)?;
        a.basketball_iq = rating(f32::from(self.year) + assists)?;
        Ok(())
    }
}
