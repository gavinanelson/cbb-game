use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::{SoakConfig, SoakError};

pub const REPORT_FORMAT_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CheckOutcome {
    Passed,
    Failed,
    Measured,
    Skipped,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckRecord {
    pub id: String,
    pub outcome: CheckOutcome,
    pub detail: String,
    pub evidence: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArtifactMeasurement {
    pub relative_path: String,
    pub byte_length: u64,
    pub blake3: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct YearMeasurement {
    pub season_year: u16,
    pub programs: usize,
    pub players: usize,
    pub scheduled_games: usize,
    pub regular_season_games_simulated: usize,
    pub detailed_games_simulated: usize,
    pub postseason_games_simulated: usize,
    pub simulation_millis: u128,
    pub postseason_millis: u128,
    pub persistence_millis: u128,
    pub reopen_millis: u128,
    pub memory_proxy_bytes: u64,
    pub checkpoint_bytes: u64,
    pub backup_bytes: u64,
    pub history_bytes: u64,
    pub season_digest: String,
    pub archive_digest: String,
    pub checkpoint_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RequirementAssessment {
    pub requirement_id: String,
    pub status: String,
    pub supported_evidence: Vec<String>,
    pub incomplete_checks: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SoakReport {
    pub format_version: u32,
    pub config: SoakConfig,
    pub checks: Vec<CheckRecord>,
    pub years: Vec<YearMeasurement>,
    pub artifacts: Vec<ArtifactMeasurement>,
    pub requirements: Vec<RequirementAssessment>,
    pub deterministic_simulation_digest: String,
}

impl SoakReport {
    pub(crate) fn new(config: SoakConfig) -> Self {
        Self {
            format_version: REPORT_FORMAT_VERSION,
            config,
            checks: Vec::new(),
            years: Vec::new(),
            artifacts: Vec::new(),
            requirements: Vec::new(),
            deterministic_simulation_digest: String::new(),
        }
    }

    pub(crate) fn finalize(&mut self) -> Result<(), SoakError> {
        self.checks.sort_by(|left, right| left.id.cmp(&right.id));
        self.years.sort_by_key(|year| year.season_year);
        self.artifacts
            .sort_by(|left, right| left.relative_path.cmp(&right.relative_path));
        self.requirements
            .sort_by(|left, right| left.requirement_id.cmp(&right.requirement_id));
        let deterministic_years = self
            .years
            .iter()
            .map(|year| {
                (
                    year.season_year,
                    year.programs,
                    year.players,
                    year.scheduled_games,
                    year.regular_season_games_simulated,
                    year.detailed_games_simulated,
                    year.postseason_games_simulated,
                    &year.season_digest,
                    &year.archive_digest,
                )
            })
            .collect::<Vec<_>>();
        let deterministic_checks = self
            .checks
            .iter()
            .map(|check| (&check.id, check.outcome, &check.detail, &check.evidence))
            .collect::<Vec<_>>();
        let bytes = serde_json::to_vec(&(
            "cbb-dynasty/sim-soak-report/v1",
            &self.config,
            deterministic_checks,
            deterministic_years,
            &self.requirements,
        ))?;
        self.deterministic_simulation_digest = blake3::hash(&bytes).to_hex().to_string();
        Ok(())
    }

    pub fn has_failed_checks(&self) -> bool {
        self.checks
            .iter()
            .any(|check| check.outcome == CheckOutcome::Failed)
    }

    pub fn to_json(&self) -> Result<Vec<u8>, SoakError> {
        let mut bytes = serde_json::to_vec_pretty(self)?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    pub fn to_markdown(&self) -> String {
        let mut markdown = String::from(
            "# Simulation soak evidence\n\n\
             Performance fields are observed measurements, not undocumented pass thresholds. \
             `memory_proxy_bytes` is serialized live-state size, not process RSS.\n\n",
        );
        markdown.push_str(&format!(
            "- Years requested: {}\n- Programs per year: {}\n- Deterministic simulation digest: `{}`\n\n",
            self.config.years, self.config.expected_programs, self.deterministic_simulation_digest
        ));
        markdown.push_str("## Checks\n\n| Check | Outcome | Detail |\n|---|---|---|\n");
        for check in &self.checks {
            markdown.push_str(&format!(
                "| {} | {:?} | {} |\n",
                escape_markdown(&check.id),
                check.outcome,
                escape_markdown(&check.detail)
            ));
        }
        markdown.push_str(
            "\n## Year measurements\n\n\
             | Year | Games | Detailed | Postseason | Sim ms | Postseason ms | Persist ms | Reopen ms | Memory proxy bytes | Checkpoint bytes | Backup bytes | History delta bytes |\n\
             |---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|\n",
        );
        for year in &self.years {
            markdown.push_str(&format!(
                "| {} | {} | {} | {} | {} | {} | {} | {} | {} | {} | {} | {} |\n",
                year.season_year,
                year.regular_season_games_simulated,
                year.detailed_games_simulated,
                year.postseason_games_simulated,
                year.simulation_millis,
                year.postseason_millis,
                year.persistence_millis,
                year.reopen_millis,
                year.memory_proxy_bytes,
                year.checkpoint_bytes,
                year.backup_bytes,
                year.history_bytes,
            ));
        }
        markdown.push_str("\n## Requirement status\n\n");
        for requirement in &self.requirements {
            markdown.push_str(&format!(
                "### {} — {}\n\nSupported evidence:\n\n",
                requirement.requirement_id, requirement.status
            ));
            for evidence in &requirement.supported_evidence {
                markdown.push_str(&format!("- {}\n", escape_markdown(evidence)));
            }
            markdown.push_str("\nIncomplete checks:\n\n");
            for gap in &requirement.incomplete_checks {
                markdown.push_str(&format!("- {}\n", escape_markdown(gap)));
            }
            markdown.push('\n');
        }
        markdown
    }

    pub fn write_to(&self, directory: &Path) -> Result<[PathBuf; 2], SoakError> {
        fs::create_dir_all(directory).map_err(|source| SoakError::Io {
            path: directory.to_path_buf(),
            source,
        })?;
        let json_path = directory.join("sim-soak-report.json");
        let markdown_path = directory.join("sim-soak-report.md");
        write_atomic(&json_path, &self.to_json()?)?;
        write_atomic(&markdown_path, self.to_markdown().as_bytes())?;
        Ok([json_path, markdown_path])
    }
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), SoakError> {
    let pending = path.with_extension(format!(
        "{}.pending",
        path.extension()
            .and_then(|extension| extension.to_str())
            .unwrap_or("artifact")
    ));
    let mut file = OpenOptions::new()
        .create(true)
        .truncate(true)
        .write(true)
        .open(&pending)
        .map_err(|source| SoakError::Io {
            path: pending.clone(),
            source,
        })?;
    file.write_all(bytes).map_err(|source| SoakError::Io {
        path: pending.clone(),
        source,
    })?;
    file.sync_all().map_err(|source| SoakError::Io {
        path: pending.clone(),
        source,
    })?;
    drop(file);
    fs::rename(&pending, path).map_err(|source| SoakError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    Ok(())
}

fn escape_markdown(value: &str) -> String {
    value.replace('|', "\\|").replace('\n', " ")
}
