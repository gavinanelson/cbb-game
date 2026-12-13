mod balance;
mod evidence;

pub use balance::{
    BASKETBALL_BALANCE_SCHEMA_VERSION, BalanceProfile, BasketballBalanceEvidence,
    run_basketball_balance_evidence, validate_basketball_balance_evidence,
    write_basketball_balance_evidence,
};
pub use evidence::{
    BenchmarkProfile, PERFORMANCE_EVIDENCE_SCHEMA_VERSION, PERFORMANCE_SEED,
    PERFORMANCE_START_SEASON, PerformanceEvidence, run_performance_evidence, validate_evidence,
    write_performance_evidence,
};

use sim_models::{
    DETAILED_GAME_SCHEMA_VERSION, DefensiveSystem, DetailedGameInput, GameId, GameInput,
    GamePlayerInput, GameStrategy, GameTeamInput, OffensiveSystem, PacePreference,
    PlayerAttributes, PlayerId, PlayerPositions, PlayerTendencies, Position, ProgramId, Rating,
    Scale100, SimulateGameRequest, TeamInput,
};

#[must_use]
pub fn reference_game(seed: u64, game_number: u16) -> SimulateGameRequest {
    SimulateGameRequest {
        contract_version: 1,
        request_id: format!("benchmark-{game_number:03}"),
        save_seed: seed.to_string(),
        game: GameInput {
            game_id: format!("benchmark-game-{game_number:03}"),
            season_id: "benchmark-season".to_owned(),
            scheduled_possessions: 72,
            home: TeamInput {
                id: format!("home-{game_number:03}"),
                name: "Reference Home".to_owned(),
                strength: 78,
            },
            away: TeamInput {
                id: format!("away-{game_number:03}"),
                name: "Reference Away".to_owned(),
                strength: 76,
            },
        },
    }
}

#[must_use]
pub fn reference_detailed_game(seed: u64, game_number: u16) -> DetailedGameInput {
    let home_number = u32::from(game_number) * 2 + 1;
    let away_number = home_number + 1;
    DetailedGameInput {
        schema_version: DETAILED_GAME_SCHEMA_VERSION,
        game_id: GameId::new(format!("gam_{:08}", u32::from(game_number) + 1))
            .expect("benchmark game ID"),
        save_seed: seed.to_string(),
        regulation_periods: 2,
        period_seconds: 1_200,
        overtime_seconds: 300,
        shot_clock_seconds: 30,
        home: reference_team(home_number, 76),
        away: reference_team(away_number, 74),
    }
}

fn reference_team(program_number: u32, base: u8) -> GameTeamInput {
    let players = (0..9_u32)
        .map(|index| reference_player(program_number * 100 + index + 1, index, base))
        .collect::<Vec<_>>();
    GameTeamInput {
        rotation: None,
        program_id: ProgramId::new(format!("prg_{program_number:08}"))
            .expect("benchmark program ID"),
        starters: std::array::from_fn(|index| players[index].id.clone()),
        players,
        strategy: GameStrategy {
            pace: PacePreference::Balanced,
            offense: OffensiveSystem::Motion,
            defense: DefensiveSystem::StandardMan,
            three_point_emphasis: scale(50),
            rim_pressure: scale(50),
            defensive_pressure: scale(50),
        },
    }
}

fn reference_player(player_number: u32, roster_index: u32, base: u8) -> GamePlayerInput {
    let rating = Rating::new(base).expect("benchmark rating");
    GamePlayerInput {
        id: PlayerId::new(format!("ply_{player_number:08}")).expect("benchmark player ID"),
        positions: PlayerPositions {
            primary: Position::ALL[roster_index as usize % Position::ALL.len()],
            secondary: Vec::new(),
        },
        attributes: PlayerAttributes {
            finishing: rating,
            midrange: rating,
            three_point: rating,
            free_throw: rating,
            ball_handling: rating,
            passing: rating,
            perimeter_defense: rating,
            interior_defense: rating,
            offensive_rebounding: rating,
            defensive_rebounding: rating,
            speed: rating,
            strength: rating,
            athleticism: rating,
            stamina: rating,
            basketball_iq: rating,
        },
        tendencies: PlayerTendencies {
            usage: scale(50),
            pass_versus_shoot: scale(50),
            rim_frequency: scale(45),
            midrange_frequency: scale(30),
            three_point_frequency: scale(45),
            catch_and_shoot: scale(50),
            pull_up: scale(50),
            drive_frequency: scale(50),
            post_up_frequency: scale(30),
            pick_and_roll_handler: scale(40),
            pick_and_roll_screener: scale(40),
            isolation_frequency: scale(30),
            off_ball_movement: scale(50),
            transition_aggression: scale(50),
            offensive_rebound_aggression: scale(50),
            on_ball_pressure: scale(50),
            help_aggression: scale(50),
            steal_attempts: scale(40),
            block_attempts: scale(40),
            foul_aggression: scale(45),
            rebounding_commitment: scale(60),
            switching_comfort: scale(50),
        },
        initial_fatigue: scale(0),
    }
}

fn scale(value: u8) -> Scale100 {
    Scale100::new(value).expect("benchmark scale")
}
