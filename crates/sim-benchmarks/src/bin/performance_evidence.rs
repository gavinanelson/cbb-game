use std::path::PathBuf;

use sim_benchmarks::{BenchmarkProfile, run_performance_evidence, write_performance_evidence};

fn main() {
    if let Err(error) = execute() {
        eprintln!("performance evidence failed: {error}");
        std::process::exit(1);
    }
}

fn execute() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let mut profile = BenchmarkProfile::Smoke;
    let mut output = PathBuf::from("artifacts/verification/performance-smoke.json");
    let arguments = std::env::args().skip(1).collect::<Vec<_>>();
    let mut index = 0;
    while index < arguments.len() {
        match arguments[index].as_str() {
            "--profile" => {
                index += 1;
                profile = argument(&arguments, index, "--profile")?.parse()?;
                if profile == BenchmarkProfile::Reference {
                    output = PathBuf::from("artifacts/verification/performance-reference.json");
                }
            }
            "--output" => {
                index += 1;
                output = PathBuf::from(argument(&arguments, index, "--output")?);
            }
            "--help" | "-h" => {
                println!(
                    "Usage: performance-evidence [--profile smoke|reference] [--output PATH]\n\
                     Smoke is short and records long-horizon workloads as not run.\n\
                     Reference executes the complete detailed season and 30/100-year history proxies."
                );
                return Ok(());
            }
            unknown => return Err(format!("unknown argument: {unknown}").into()),
        }
        index += 1;
    }
    let evidence = run_performance_evidence(profile)?;
    write_performance_evidence(&evidence, &output)?;
    println!(
        "wrote {} performance workloads to {} (release verified: {})",
        evidence.workloads.len(),
        output.display(),
        evidence.overall.release_performance_verified
    );
    Ok(())
}

fn argument<'a>(
    arguments: &'a [String],
    index: usize,
    name: &str,
) -> Result<&'a str, Box<dyn std::error::Error + Send + Sync>> {
    arguments
        .get(index)
        .map(String::as_str)
        .ok_or_else(|| format!("{name} requires a value").into())
}
