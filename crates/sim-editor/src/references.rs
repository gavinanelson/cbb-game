use std::collections::{BTreeMap, BTreeSet};

use crate::{
    EditorError, PackBundle, PackCategory, ResolvedPackState, RosterCoachReferenceSet, digest,
    valid_hash,
};

const REFERENCE_SET_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-roster-coach-reference-set/v1";
const MAX_COACH_REFERENCES: usize = 10_000;
const MAX_PLAYER_REFERENCES: usize = 100_000;

/// Canonicalizes and seals a reference-only roster/coach sidecar.
pub fn seal_roster_coach_references(
    mut references: RosterCoachReferenceSet,
) -> Result<RosterCoachReferenceSet, EditorError> {
    canonicalize_references(&mut references);
    references.authoritative_digest.clear();
    references.authoritative_digest = roster_coach_references_digest(&references)?;
    Ok(references)
}

/// Validates the optional roster/coach categories declared by a pack without
/// granting this crate authority over player or coach domain data.
pub fn validate_pack_reference_contract(
    bundle: &PackBundle,
    state: &ResolvedPackState,
    references: Option<&RosterCoachReferenceSet>,
) -> Result<(), EditorError> {
    let declares_coaches = bundle.manifest.categories.contains(&PackCategory::Coaches);
    let declares_rosters = bundle.manifest.categories.contains(&PackCategory::Rosters);
    if (declares_coaches || declares_rosters) && references.is_none() {
        return Err(EditorError::ReferentialIntegrity(
            "packs declaring coach or roster content require a typed reference sidecar".to_owned(),
        ));
    }
    let Some(references) = references else {
        return Ok(());
    };
    if declares_coaches && references.coaches.is_empty() {
        return Err(EditorError::InvalidPack(
            "the Coaches manifest category requires at least one coach reference".to_owned(),
        ));
    }
    if declares_rosters && references.players.is_empty() {
        return Err(EditorError::InvalidPack(
            "the Rosters manifest category requires at least one player reference".to_owned(),
        ));
    }
    if !declares_coaches && !references.coaches.is_empty() {
        return Err(EditorError::InvalidPack(
            "coach references require the Coaches manifest category".to_owned(),
        ));
    }
    if !declares_rosters && !references.players.is_empty() {
        return Err(EditorError::InvalidPack(
            "player roster references require the Rosters manifest category".to_owned(),
        ));
    }
    validate_roster_coach_references(state, references)
}

pub fn validate_roster_coach_references(
    state: &ResolvedPackState,
    references: &RosterCoachReferenceSet,
) -> Result<(), EditorError> {
    if !crate::verify_resolved_state_digest(state) {
        return Err(EditorError::HashMismatch(
            "resolved state digest does not verify before reference validation".to_owned(),
        ));
    }
    if references.schema_version != crate::EDITOR_SCHEMA_VERSION {
        return Err(EditorError::UnsupportedSchema(references.schema_version));
    }
    if references.coaches.len() > MAX_COACH_REFERENCES
        || references.players.len() > MAX_PLAYER_REFERENCES
    {
        return Err(EditorError::InvalidPack(
            "roster/coach reference counts exceed supported bounds".to_owned(),
        ));
    }
    let program_ids = state
        .programs
        .iter()
        .map(|program| &program.id)
        .collect::<BTreeSet<_>>();
    let coach_ids = references
        .coaches
        .iter()
        .map(|coach| &coach.coach_id)
        .collect::<BTreeSet<_>>();
    let player_ids = references
        .players
        .iter()
        .map(|player| &player.player_id)
        .collect::<BTreeSet<_>>();
    if coach_ids.len() != references.coaches.len() {
        return Err(EditorError::ReferentialIntegrity(
            "coach IDs must be unique across the reference sidecar".to_owned(),
        ));
    }
    if player_ids.len() != references.players.len() {
        return Err(EditorError::ReferentialIntegrity(
            "a player cannot be assigned to more than one roster".to_owned(),
        ));
    }
    let coaches_by_id = references
        .coaches
        .iter()
        .map(|coach| (&coach.coach_id, coach))
        .collect::<BTreeMap<_, _>>();
    for coach in &references.coaches {
        if !program_ids.contains(&coach.program_id) {
            return Err(EditorError::ReferentialIntegrity(format!(
                "coach {} references unknown program {}",
                coach.coach_id, coach.program_id
            )));
        }
    }
    for player in &references.players {
        if !program_ids.contains(&player.program_id) {
            return Err(EditorError::ReferentialIntegrity(format!(
                "player {} references unknown program {}",
                player.player_id, player.program_id
            )));
        }
        if let Some(coach_id) = &player.coach_id {
            let Some(coach) = coaches_by_id.get(coach_id) else {
                return Err(EditorError::ReferentialIntegrity(format!(
                    "player {} references unknown coach {coach_id}",
                    player.player_id
                )));
            };
            if coach.program_id != player.program_id {
                return Err(EditorError::ReferentialIntegrity(format!(
                    "player {} and coach {coach_id} reference different programs",
                    player.player_id
                )));
            }
        }
    }
    if !valid_hash(&references.authoritative_digest)
        || references.authoritative_digest != roster_coach_references_digest(references)?
    {
        return Err(EditorError::HashMismatch(
            "roster/coach reference digest does not verify".to_owned(),
        ));
    }
    Ok(())
}

pub fn roster_coach_references_digest(
    references: &RosterCoachReferenceSet,
) -> Result<String, EditorError> {
    let mut canonical = references.clone();
    canonicalize_references(&mut canonical);
    digest(&(
        REFERENCE_SET_DIGEST_DOMAIN,
        canonical.schema_version,
        canonical.coaches,
        canonical.players,
    ))
}

fn canonicalize_references(references: &mut RosterCoachReferenceSet) {
    references
        .coaches
        .sort_by(|left, right| left.coach_id.cmp(&right.coach_id));
    references
        .players
        .sort_by(|left, right| left.player_id.cmp(&right.player_id));
}
