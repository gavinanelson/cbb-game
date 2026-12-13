use std::path::PathBuf;

use sim_soak::{ProductionStrategySoakConfig, run_production_strategy_soak};

fn main() {
    if let Err(error) = execute() {
        eprintln!("sim-strategy-soak failed: {error}");
        std::process::exit(1);
    }
}

fn execute() -> Result<(), Box<dyn std::error::Error>> {
    let mut config = ProductionStrategySoakConfig::default();
    let mut output = PathBuf::from("artifacts/verification/m12-production-strategy-soak.json");
    let arguments = std::env::args().skip(1).collect::<Vec<_>>();
    let mut index = 0;
    while index < arguments.len() {
        match arguments[index].as_str() {
            "--seed" => {
                index += 1;
                config.seed = argument(&arguments, index, "--seed")?.parse()?;
            }
            "--start-season" => {
                index += 1;
                config.start_season = argument(&arguments, index, "--start-season")?.parse()?;
            }
            "--seasons" => {
                index += 1;
                config.seasons = argument(&arguments, index, "--seasons")?.parse()?;
            }
            "--output" => {
                index += 1;
                output = PathBuf::from(argument(&arguments, index, "--output")?);
            }
            "--help" | "-h" => {
                println!(
                    "Usage: sim-strategy-soak [--seed N] [--start-season YEAR] \
                     [--seasons 10..20] [--output FILE]"
                );
                return Ok(());
            }
            unknown => return Err(format!("unknown argument: {unknown}").into()),
        }
        index += 1;
    }
    let report = run_production_strategy_soak(config)?;
    let path = report.write_to(&output)?;
    println!(
        "M12 production strategy observations: programs={}; seasons={}; champions={}; strategies={}; exploit_candidates={}; digest={}; report={}",
        report.config.programs,
        report.config.seasons,
        report.champions.len(),
        report.strategies.len(),
        report.exploit_candidates.len(),
        report.primary_digest,
        path.display()
    );
    Ok(())
}

fn argument<'a>(
    arguments: &'a [String],
    index: usize,
    name: &str,
) -> Result<&'a str, Box<dyn std::error::Error>> {
    arguments
        .get(index)
        .map(String::as_str)
        .ok_or_else(|| format!("{name} requires a value").into())
}
