use std::{collections::BTreeSet, env, error::Error, path::PathBuf};

use rusqlite::{Connection, params};
use serde::Serialize;
use sim_editor::{
    OverlayPackContent, PACK_SCHEMA_VERSION, PackBundle, PackCategory, PackContent, PackKind,
    PackLayer, PackManifest, ProgramPatch, canonical_pack_json, seal_pack,
};
use sim_models::{
    Availability, BasketballSnapshot, Injury, InjuryBodyArea, Scale100, WorldSnapshot,
};
use sim_world::{
    EditorPackDecision, EditorPackDecisionRequest, SaveStore, basketball_snapshot_digest,
};

const LONG_PROGRAM_NAME: &str = "Northwestern Coastal Institute of Technology Mariners";
const LONG_PLAYER_FIRST: &str = "Alexandria-Cassandra";
const LONG_PLAYER_LAST: &str = "Montgomery-Winterbourne";
const LONG_COACH_FIRST: &str = "Bartholomew-Alexander";
const LONG_COACH_LAST: &str = "Worthington-Carruthers";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ResultView {
    program_id: String,
    program_name: &'static str,
    player_id: String,
    player_name: String,
    coach_id: String,
    coach_name: String,
    basketball_revision: u64,
    basketball_digest: String,
    unavailable_players: usize,
    editor_revision: u64,
    editor_state_digest: String,
    editor_diagnostic_count: usize,
}

fn main() -> Result<(), Box<dyn Error>> {
    let database_path = env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("usage: shape_canonical_stress_fixture <database-path>")?;

    let mut store = SaveStore::open(&database_path)?;
    let save = store.load_authoritative_save_snapshot()?;
    let program_id = save
        .world
        .universe
        .programs
        .first()
        .ok_or("generated world has no programs")?
        .id
        .clone();
    let authority = store.load_editor_pack_authority()?;
    let bundle = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: PACK_SCHEMA_VERSION,
            pack_id: "pck_fnd003stress".to_owned(),
            pack_version: "1.0.0".to_owned(),
            kind: PackKind::Identity,
            layer: PackLayer::IdentityHistory,
            compatible_game_versions: vec!["0.1.0".to_owned()],
            parent_pack_id: Some(authority.current_parent_pack_id.clone()),
            author: "FND-003 canonical fixture generator".to_owned(),
            attribution: "Deterministic long-name stress identity".to_owned(),
            categories: vec![PackCategory::Programs, PackCategory::Identities],
            assets: Vec::new(),
            declared_content_hash: String::new(),
        },
        content: PackContent::Overlay(OverlayPackContent {
            program_patches: vec![ProgramPatch {
                program_id: program_id.clone(),
                location_name: None,
                display_name: Some(LONG_PROGRAM_NAME.to_owned()),
                short_name: Some("NCI Tech".to_owned()),
                nickname: Some(Some("Mariners".to_owned())),
                conference_id: None,
                arena_id: None,
                primary_color: None,
                secondary_color: None,
                logo: None,
            }],
            conference_patches: Vec::new(),
            added_programs: Vec::new(),
            added_conferences: Vec::new(),
            added_arenas: Vec::new(),
            added_rivalries: Vec::new(),
            removed_program_ids: Vec::new(),
            removed_conference_ids: Vec::new(),
            removed_arena_ids: Vec::new(),
            removed_rivalry_ids: Vec::new(),
        }),
    })?;
    let pack_json = canonical_pack_json(&bundle)?;
    let preview = store.preview_editor_pack_json("fnd003-stress-preview", &pack_json)?;
    let preview_digest = preview
        .preview_digest
        .clone()
        .ok_or("stress identity pack has no preview digest")?;
    if !preview.can_apply {
        return Err(format!(
            "stress identity pack cannot apply: {:?}",
            preview.diagnostics
        )
        .into());
    }
    let decision = store.decide_editor_pack(&EditorPackDecisionRequest {
        request_id: "fnd003-stress-apply".to_owned(),
        decision: EditorPackDecision::Apply,
        expected_revision: authority.revision,
        expected_state_digest: authority.state_digest,
        expected_history_digest: authority.history_digest,
        expected_asset_catalog_digest: authority.asset_catalog_digest,
        preview_digest,
        pack_json,
    })?;
    let editor_diagnostic_count = preview.diagnostics.len();
    drop(store);

    let connection = Connection::open(&database_path)?;
    let world_json: String = connection.query_row(
        "SELECT payload_json FROM world_state WHERE singleton = 1",
        [],
        |row| row.get(0),
    )?;
    let basketball_json: String = connection.query_row(
        "SELECT payload_json FROM basketball_state WHERE singleton = 1",
        [],
        |row| row.get(0),
    )?;
    let world: WorldSnapshot = serde_json::from_str(&world_json)?;
    let mut basketball: BasketballSnapshot = serde_json::from_str(&basketball_json)?;
    let assigned_player_ids = basketball
        .rotations
        .iter()
        .flat_map(|rotation| rotation.assignments.iter())
        .map(|assignment| assignment.player_id.clone())
        .collect::<BTreeSet<_>>();
    let player = basketball
        .players
        .iter_mut()
        .find(|candidate| !assigned_player_ids.contains(&candidate.id))
        .ok_or("generated save has no unassigned player for unavailable stress state")?;
    player.identity.first_name = LONG_PLAYER_FIRST.to_owned();
    player.identity.last_name = LONG_PLAYER_LAST.to_owned();
    player.health.availability = Availability::Out;
    player.health.injury = Some(Injury {
        name: "Fixture stress recovery warning".to_owned(),
        body_area: InjuryBodyArea::Knee,
        severity: 3,
        estimated_return_days: [14, 28],
        recurrence_risk: Scale100::new(42)?,
    });
    let player_id = player.id.to_string();
    let player_name = format!(
        "{} {}",
        player.identity.first_name, player.identity.last_name
    );
    let coach = basketball
        .coaches
        .first_mut()
        .ok_or("generated save has no coaches")?;
    coach.first_name = LONG_COACH_FIRST.to_owned();
    coach.last_name = LONG_COACH_LAST.to_owned();
    let coach_id = coach.id.to_string();
    let coach_name = format!("{} {}", coach.first_name, coach.last_name);
    basketball.revision = basketball
        .revision
        .checked_add(1)
        .ok_or("basketball revision overflow")?;
    let basketball_digest = basketball_snapshot_digest(&basketball, &world)?;
    let basketball_payload = serde_json::to_string(&basketball)?;
    connection.execute(
        "UPDATE basketball_state
         SET revision = ?1, authoritative_digest = ?2, payload_json = ?3,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1",
        params![basketball.revision, basketball_digest, basketball_payload],
    )?;
    let unavailable_players = basketball
        .players
        .iter()
        .filter(|candidate| !candidate.health.can_compete())
        .count();

    println!(
        "{}",
        serde_json::to_string(&ResultView {
            program_id: program_id.to_string(),
            program_name: LONG_PROGRAM_NAME,
            player_id,
            player_name,
            coach_id,
            coach_name,
            basketball_revision: basketball.revision,
            basketball_digest,
            unavailable_players,
            editor_revision: decision.authority.revision,
            editor_state_digest: decision.authority.state_digest,
            editor_diagnostic_count,
        })?
    );
    Ok(())
}
