use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sim_postseason::{
    HistoryStore, SeasonArchiveInput, archive_season, verify_history_digest,
    verify_season_archive_digest,
};

use crate::SoakError;

pub const HISTORY_DELTA_FORMAT_VERSION: u16 = 1;
const HISTORY_DELTA_DIGEST_DOMAIN: &str = "cbb-dynasty/sim-soak-history-delta/v1";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryDeltaManifest {
    pub format_version: u16,
    pub sequence: u16,
    pub previous_delta_digest: Option<String>,
    pub previous_history_digest: Option<String>,
    pub archive_input: SeasonArchiveInput,
    pub expected_archive_digest: String,
    pub resulting_history_digest: String,
    pub authoritative_digest: String,
}

impl HistoryDeltaManifest {
    pub fn create(
        sequence: u16,
        previous_delta_digest: Option<String>,
        previous_history: &HistoryStore,
        archive_input: SeasonArchiveInput,
        resulting_history: &HistoryStore,
    ) -> Result<Self, SoakError> {
        let archive = resulting_history.archives.last().ok_or_else(|| {
            SoakError::Invariant("history delta has no resulting archive".to_owned())
        })?;
        let previous_history_digest = if previous_history.archives.is_empty() {
            None
        } else {
            Some(previous_history.authoritative_digest.clone())
        };
        let mut manifest = Self {
            format_version: HISTORY_DELTA_FORMAT_VERSION,
            sequence,
            previous_delta_digest,
            previous_history_digest,
            archive_input,
            expected_archive_digest: archive.authoritative_digest.clone(),
            resulting_history_digest: resulting_history.authoritative_digest.clone(),
            authoritative_digest: String::new(),
        };
        manifest.authoritative_digest = manifest_digest(&manifest)?;
        verify_manifest_envelope(&manifest)?;
        Ok(manifest)
    }

    pub fn write_to(&self, path: &Path) -> Result<(), SoakError> {
        verify_manifest_envelope(self)?;
        let bytes = serde_json::to_vec(self)?;
        fs::write(path, bytes).map_err(|source| SoakError::Io {
            path: path.to_path_buf(),
            source,
        })
    }

    pub fn read_from(path: &Path) -> Result<Self, SoakError> {
        let bytes = fs::read(path).map_err(|source| SoakError::Io {
            path: path.to_path_buf(),
            source,
        })?;
        let manifest: Self = serde_json::from_slice(&bytes)?;
        verify_manifest_envelope(&manifest)?;
        Ok(manifest)
    }
}

pub fn reconstruct_history_chain(
    delta_paths: &[PathBuf],
    expected_delta_count: u16,
) -> Result<HistoryStore, SoakError> {
    if delta_paths.len() != usize::from(expected_delta_count) {
        return Err(SoakError::Invariant(format!(
            "history delta count {} does not match expected {expected_delta_count}",
            delta_paths.len()
        )));
    }
    let mut history = HistoryStore::default();
    let mut previous_delta_digest = None::<String>;
    for (index, path) in delta_paths.iter().enumerate() {
        let manifest = HistoryDeltaManifest::read_from(path)?;
        let expected_sequence = u16::try_from(index + 1)
            .map_err(|_| SoakError::Invariant("history sequence overflow".to_owned()))?;
        history = apply_history_delta(
            &history,
            previous_delta_digest.as_deref(),
            expected_sequence,
            &manifest,
        )?;
        previous_delta_digest = Some(manifest.authoritative_digest);
    }
    Ok(history)
}

pub(crate) fn apply_history_delta(
    previous_history: &HistoryStore,
    previous_delta_digest: Option<&str>,
    expected_sequence: u16,
    manifest: &HistoryDeltaManifest,
) -> Result<HistoryStore, SoakError> {
    verify_manifest_envelope(manifest)?;
    if manifest.sequence != expected_sequence {
        return Err(SoakError::Invariant(format!(
            "history delta sequence {} appears where {expected_sequence} is required",
            manifest.sequence
        )));
    }
    if manifest.previous_delta_digest.as_deref() != previous_delta_digest {
        return Err(SoakError::Invariant(
            "history delta predecessor digest is missing or reordered".to_owned(),
        ));
    }
    let expected_previous_history_digest = if previous_history.archives.is_empty() {
        None
    } else {
        Some(previous_history.authoritative_digest.as_str())
    };
    if manifest.previous_history_digest.as_deref() != expected_previous_history_digest {
        return Err(SoakError::Invariant(
            "history delta does not continue the previous history digest".to_owned(),
        ));
    }

    let resulting_history = archive_season(previous_history, &manifest.archive_input)?;
    let archive = resulting_history.archives.last().ok_or_else(|| {
        SoakError::Invariant("history replay did not produce an archive".to_owned())
    })?;
    if !verify_season_archive_digest(archive)
        || !verify_history_digest(&resulting_history)
        || archive.authoritative_digest != manifest.expected_archive_digest
        || resulting_history.authoritative_digest != manifest.resulting_history_digest
    {
        return Err(SoakError::Invariant(
            "history delta replay does not match its archive/history digests".to_owned(),
        ));
    }
    Ok(resulting_history)
}

fn verify_manifest_envelope(manifest: &HistoryDeltaManifest) -> Result<(), SoakError> {
    if manifest.format_version != HISTORY_DELTA_FORMAT_VERSION
        || manifest.sequence == 0
        || manifest.expected_archive_digest.len() != 64
        || manifest.resulting_history_digest.len() != 64
        || manifest.authoritative_digest != manifest_digest(manifest)?
    {
        return Err(SoakError::Invariant(
            "history delta manifest envelope or digest is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn manifest_digest(manifest: &HistoryDeltaManifest) -> Result<String, SoakError> {
    let bytes = serde_json::to_vec(&(
        HISTORY_DELTA_DIGEST_DOMAIN,
        manifest.format_version,
        manifest.sequence,
        &manifest.previous_delta_digest,
        &manifest.previous_history_digest,
        &manifest.archive_input,
        &manifest.expected_archive_digest,
        &manifest.resulting_history_digest,
    ))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}
