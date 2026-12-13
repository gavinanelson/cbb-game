use sim_programs::engine::resource_quote_payload_hash;
use sim_programs::{
    AttachedExpectation, AuthorityActor, BoosterPurpose, BoosterRequest, CoachContractStatus,
    DynastyMode, ExpectationMetric, FacilityCategory, FacilityProject, ProgramsAction,
    ProgramsActionResult, ProgramsError, ProjectStage, SeasonOutcome, as21_booster_hotseat_fixture,
    as22_program_mode_fixture, as23_carousel_fixture, authority_decision, canonical_program,
    canonical_resource_quote,
};

fn action_digest(action_json: &str) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/programs-action/v1\0");
    hasher.update(action_json.as_bytes());
    hasher.finalize().to_hex().to_string()
}

fn underperformance() -> SeasonOutcome {
    SeasonOutcome {
        season: 2026,
        wins: 12,
        losses: 20,
        postseason_round: 0,
        rivalry_wins: 0,
        rivalry_losses: 2,
        recruiting_score: 420,
        retention_score: 400,
        development_score: 460,
        conduct_score: 700,
        financial_efficiency: 300,
    }
}

fn project(
    id: &str,
    program_id: &str,
    category: FacilityCategory,
    quote_id: &str,
) -> FacilityProject {
    FacilityProject {
        schema_version: sim_programs::PROGRAMS_SCHEMA_VERSION,
        id: id.to_owned(),
        program_id: program_id.to_owned(),
        category,
        from_level: 3,
        target_level: 4,
        stage: ProjectStage::Planning,
        authorization: canonical_resource_quote(quote_id, 500_000_000, "capital-project", 250),
        stage_started_day: 0,
        minimum_stage_days: 10,
        history: Vec::new(),
    }
}

#[test]
fn canonical_season_key_replays_exactly_and_rejects_conflicting_re_evaluation() {
    let mut state = as22_program_mode_fixture().expect("fixture");
    let first = state
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "season-first".to_owned(),
            program_id: "anchor".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 600,
            user_override: true,
        })
        .expect("first evaluation");
    let reputation_after = state.programs["anchor"].reputation.clone();
    let security_after = state.coach_security["employed-coach"];

    let replay = state
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "season-replay-new-command-id".to_owned(),
            program_id: "anchor".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 600,
            user_override: true,
        })
        .expect("canonical replay");
    assert_eq!(first, replay);
    assert_eq!(state.programs["anchor"].reputation, reputation_after);
    assert_eq!(state.coach_security["employed-coach"], security_after);
    assert_eq!(state.programs["anchor"].season_evaluations.len(), 1);

    let digest = state
        .authoritative_digest()
        .expect("digest before conflict");
    let mut changed = underperformance();
    changed.wins = 13;
    changed.losses = 19;
    let error = state
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "season-conflict".to_owned(),
            program_id: "anchor".to_owned(),
            outcome: changed,
            base_plan_quality: 600,
            user_override: true,
        })
        .expect_err("same season cannot be rewritten");
    assert!(matches!(error, ProgramsError::SeasonEvaluationConflict(_)));
    assert_eq!(state.authoritative_digest().expect("unchanged"), digest);
}

#[test]
fn coach_and_program_authority_cannot_be_bypassed_with_omitted_identity() {
    let mut coach_mode = as21_booster_hotseat_fixture(false).expect("coach fixture");
    let omitted = BoosterRequest {
        schema_version: sim_programs::PROGRAMS_SCHEMA_VERSION,
        id: "omitted-coach".to_owned(),
        program_id: "central".to_owned(),
        requesting_coach_id: None,
        requested_amount: 100_000_000,
        purpose: BoosterPurpose::PostseasonPush,
        coach_credibility: 700,
        fundraising_ability: 90,
        estimated_probability_low_basis_points: 0,
        estimated_probability_high_basis_points: 10_000,
        expectation: AttachedExpectation {
            metric: ExpectationMetric::Wins,
            target: 22,
            promise_weight: 500,
            explanation: "Win 22 games.".to_owned(),
        },
        submitted_day: 40,
        resolution_day: 50,
    };
    let error = coach_mode
        .apply_action(ProgramsAction::SubmitBoosterRequest {
            action_id: "omit-user-coach".to_owned(),
            actor: AuthorityActor::User,
            request: omitted,
        })
        .expect_err("Coach Career request must identify the controlled coach");
    assert!(matches!(error, ProgramsError::AuthorityDenied(_)));

    let mut program_mode = as22_program_mode_fixture().expect("program fixture");
    program_mode
        .apply_action(ProgramsAction::AddProgram {
            action_id: "add-other-program".to_owned(),
            program: canonical_program("other", "south"),
        })
        .expect("other program");
    let error = program_mode
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "mutate-other-program".to_owned(),
            actor: AuthorityActor::User,
            project: project(
                "other-project",
                "other",
                FacilityCategory::TrainingStrength,
                "other-quote",
            ),
        })
        .expect_err("Program Mode user stays anchored");
    assert!(matches!(error, ProgramsError::AuthorityDenied(_)));

    let mut user_offer = as23_carousel_fixture(23_023).expect("user offer");
    let error = user_offer
        .apply_action(ProgramsAction::ResolveCarouselDecision {
            action_id: "auto-resolve-user-offer".to_owned(),
            offer_id: "destination-offer".to_owned(),
        })
        .expect_err("user offer cannot be resolved by AI");
    assert!(matches!(error, ProgramsError::AuthorityDenied(_)));
}

#[test]
fn booster_inputs_must_match_authoritative_coach_values() {
    let mut state = as21_booster_hotseat_fixture(false).expect("fixture");
    let request = BoosterRequest {
        schema_version: sim_programs::PROGRAMS_SCHEMA_VERSION,
        id: "forged-credibility".to_owned(),
        program_id: "central".to_owned(),
        requesting_coach_id: Some("coach-user".to_owned()),
        requested_amount: 100_000_000,
        purpose: BoosterPurpose::RetainRoster,
        coach_credibility: 999,
        fundraising_ability: 99,
        estimated_probability_low_basis_points: 0,
        estimated_probability_high_basis_points: 10_000,
        expectation: AttachedExpectation {
            metric: ExpectationMetric::Retention,
            target: 700,
            promise_weight: 600,
            explanation: "Retain the core roster.".to_owned(),
        },
        submitted_day: 40,
        resolution_day: 50,
    };
    let error = state
        .apply_action(ProgramsAction::SubmitBoosterRequest {
            action_id: "submit-forged-credibility".to_owned(),
            actor: AuthorityActor::User,
            request,
        })
        .expect_err("caller cannot forge coach ability");
    assert!(matches!(error, ProgramsError::InvalidModel(_)));
}

#[test]
fn quote_provenance_and_project_ordering_reject_reuse_or_downgrade_paths() {
    let mut state = as22_program_mode_fixture().expect("fixture");
    state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "start-first-project".to_owned(),
            actor: AuthorityActor::User,
            project: project(
                "first-project",
                "anchor",
                FacilityCategory::TrainingStrength,
                "one-use-quote",
            ),
        })
        .expect("first project");

    let error = state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "reuse-quote".to_owned(),
            actor: AuthorityActor::User,
            project: project(
                "second-project",
                "anchor",
                FacilityCategory::SportsMedicine,
                "one-use-quote",
            ),
        })
        .expect_err("one quote cannot authorize two projects");
    assert!(matches!(error, ProgramsError::InvalidTransition(_)));

    let error = state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "overlap-category".to_owned(),
            actor: AuthorityActor::User,
            project: project(
                "overlap-project",
                "anchor",
                FacilityCategory::TrainingStrength,
                "different-quote",
            ),
        })
        .expect_err("category cannot have overlapping projects");
    assert!(matches!(error, ProgramsError::InvalidTransition(_)));

    let mut changed_level = state.clone();
    changed_level
        .programs
        .get_mut("anchor")
        .expect("program")
        .facilities
        .get_mut(&FacilityCategory::TrainingStrength)
        .expect("facility")
        .level = 2;
    assert!(changed_level.validate().is_err());

    let mut changed_stage = state.clone();
    changed_stage
        .programs
        .get_mut("anchor")
        .expect("program")
        .projects
        .get_mut("first-project")
        .expect("project")
        .history[0]
        .stage = ProjectStage::Construction;
    assert!(changed_stage.validate().is_err());

    let mut forged_quote = canonical_resource_quote("forged-source", 1_000, "test", 100);
    forged_quote.source_revision = forged_quote.source_revision.saturating_add(1);
    state
        .programs
        .get_mut("anchor")
        .expect("program")
        .external_resource_quotes = vec![forged_quote];
    assert!(
        state.validate().is_err(),
        "source revision is covered by the immutable payload hash"
    );

    let mut forged_digest = canonical_resource_quote("forged-digest", 1_000, "test", 100);
    forged_digest.source_state_digest = "0".repeat(64);
    assert_ne!(
        forged_digest.payload_hash,
        resource_quote_payload_hash(&forged_digest)
    );
}

#[test]
fn fired_coach_can_take_a_new_job_without_rewriting_prior_history() {
    let mut state = as23_carousel_fixture(23_024).expect("carousel fixture");
    state
        .apply_action(ProgramsAction::FireCoach {
            action_id: "institution-fires-user".to_owned(),
            actor: AuthorityActor::Institution,
            program_id: "current".to_owned(),
            reason: "Institution elected to change leadership.".to_owned(),
        })
        .expect("firing");
    assert_eq!(
        state.contracts["current-contract"].status,
        CoachContractStatus::Fired
    );
    state
        .apply_action(ProgramsAction::AcceptJobOffer {
            action_id: "fired-coach-accepts-new-job".to_owned(),
            actor: AuthorityActor::User,
            offer_id: "destination-offer".to_owned(),
        })
        .expect("fired coach accepts a valid offer");

    let coach = &state.coaches["rising-coach"];
    assert_eq!(coach.current_program_id.as_deref(), Some("destination"));
    assert_eq!(coach.career_history.len(), 2);
    assert_eq!(
        coach.career_history[0].exit_reason.as_deref(),
        Some("Institution elected to change leadership.")
    );
    assert!(coach.career_history[1].end_season.is_none());
    state.validate().expect("continuous career state");
}

#[test]
fn semantic_action_receipts_reject_payload_digest_and_result_tampering() {
    let state = as22_program_mode_fixture().expect("fixture");

    let mut action_tamper = state.clone();
    action_tamper
        .action_receipts
        .get_mut("setup-program")
        .expect("receipt")
        .action_json
        .push(' ');
    assert!(action_tamper.validate().is_err());

    let mut digest_tamper = state.clone();
    digest_tamper
        .action_receipts
        .get_mut("setup-program")
        .expect("receipt")
        .action_digest = "0".repeat(64);
    assert!(digest_tamper.validate().is_err());

    let mut result_tamper = state.clone();
    result_tamper
        .action_receipts
        .get_mut("setup-program")
        .expect("receipt")
        .result_json = serde_json::to_string(&ProgramsActionResult::Authority(authority_decision(
        DynastyMode::Program,
        AuthorityActor::User,
        sim_programs::AuthorityAction::HireHeadCoach,
    )))
    .expect("serialized forged result");
    assert!(result_tamper.validate().is_err());
}

#[test]
fn populated_control_bindings_reject_missing_entities_but_allow_unemployed_anchor() {
    let mut program_mode = as22_program_mode_fixture().expect("fixture");
    program_mode.control.anchor_program_id = "missing-program".to_owned();
    assert!(program_mode.validate().is_err());

    let mut coach_mode = as21_booster_hotseat_fixture(false).expect("fixture");
    coach_mode.control.user_coach_id = Some("missing-coach".to_owned());
    assert!(coach_mode.validate().is_err());

    let mut fired = as21_booster_hotseat_fixture(false).expect("fixture");
    fired
        .apply_action(ProgramsAction::FireCoach {
            action_id: "fire-controlled-coach".to_owned(),
            actor: AuthorityActor::Institution,
            program_id: "central".to_owned(),
            reason: "Institutional decision.".to_owned(),
        })
        .expect("institutional firing");
    assert!(
        fired.coaches["coach-user"].current_program_id.is_none(),
        "controlled coach is legitimately unemployed"
    );
    assert_eq!(fired.control.anchor_program_id, "central");
    fired.validate().expect("unemployed anchor remains valid");

    fired
        .programs
        .get_mut("central")
        .expect("program")
        .coach_relationships
        .insert("ghost-coach".to_owned(), 500);
    assert!(
        fired.validate().is_err(),
        "cross-entity relationship history cannot reference a missing coach"
    );
}

#[test]
fn quote_identity_is_global_across_external_facility_booster_and_offer_owners() {
    let mut state = as22_program_mode_fixture().expect("fixture");
    let shared = canonical_resource_quote("globally-one-use", 500_000_000, "capital-project", 250);
    state
        .programs
        .get_mut("anchor")
        .expect("program")
        .external_resource_quotes
        .push(shared.clone());
    state.validate().expect("single owner");

    let mut duplicate = project(
        "cross-owner-project",
        "anchor",
        FacilityCategory::SportsMedicine,
        "placeholder",
    );
    duplicate.authorization = shared;
    let error = state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "claim-global-quote-twice".to_owned(),
            actor: AuthorityActor::User,
            project: duplicate,
        })
        .expect_err("one source quote cannot cross owners");
    assert!(matches!(error, ProgramsError::InvalidTransition(_)));

    let mut pending = as22_program_mode_fixture().expect("pending fixture");
    pending
        .apply_action(ProgramsAction::SubmitBoosterRequest {
            action_id: "reserve-booster-quote".to_owned(),
            actor: AuthorityActor::User,
            request: BoosterRequest {
                schema_version: sim_programs::PROGRAMS_SCHEMA_VERSION,
                id: "reserved".to_owned(),
                program_id: "anchor".to_owned(),
                requesting_coach_id: None,
                requested_amount: 100_000_000,
                purpose: BoosterPurpose::Recruit,
                coach_credibility: 700,
                fundraising_ability: 90,
                estimated_probability_low_basis_points: 0,
                estimated_probability_high_basis_points: 10_000,
                expectation: AttachedExpectation {
                    metric: ExpectationMetric::RecruitingClass,
                    target: 700,
                    promise_weight: 500,
                    explanation: "Sign an elite class.".to_owned(),
                },
                submitted_day: 60,
                resolution_day: 70,
            },
        })
        .expect("pending request");
    pending
        .programs
        .get_mut("anchor")
        .expect("program")
        .external_resource_quotes
        .push(canonical_resource_quote(
            "booster:anchor:reserved",
            100_000_000,
            "other-owner",
            200,
        ));
    assert!(
        pending.validate().is_err(),
        "pending requests reserve their eventual deterministic quote identity"
    );
}

#[test]
fn re_signed_booster_resolution_and_promise_forgery_is_rejected() {
    let state = as21_booster_hotseat_fixture(true).expect("funded fixture");
    let mut forged_quote = state.clone();
    let record = forged_quote
        .programs
        .get_mut("central")
        .expect("program")
        .booster_requests
        .get_mut("postseason-support")
        .expect("record");
    let mut quote = record
        .resolution
        .as_ref()
        .expect("resolution")
        .authorized_support
        .clone();
    quote.amount = quote.amount.saturating_add(1);
    quote.payload_hash = resource_quote_payload_hash(&quote);
    record.support_quote = Some(quote.clone());
    record
        .resolution
        .as_mut()
        .expect("resolution")
        .authorized_support = quote;
    assert!(
        forged_quote.validate().is_err(),
        "a recomputed payload hash cannot forge the deterministic award"
    );

    let mut settled = state;
    settled
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "settle-promise".to_owned(),
            program_id: "central".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 600,
            user_override: true,
        })
        .expect("evaluation");
    settled
        .programs
        .get_mut("central")
        .expect("program")
        .booster_requests
        .get_mut("postseason-support")
        .expect("record")
        .expectation_outcome
        .as_mut()
        .expect("promise")
        .job_security_contribution -= 1;
    assert!(
        settled.validate().is_err(),
        "promise consequences are recomputed from the canonical outcome"
    );
}

#[test]
fn facility_history_rejects_re_signed_out_of_order_gate_dates() {
    let mut state = as22_program_mode_fixture().expect("fixture");
    state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "start-gated-project".to_owned(),
            actor: AuthorityActor::User,
            project: project(
                "gated-project",
                "anchor",
                FacilityCategory::TrainingStrength,
                "gated-quote",
            ),
        })
        .expect("start");
    state
        .apply_action(ProgramsAction::AdvanceToDay {
            action_id: "day-70".to_owned(),
            day: 70,
        })
        .expect("day");
    state
        .apply_action(ProgramsAction::AdvanceFacilityProject {
            action_id: "advance-gated-project".to_owned(),
            program_id: "anchor".to_owned(),
            project_id: "gated-project".to_owned(),
        })
        .expect("advance");
    let project = state
        .programs
        .get_mut("anchor")
        .expect("program")
        .projects
        .get_mut("gated-project")
        .expect("project");
    project.history[1].day = 69;
    project.stage_started_day = 69;
    assert!(
        state.validate().is_err(),
        "history chronology enforces minimum stage days"
    );
}

#[test]
fn re_signed_offer_and_season_fields_are_recomputed_from_authoritative_inputs() {
    let mut offer_state = as23_carousel_fixture(23_023).expect("offer fixture");
    let offer = offer_state
        .job_offers
        .get_mut("destination-offer")
        .expect("offer");
    offer.factors[3].contribution += 6;
    offer.total_fit = u16::try_from(
        offer
            .factors
            .iter()
            .map(|factor| factor.contribution)
            .sum::<i32>()
            / 6,
    )
    .expect("fit");
    offer.interest_probability_basis_points = offer.total_fit.saturating_mul(10).clamp(500, 9_700);
    let forged_result = ProgramsActionResult::JobOffer(offer.clone());
    offer_state
        .action_receipts
        .get_mut("create-destination-offer")
        .expect("receipt")
        .result_json = serde_json::to_string(&forged_result).expect("result");
    assert!(
        offer_state.validate().is_err(),
        "coach reputation and derived offer fields remain authoritative"
    );

    let mut season_state = as22_program_mode_fixture().expect("season fixture");
    season_state
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "canonical-evaluation".to_owned(),
            program_id: "anchor".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 600,
            user_override: true,
        })
        .expect("evaluation");
    let evaluation = season_state
        .programs
        .get_mut("anchor")
        .expect("program")
        .season_evaluations
        .get_mut(&2026)
        .expect("record");
    evaluation.security.factors[0].contribution += 1;
    evaluation.security.security_after = evaluation.security.security_after.saturating_add(1);
    assert!(
        season_state.validate().is_err(),
        "season evaluation fields are recomputed from outcome and contract"
    );
}

#[test]
fn re_signed_applied_receipt_must_name_an_entity_created_by_the_action() {
    let mut state = as22_program_mode_fixture().expect("fixture");
    let forged_action = ProgramsAction::AddProgram {
        action_id: "setup-program".to_owned(),
        program: canonical_program("ghost-program", "midwest"),
    };
    let action_json = serde_json::to_string(&forged_action).expect("action");
    let receipt = state
        .action_receipts
        .get_mut("setup-program")
        .expect("receipt");
    receipt.action_digest = action_digest(&action_json);
    receipt.action_json = action_json;
    assert!(
        state.validate().is_err(),
        "recomputing the action hash cannot retarget an Applied receipt"
    );
}
