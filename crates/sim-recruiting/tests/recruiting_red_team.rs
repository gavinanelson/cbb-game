use sim_recruiting::{
    ActionResult, BoardPriority, RecruitingAction, RecruitingError, ScoutingEvidence,
    as06_compensation_led_soft_fixture,
};

#[test]
fn removing_and_readding_a_prospect_cannot_refund_attention_or_reset_diminishing_returns() {
    let mut fixture = as06_compensation_led_soft_fixture().expect("fixture");
    let program_id = fixture.incumbent_program_id.clone();
    let prospect_id = fixture.prospect_id.clone();

    let first = fixture
        .state
        .apply_action(RecruitingAction::AllocateAttention {
            program_id: program_id.clone(),
            prospect_id: prospect_id.clone(),
            points: 10,
        })
        .expect("first attention allocation");
    let ActionResult::Attention(first) = first else {
        panic!("expected attention result");
    };

    fixture
        .state
        .apply_action(RecruitingAction::RemoveFromBoard {
            program_id: program_id.clone(),
            prospect_id: prospect_id.clone(),
        })
        .expect("remove prospect");
    assert_eq!(
        fixture.state.boards[&program_id].entries[&prospect_id].attention_this_week, 10,
        "removing a target must not refund finite attention already spent this week"
    );

    fixture
        .state
        .apply_action(RecruitingAction::AddToBoard {
            program_id: program_id.clone(),
            prospect_id: prospect_id.clone(),
            priority: BoardPriority::Priority,
        })
        .expect("re-add prospect");
    let second = fixture
        .state
        .apply_action(RecruitingAction::AllocateAttention {
            program_id: program_id.clone(),
            prospect_id: prospect_id.clone(),
            points: 10,
        })
        .expect("second attention allocation");
    let ActionResult::Attention(second) = second else {
        panic!("expected attention result");
    };

    assert!(
        second.marginal_impact < first.marginal_impact,
        "board toggling must not reset the weekly diminishing-return curve"
    );
    assert_eq!(
        fixture.state.boards[&program_id].entries[&prospect_id].attention_this_week,
        20
    );
}

#[test]
fn inactive_board_targets_cannot_be_scouted_and_failed_scouting_is_an_exact_noop() {
    let mut fixture = as06_compensation_led_soft_fixture().expect("fixture");
    let program_id = fixture.incumbent_program_id.clone();
    let prospect_id = fixture.prospect_id.clone();
    fixture
        .state
        .apply_action(RecruitingAction::RemoveFromBoard {
            program_id: program_id.clone(),
            prospect_id: prospect_id.clone(),
        })
        .expect("remove prospect");
    let before = fixture
        .state
        .authoritative_digest()
        .expect("digest before rejected scout");

    let error = fixture
        .state
        .apply_action(RecruitingAction::Scout {
            program_id,
            prospect_id,
            evaluator_skill: 82,
            sample_quality: 78,
            competition_translation: 74,
            access: 76,
            evidence: vec![
                ScoutingEvidence::Film,
                ScoutingEvidence::Live,
                ScoutingEvidence::Data,
            ],
        })
        .expect_err("inactive target must not be scouted");

    assert!(matches!(error, RecruitingError::NotOnBoard { .. }));
    assert_eq!(
        fixture
            .state
            .authoritative_digest()
            .expect("digest after rejected scout"),
        before
    );
}
