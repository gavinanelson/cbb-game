//! Read-only next-season roster outlook for the controlled recruiting board.
use std::collections::BTreeMap;

use serde::Serialize;
use sim_careers::{
    DraftState, PlayerCareer, PortalIntent, PortalState, TransferRiskTier, engine::evaluate_risk,
    production::preview_roster_careers,
};
use sim_models::{ClassYear, Position, ProgramId};
use sim_world::SaveStore;

use super::RecruitingBoundaryError;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PlayerOutlook {
    pub(super) player_id: String,
    first_name: String,
    last_name: String,
    position: &'static str,
    class_year: ClassYear,
    remaining_seasons: u8,
    overall: u8,
    status: Status,
    reason: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    risk: Option<StaffRisk>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Status {
    Returning,
    Uncertain,
    Leaving,
    Unknown,
}

#[derive(Debug, Serialize)]
struct StaffRisk {
    low: u16,
    high: u16,
    tier: TransferRiskTier,
}

pub(super) fn load(
    store: &SaveStore,
    program: &ProgramId,
) -> Result<Vec<PlayerOutlook>, RecruitingBoundaryError> {
    let save = store.load_authoritative_save_snapshot()?;
    let basketball = &save.basketball;
    let roster = basketball
        .rosters
        .iter()
        .find(|r| &r.program_id == program)
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let ids = roster
        .player_ids
        .iter()
        .map(ToString::to_string)
        .collect::<Vec<_>>();
    // Read only these career shards. On saves where Retention hasn't been
    // opened yet, preview the same model without initializing another domain.
    let (seed, day, careers) = if let Some(index) = store.load_careers_index()? {
        let rows = store
            .load_careers_players(&ids)?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        (
            index.seed,
            index.day,
            rows.into_iter()
                .map(|row| (row.player_id.clone(), row))
                .collect(),
        )
    } else {
        let preview = preview_roster_careers(&save.world, basketball, roster)
            .map_err(|_| RecruitingBoundaryError::Validation)?;
        (preview.seed, preview.day, preview.players)
    };
    let development = store
        .load_development_state()?
        .filter(|d| &d.program.program_id == program);
    let players = basketball
        .players
        .iter()
        .filter(|p| careers.contains_key(p.id.as_str()))
        .map(|p| (p.id.as_str(), p))
        .collect::<BTreeMap<_, _>>();
    ids.into_iter()
        .map(|player_id| {
            let player = players
                .get(player_id.as_str())
                .ok_or(RecruitingBoundaryError::Validation)?;
            let career = careers
                .get(&player_id)
                .ok_or(RecruitingBoundaryError::Validation)?;
            let position = player.positions.primary;
            let attributes = development
                .as_ref()
                .and_then(|d| d.program.players.get(&player.id))
                .map_or(&player.attributes, |r| &r.player.attributes);
            let class_year = player.eligibility.class_year;
            let (status, reason, risk) = forecast(career, class_year, program.as_str(), seed, day)?;
            Ok(PlayerOutlook {
                player_id,
                first_name: player.identity.first_name.clone(),
                last_name: player.identity.last_name.clone(),
                position: match position {
                    Position::PointGuard => "PG",
                    Position::ShootingGuard => "SG",
                    Position::SmallForward => "SF",
                    Position::PowerForward => "PF",
                    Position::Center => "C",
                },
                class_year,
                remaining_seasons: career.eligibility.remaining_seasons,
                overall: crate::dynasty::position_aware_overall(attributes, position),
                status,
                reason,
                risk,
            })
        })
        .collect()
}

fn forecast(
    player: &PlayerCareer,
    class_year: ClassYear,
    program: &str,
    seed: u64,
    day: u16,
) -> Result<(Status, &'static str, Option<StaffRisk>), RecruitingBoundaryError> {
    use Status::{Leaving, Returning, Uncertain, Unknown};
    if matches!(
        player.draft_state,
        DraftState::DeclaredFinal { .. }
            | DraftState::Selected { .. }
            | DraftState::Undrafted { .. }
    ) || matches!(player.portal_state, PortalState::DepartedForDraft { .. })
    {
        return Ok((Leaving, "Left for the draft", None));
    }
    // Match the roster turnover rule, even for a senior with an extra season.
    if player.eligibility.remaining_seasons <= 1
        || matches!(class_year, ClassYear::Senior | ClassYear::Graduate)
    {
        return Ok((Leaving, "Final season", None));
    }
    match &player.portal_state {
        PortalState::Committed { program_id, .. } if program_id != program => {
            return Ok((Leaving, "Committed elsewhere", None));
        }
        PortalState::Enrolled { program_id, .. } if program_id != program => {
            return Ok((Leaving, "Transferred", None));
        }
        PortalState::Exploring { .. } => return Ok((Uncertain, "Exploring a transfer", None)),
        PortalState::Entered { intent, .. } | PortalState::Contactable { intent, .. } => {
            let reason = match intent {
                PortalIntent::IntendsToLeave => "In portal · intends to leave",
                PortalIntent::ExploreWithReturnPossible => "In portal · may return",
            };
            return Ok((Uncertain, reason, None));
        }
        _ => {}
    }
    if matches!(player.draft_state, DraftState::Testing { .. }) {
        return Ok((Uncertain, "Testing the draft", None));
    }
    if matches!(
        player.portal_state,
        PortalState::Withdrawn {
            returned_to_original: true,
            ..
        }
    ) {
        return Ok((Returning, "Returned from portal", None));
    }
    // A resolved Stay leaves the player's portal state at NotInPortal.
    if matches!(player.portal_state, PortalState::NotInPortal)
        && player
            .history
            .iter()
            .any(|event| event.event == "portal-choice-resolved")
    {
        return Ok((Returning, "Chose to stay", None));
    }
    if !player.eligibility.college_eligible || !player.eligibility.academically_eligible {
        return Ok((Unknown, "Eligibility in question", None));
    }
    if !player.eligibility.transfer_eligible {
        return Ok((Returning, "Transfer ineligible", None));
    }
    let read = evaluate_risk(seed, day, player).map_err(|_| RecruitingBoundaryError::Validation)?;
    let risk = StaffRisk {
        low: read.displayed_low,
        high: read.displayed_high,
        tier: read.tier,
    };
    let (status, reason) = match read.tier {
        TransferRiskTier::Critical | TransferRiskTier::High | TransferRiskTier::Elevated => {
            // Don't suggest a specific NIL shortfall or team outlook from
            // neutral inputs. Name only a modeled concern, without its weight.
            let reason = read
                .contributions
                .iter()
                .filter_map(|factor| {
                    let concern = match factor.factor.as_str() {
                        "role-satisfaction" => "Playing time is a concern",
                        "coach-trust" => "Coach trust is a concern",
                        "development-confidence" => "Development is a concern",
                        "outside-interest" => "Outside interest is a concern",
                        _ => return None,
                    };
                    Some((factor.contribution, concern))
                })
                .max_by_key(|(weight, _)| *weight)
                .map_or("May explore a transfer", |(_, concern)| concern);
            (Uncertain, reason)
        }
        _ if matches!(player.draft_state, DraftState::WithdrawnToCollege { .. }) => {
            (Returning, "Withdrew from draft")
        }
        _ => (Returning, "Likely to return"),
    };
    Ok((status, reason, Some(risk)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sim_careers::{
        CareersAuthorityMode, at_risk_inputs, canonical_player, initialize_production_careers,
    };

    #[test]
    fn preview_matches_staff_read_for_the_exact_roster_without_initializing_careers() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("outlook.sqlite");
        let mut store = SaveStore::open(&path).unwrap();
        let world = store.create_generated_world(42, 2026).unwrap();
        let program = &world.universe.programs[12].id;
        let basketball = store.load_basketball_snapshot().unwrap().unwrap();
        let roster = basketball
            .rosters
            .iter()
            .find(|r| &r.program_id == program)
            .unwrap();
        let rows = load(&store, program).unwrap();
        assert!(store.load_careers_index().unwrap().is_none());
        assert_eq!(rows.len(), roster.player_ids.len());
        let authority = initialize_production_careers(
            &world,
            &basketball,
            program,
            CareersAuthorityMode::Program,
        )
        .unwrap();
        assert!(rows.iter().any(|row| row.risk.is_some()));
        for (row, id) in rows.iter().zip(&roster.player_ids) {
            assert_eq!(row.player_id, id.as_str());
            if let Some(risk) = &row.risk {
                let expected = authority.evaluate_transfer_risk(id.as_str()).unwrap();
                assert_eq!(risk.low, expected.displayed_low);
                assert_eq!(risk.high, expected.displayed_high);
                assert_eq!(risk.tier, expected.tier);
                let json = serde_json::to_value(row).unwrap();
                assert_eq!(json["risk"].as_object().unwrap().len(), 3);
            }
        }
        let season = store.load_season_snapshot().unwrap().unwrap();
        let (boundary, checkpoint) =
            super::super::ensure_orchestration(&mut store, &world, &season, "outlook").unwrap();
        store
            .initialize_careers_with_orchestration(
                "outlook-careers",
                &"a".repeat(64),
                &checkpoint.checkpoint_digest,
                authority,
                false,
                |index, _| {
                    let next =
                        sim_orchestrator::advance_persisted_careers_boundary(&boundary, index)
                            .map_err(|error| error.to_string())?;
                    super::super::orchestration_record("outlook-careers", &next)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .unwrap();
        drop(store);
        let reopened = SaveStore::open(&path).unwrap();
        assert_eq!(
            serde_json::to_value(load(&reopened, program).unwrap()).unwrap(),
            serde_json::to_value(&rows).unwrap()
        );
    }

    #[test]
    fn decisions_and_final_seasons_take_precedence_over_estimates() {
        let mut career = canonical_player("player-a", "program-a", at_risk_inputs());
        let read = |p: &PlayerCareer| forecast(p, ClassYear::Junior, "program-a", 34, 14).unwrap();
        let (status, reason, risk) = read(&career);
        assert_eq!(status, Status::Uncertain);
        assert_eq!(reason, "Playing time is a concern");
        let before = risk.unwrap();
        career.retention_credit = 300;
        assert!(read(&career).2.unwrap().high < before.high);
        career.portal_state = PortalState::Entered {
            entered_day: 12,
            intent: PortalIntent::IntendsToLeave,
        };
        let (status, reason, risk) = read(&career);
        assert_eq!(status, Status::Uncertain);
        assert!(reason.contains("intends to leave"));
        assert!(risk.is_none());
        career.portal_state = PortalState::Withdrawn {
            returned_to_original: true,
            program_id: Some("program-a".to_owned()),
            withdrawal_day: 13,
        };
        assert_eq!(read(&career).0, Status::Returning);
        career.draft_state = DraftState::Testing {
            declaration_day: 13,
            preserve_eligibility: true,
        };
        assert_eq!(read(&career).0, Status::Uncertain);
        career.draft_state = DraftState::DeclaredFinal {
            declaration_day: 14,
        };
        assert_eq!(read(&career).0, Status::Leaving);
        career.draft_state = DraftState::CollegeEligible;
        career.eligibility.remaining_seasons = 1;
        assert_eq!(read(&career).0, Status::Leaving);
        assert!(read(&career).2.is_none());
    }
}
