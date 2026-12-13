mod analytics;
mod detailed;
mod live;
mod workload;

use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha8Rng;
use sim_models::{
    CONTRACT_VERSION, ModelError, SIMULATION_VERSION, SimulateGameRequest, SimulateGameResult,
    TeamBoxScore,
};
use thiserror::Error;

pub use analytics::{
    AnalyticsError, build_postgame_analytics, filter_shot_chart, postgame_analytics_digest,
    verify_postgame_analytics_digest,
};
pub use detailed::{
    DetailedSimulationError, detailed_game_digest, reconcile_detailed_game, simulate_detailed_game,
    simulate_detailed_game_with_commands, verify_detailed_game_digest,
};
pub use live::{
    LiveGameError, LiveGameSession, active_live_teams, live_snapshot_digest,
    verify_live_snapshot_digest,
};

const MAX_OVERTIME_PERIODS: u8 = 12;

#[derive(Debug, Error)]
pub enum SimulationError {
    #[error(transparent)]
    InvalidInput(#[from] ModelError),
    #[error("could not serialize authoritative result: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("game remained tied after the overtime safety limit")]
    OvertimeLimit,
}

pub fn simulate_game(request: &SimulateGameRequest) -> Result<SimulateGameResult, SimulationError> {
    let save_seed = request.validate()?;
    let mut rng = ChaCha8Rng::from_seed(game_seed(request, save_seed));
    let mut home = TeamBoxScore::empty(request.game.home.id.clone());
    let mut away = TeamBoxScore::empty(request.game.away.id.clone());

    for _ in 0..request.game.scheduled_possessions {
        simulate_possession(&mut rng, request.game.home.strength, &mut home);
        simulate_possession(&mut rng, request.game.away.strength, &mut away);
    }

    let mut overtime_periods = 0;
    while home.points == away.points {
        overtime_periods += 1;
        if overtime_periods > MAX_OVERTIME_PERIODS {
            return Err(SimulationError::OvertimeLimit);
        }
        for _ in 0..5 {
            simulate_possession(&mut rng, request.game.home.strength, &mut home);
            simulate_possession(&mut rng, request.game.away.strength, &mut away);
        }
    }

    let mut result = SimulateGameResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.request_id.clone(),
        simulation_version: SIMULATION_VERSION.to_owned(),
        game_id: request.game.game_id.clone(),
        home,
        away,
        overtime_periods,
        checksum: String::new(),
    };
    result.checksum = authoritative_digest(&result)?;
    result.validate()?;
    Ok(result)
}

fn game_seed(request: &SimulateGameRequest, save_seed: u64) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/game-seed/v1");
    hash_seed_component(&mut hasher, b"save-seed-u64-le", &save_seed.to_le_bytes());
    hash_seed_component(
        &mut hasher,
        b"season-id-utf8",
        request.game.season_id.as_bytes(),
    );
    hash_seed_component(
        &mut hasher,
        b"game-id-utf8",
        request.game.game_id.as_bytes(),
    );
    hash_seed_component(
        &mut hasher,
        b"simulation-version-utf8",
        SIMULATION_VERSION.as_bytes(),
    );
    *hasher.finalize().as_bytes()
}

fn hash_seed_component(hasher: &mut blake3::Hasher, label: &[u8], value: &[u8]) {
    hasher.update(&(label.len() as u64).to_le_bytes());
    hasher.update(label);
    hasher.update(&(value.len() as u64).to_le_bytes());
    hasher.update(value);
}

fn simulate_possession(rng: &mut ChaCha8Rng, strength: u8, line: &mut TeamBoxScore) {
    line.possessions += 1;

    let strength_delta = f64::from(strength) - 50.0;
    let turnover_probability = (0.165 - strength_delta * 0.001).clamp(0.085, 0.22);
    if rng.random_bool(turnover_probability) {
        line.turnovers += 1;
        return;
    }

    line.field_goals_attempted += 1;
    let is_three = rng.random_bool(0.38);
    let make_probability = if is_three {
        (0.345 + strength_delta * 0.0022).clamp(0.25, 0.48)
    } else {
        (0.505 + strength_delta * 0.0026).clamp(0.38, 0.66)
    };

    if rng.random_bool(make_probability) {
        line.field_goals_made += 1;
        if is_three {
            line.three_pointers_made += 1;
            line.points += 3;
        } else {
            line.points += 2;
        }
        return;
    }

    let shooting_foul_probability = (0.095 + strength_delta * 0.0005).clamp(0.07, 0.13);
    if rng.random_bool(shooting_foul_probability) {
        let attempts = if is_three { 3 } else { 2 };
        let free_throw_probability = (0.69 + strength_delta * 0.002).clamp(0.58, 0.88);
        for _ in 0..attempts {
            if rng.random_bool(free_throw_probability) {
                line.points += 1;
            }
        }
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthoritativeGameDigest<'a> {
    contract_version: u16,
    simulation_version: &'a str,
    game_id: &'a str,
    home: &'a TeamBoxScore,
    away: &'a TeamBoxScore,
    overtime_periods: u8,
}

pub fn authoritative_digest(result: &SimulateGameResult) -> Result<String, serde_json::Error> {
    let canonical = AuthoritativeGameDigest {
        contract_version: result.contract_version,
        simulation_version: &result.simulation_version,
        game_id: &result.game_id,
        home: &result.home,
        away: &result.away,
        overtime_periods: result.overtime_periods,
    };
    let bytes = serde_json::to_vec(&canonical)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

pub fn verify_authoritative_digest(result: &SimulateGameResult) -> bool {
    authoritative_digest(result).is_ok_and(|digest| digest == result.checksum)
}

#[cfg(test)]
mod tests {
    use sim_models::{GameInput, SimulateGameRequest, SimulateGameResult, TeamInput};

    use super::{game_seed, simulate_game, verify_authoritative_digest};

    fn request(seed: &str) -> SimulateGameRequest {
        SimulateGameRequest {
            contract_version: 1,
            request_id: "determinism-test".to_owned(),
            save_seed: seed.to_owned(),
            game: GameInput {
                game_id: "game-001".to_owned(),
                season_id: "2026".to_owned(),
                scheduled_possessions: 72,
                home: TeamInput {
                    id: "home".to_owned(),
                    name: "Home".to_owned(),
                    strength: 82,
                },
                away: TeamInput {
                    id: "away".to_owned(),
                    name: "Away".to_owned(),
                    strength: 78,
                },
            },
        }
    }

    #[test]
    fn same_inputs_produce_byte_equivalent_results() {
        let first = simulate_game(&request("12345")).expect("first simulation");
        let second = simulate_game(&request("12345")).expect("second simulation");

        assert_eq!(first, second);
        assert_eq!(
            serde_json::to_vec(&first).expect("first JSON"),
            serde_json::to_vec(&second).expect("second JSON")
        );
        assert!(verify_authoritative_digest(&first));
    }

    #[test]
    fn isolated_seed_changes_the_authoritative_stream() {
        let first = simulate_game(&request("12345")).expect("first simulation");
        let second = simulate_game(&request("12346")).expect("second simulation");

        assert_ne!(first.checksum, second.checksum);
    }

    #[test]
    fn resolves_overtime_without_rerolling_the_regulation_result() {
        let result = simulate_game(&request("99")).expect("simulation should complete");

        assert_ne!(result.home.points, result.away.points);
        assert_eq!(
            result.home.possessions, result.away.possessions,
            "both teams receive the same number of possessions"
        );
    }

    #[test]
    fn domain_separated_seed_tuple_has_a_golden_vector() {
        let request = request("12345");
        let seed = game_seed(&request, 12_345);

        assert_eq!(
            blake3::Hash::from_bytes(seed).to_hex().as_str(),
            "abe49fce31ed4a13fc9969f3bebbe6184f1b0991670773a1116ca008692f5eb5"
        );
    }

    #[test]
    fn authoritative_digest_excludes_request_correlation() {
        let first = simulate_game(&request("12345")).expect("simulation");
        let mut second = first.clone();
        second.request_id = "another-request".to_owned();

        assert!(verify_authoritative_digest(&second));
        assert_eq!(first.checksum, second.checksum);
        assert_eq!(
            first.checksum,
            "c84e093c6fe24dcd646a565da8fb5b215f7013816c1ea08fe9907ca01fd57389"
        );
    }

    #[test]
    fn shared_fixture_is_the_golden_authoritative_result() {
        let request: SimulateGameRequest = serde_json::from_str(include_str!(
            "../../../packages/contracts/fixtures/simulate-game-request.v1.json"
        ))
        .expect("request fixture");
        let expected: SimulateGameResult = serde_json::from_str(include_str!(
            "../../../packages/contracts/fixtures/simulate-game-result.v1.json"
        ))
        .expect("result fixture");

        let actual = simulate_game(&request).expect("fixture simulation");
        assert_eq!(actual, expected);
        assert!(verify_authoritative_digest(&expected));
    }
}
