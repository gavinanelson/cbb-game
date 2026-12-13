use std::path::PathBuf;

use sim_soak::{SoakConfig, run_soak};

fn main() {
    if let Err(error) = execute() {
        eprintln!("sim-soak failed: {error}");
        std::process::exit(1);
    }
}

fn execute() -> Result<(), Box<dyn std::error::Error>> {
    let mut config = SoakConfig::smoke();
    let mut output = PathBuf::from("artifacts/sim-soak");
    let arguments = std::env::args().skip(1).collect::<Vec<_>>();
    let mut index = 0;
    while index < arguments.len() {
        match arguments[index].as_str() {
            "--full" => config = SoakConfig::nightly(),
            "--years" => {
                index += 1;
                config.years = argument(&arguments, index, "--years")?.parse()?;
            }
            "--seed" => {
                index += 1;
                config.seed = argument(&arguments, index, "--seed")?.parse()?;
            }
            "--start-season" => {
                index += 1;
                config.start_season = argument(&arguments, index, "--start-season")?.parse()?;
            }
            "--output" => {
                index += 1;
                output = PathBuf::from(argument(&arguments, index, "--output")?);
            }
            "--help" | "-h" => {
                println!(
                    "Usage: sim-soak [--full] [--years N] [--seed N] \
                     [--start-season YEAR] [--output DIRECTORY]"
                );
                return Ok(());
            }
            unknown => return Err(format!("unknown argument: {unknown}").into()),
        }
        index += 1;
    }

    let report = run_soak(config, &output, |progress| {
        eprintln!(
            "season {}: {:?} ({}/{})",
            progress.season_year, progress.stage, progress.completed_years, progress.total_years
        );
    })?;
    let paths = report.write_to(&output)?;
    println!(
        "claim checks: {}; failed: {}; digest: {}; reports: {}, {}",
        report.checks.len(),
        report.has_failed_checks(),
        report.deterministic_simulation_digest,
        paths[0].display(),
        paths[1].display()
    );
    if report.has_failed_checks() {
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
