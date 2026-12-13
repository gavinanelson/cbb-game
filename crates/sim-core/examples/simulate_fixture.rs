use sim_models::SimulateGameRequest;

fn main() {
    let request: SimulateGameRequest = serde_json::from_str(include_str!(
        "../../../packages/contracts/fixtures/simulate-game-request.v1.json"
    ))
    .expect("shared request fixture should deserialize");
    let result = sim_core::simulate_game(&request).expect("fixture should simulate");
    println!(
        "{}",
        serde_json::to_string_pretty(&result).expect("result should serialize")
    );
}
