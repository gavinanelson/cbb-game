use std::path::PathBuf;

use sim_soak::{FinancialSoakConfig, run_financial_soak};

fn main() {
    if let Err(error) = execute() {
        eprintln!("sim-financial-soak failed: {error}");
        std::process::exit(1);
    }
}

fn execute() -> Result<(), Box<dyn std::error::Error>> {
    let mut config = FinancialSoakConfig::default();
    let mut output = PathBuf::from("artifacts/verification/as20-financial-soak.json");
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
                    "Usage: sim-financial-soak [--seed N] [--start-season YEAR] \
                     [--seasons N] [--output FILE]"
                );
                return Ok(());
            }
            unknown => return Err(format!("unknown argument: {unknown}").into()),
        }
        index += 1;
    }
    let report = run_financial_soak(config)?;
    let path = report.write_to(&output)?;
    println!(
        "AS20 financial soak: passed={}; programs={}; seasons={}; digest={}; report={}",
        report.passed(),
        report.config.programs,
        report.config.seasons,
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
