use std::path::PathBuf;

use sim_soak::{CareersSoakConfig, run_careers_soak};

fn main() {
    if let Err(error) = execute() {
        eprintln!("sim-careers-soak failed: {error}");
        std::process::exit(1);
    }
}

fn execute() -> Result<(), Box<dyn std::error::Error>> {
    let mut config = CareersSoakConfig::default();
    let mut output = PathBuf::from("artifacts/verification/careers-balance.json");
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
                    "Usage: sim-careers-soak [--seed N] [--start-season YEAR] \
                     [--seasons N] [--output FILE]"
                );
                return Ok(());
            }
            unknown => return Err(format!("unknown argument: {unknown}").into()),
        }
        index += 1;
    }
    let report = run_careers_soak(config)?;
    let path = report.write_to(&output)?;
    println!(
        "careers soak: passed={}; programs={}; players/run={}; seasons={}; \
         authority-runs={}; digest={}; report={}",
        report.passed(),
        report.config.programs,
        report.config.players_per_run,
        report.config.seasons,
        report.measurements.authority_runs,
        report.primary_digest,
        path.display()
    );
    if !report.passed() {
        std::process::exit(2);
    }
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
