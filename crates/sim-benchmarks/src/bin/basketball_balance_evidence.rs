use std::error::Error;
use std::path::PathBuf;

use sim_benchmarks::{
    BalanceProfile, run_basketball_balance_evidence, write_basketball_balance_evidence,
};

fn main() -> Result<(), Box<dyn Error + Send + Sync + 'static>> {
    let mut profile = BalanceProfile::Evidence;
    let mut output = PathBuf::from("artifacts/verification/basketball-balance.json");
    let mut arguments = std::env::args().skip(1);
    while let Some(argument) = arguments.next() {
        match argument.as_str() {
            "--profile" => {
                let value = arguments.next().ok_or("--profile requires a value")?;
                profile = value.parse()?;
            }
            "--output" => {
                output = PathBuf::from(arguments.next().ok_or("--output requires a value")?);
            }
            "--help" | "-h" => {
                println!(
                    "Usage: basketball-balance-evidence [--profile smoke|evidence|extended] [--output PATH]"
                );
                return Ok(());
            }
            _ => return Err(format!("unknown argument {argument:?}").into()),
        }
    }

    let evidence = run_basketball_balance_evidence(profile)?;
    write_basketball_balance_evidence(&output, &evidence)?;
    println!(
        "wrote {} games across {} scenarios to {} ({})",
        evidence.invariants.games_reconciled,
        evidence.scenarios.len(),
        output.display(),
        evidence.integrity_digest
    );
    Ok(())
}
