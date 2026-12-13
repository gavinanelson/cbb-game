use std::collections::{BTreeMap, BTreeSet};

use sim_models::parse_canonical_seed;

use crate::{
    ExplanationFactor, PostseasonError, Score, SelectionDecision, SelectionInput,
    SelectionSnapshot, SelectionStatus, TeamResume, digest, validate_explanations, validate_schema,
    validate_text,
};

const SELECTION_DIGEST_DOMAIN: &str = "cbb-dynasty/postseason-selection/v1";

pub fn run_selection(input: &SelectionInput) -> Result<SelectionSnapshot, PostseasonError> {
    validate_selection_input(input)?;
    let automatic = input
        .automatic_bids
        .iter()
        .map(|bid| bid.champion_id.clone())
        .collect::<BTreeSet<_>>();
    let mut ranked = input
        .resumes
        .iter()
        .filter(|resume| resume.eligible)
        .map(|resume| (resume, resume_rating(resume, &input.criteria)))
        .collect::<Vec<_>>();
    ranked.sort_by(|(left_resume, left_score), (right_resume, right_score)| {
        right_score
            .cmp(left_score)
            .then_with(|| right_resume.wins.cmp(&left_resume.wins))
            .then_with(|| left_resume.losses.cmp(&right_resume.losses))
            .then_with(|| left_resume.program_id.cmp(&right_resume.program_id))
    });
    if ranked.len() < usize::from(input.national_field_size + input.secondary_field_size) {
        return Err(PostseasonError::IncompleteField(
            "not enough eligible teams for both configured tournaments".to_owned(),
        ));
    }

    let at_large_count = usize::from(input.national_field_size)
        .checked_sub(automatic.len())
        .ok_or_else(|| {
            PostseasonError::IncompleteField(
                "automatic bids exceed the national field size".to_owned(),
            )
        })?;
    let selected_at_large = ranked
        .iter()
        .filter(|(resume, _)| !automatic.contains(&resume.program_id))
        .take(at_large_count)
        .map(|(resume, _)| resume.program_id.clone())
        .collect::<BTreeSet<_>>();
    if selected_at_large.len() != at_large_count {
        return Err(PostseasonError::IncompleteField(
            "eligible at-large pool cannot fill the national field".to_owned(),
        ));
    }
    let national = automatic
        .union(&selected_at_large)
        .cloned()
        .collect::<BTreeSet<_>>();
    let secondary = ranked
        .iter()
        .filter(|(resume, _)| !national.contains(&resume.program_id))
        .take(usize::from(input.secondary_field_size))
        .map(|(resume, _)| resume.program_id.clone())
        .collect::<BTreeSet<_>>();
    if secondary.len() != usize::from(input.secondary_field_size) {
        return Err(PostseasonError::IncompleteField(
            "eligible pool cannot fill the secondary field".to_owned(),
        ));
    }

    let rank_by_program = ranked
        .iter()
        .enumerate()
        .map(|(index, (resume, score))| {
            (
                resume.program_id.clone(),
                (u16::try_from(index + 1).unwrap_or(u16::MAX), *score),
            )
        })
        .collect::<BTreeMap<_, _>>();
    let mut decisions = input
        .resumes
        .iter()
        .map(|resume| {
            let (committee_rank, rating) = rank_by_program
                .get(&resume.program_id)
                .copied()
                .unwrap_or((u16::MAX, Score::new(0).expect("bounded constant")));
            let status = if automatic.contains(&resume.program_id) {
                SelectionStatus::AutomaticBid
            } else if selected_at_large.contains(&resume.program_id) {
                SelectionStatus::AtLarge
            } else if secondary.contains(&resume.program_id) {
                SelectionStatus::Secondary
            } else {
                SelectionStatus::Out
            };
            let explanations = explain_decision(resume, rating, status);
            validate_explanations(&explanations)?;
            Ok(SelectionDecision {
                program_id: resume.program_id.clone(),
                conference_id: resume.conference_id.clone(),
                status,
                resume_rating: rating,
                committee_rank,
                explanations,
            })
        })
        .collect::<Result<Vec<_>, PostseasonError>>()?;
    decisions.sort_by(|left, right| {
        left.committee_rank
            .cmp(&right.committee_rank)
            .then_with(|| left.program_id.cmp(&right.program_id))
    });
    let national_field = decisions
        .iter()
        .filter(|decision| {
            matches!(
                decision.status,
                SelectionStatus::AutomaticBid | SelectionStatus::AtLarge
            )
        })
        .map(|decision| decision.program_id.clone())
        .collect::<Vec<_>>();
    let secondary_field = decisions
        .iter()
        .filter(|decision| decision.status == SelectionStatus::Secondary)
        .map(|decision| decision.program_id.clone())
        .collect::<Vec<_>>();
    let selected_at_large_ordered = decisions
        .iter()
        .filter(|decision| decision.status == SelectionStatus::AtLarge)
        .map(|decision| decision.program_id.clone())
        .collect::<Vec<_>>();
    let last_four_start = selected_at_large_ordered.len().saturating_sub(4);
    let last_four_in = selected_at_large_ordered[last_four_start..].to_vec();
    let first_four_out = decisions
        .iter()
        .filter(|decision| {
            !matches!(
                decision.status,
                SelectionStatus::AutomaticBid | SelectionStatus::AtLarge
            ) && decision.committee_rank != u16::MAX
        })
        .take(4)
        .map(|decision| decision.program_id.clone())
        .collect();
    let mut automatic_bids = input.automatic_bids.clone();
    automatic_bids.sort_by(|left, right| left.conference_id.cmp(&right.conference_id));
    let mut source_resumes = input.resumes.clone();
    source_resumes.sort_by(|left, right| left.program_id.cmp(&right.program_id));
    let mut snapshot = SelectionSnapshot {
        schema_version: crate::POSTSEASON_SCHEMA_VERSION,
        season_id: input.season_id.clone(),
        criteria: input.criteria.clone(),
        source_resumes,
        automatic_bids,
        decisions,
        national_field,
        secondary_field,
        last_four_in,
        first_four_out,
        authoritative_digest: String::new(),
    };
    snapshot.authoritative_digest = selection_digest(&snapshot)?;
    validate_selection_snapshot(&snapshot)?;
    Ok(snapshot)
}

pub fn selection_digest(snapshot: &SelectionSnapshot) -> Result<String, PostseasonError> {
    digest(&(
        SELECTION_DIGEST_DOMAIN,
        snapshot.schema_version,
        &snapshot.season_id,
        &snapshot.criteria,
        &snapshot.source_resumes,
        &snapshot.automatic_bids,
        &snapshot.decisions,
        &snapshot.national_field,
        &snapshot.secondary_field,
        &snapshot.last_four_in,
        &snapshot.first_four_out,
    ))
}

pub fn verify_selection_digest(snapshot: &SelectionSnapshot) -> bool {
    selection_digest(snapshot).is_ok_and(|digest| digest == snapshot.authoritative_digest)
}

pub fn validate_selection_snapshot(snapshot: &SelectionSnapshot) -> Result<(), PostseasonError> {
    validate_schema(snapshot.schema_version)?;
    if snapshot.criteria.weight_total() != 1_000
        || (!snapshot.criteria.include_availability_context
            && snapshot.criteria.availability_context_weight != 0)
        || snapshot.decisions.len() > 500
        || snapshot.source_resumes.len() != snapshot.decisions.len()
        || !matches!(snapshot.national_field.len(), 68 | 76)
        || !matches!(snapshot.secondary_field.len(), 16 | 32 | 64)
        || snapshot.last_four_in.len() != 4
        || snapshot.first_four_out.len() != 4
    {
        return Err(PostseasonError::InvalidInput(
            "selection snapshot criteria or field sizes are invalid".to_owned(),
        ));
    }
    let decisions = snapshot
        .decisions
        .iter()
        .map(|decision| (&decision.program_id, decision))
        .collect::<BTreeMap<_, _>>();
    let resumes = snapshot
        .source_resumes
        .iter()
        .map(|resume| (&resume.program_id, resume))
        .collect::<BTreeMap<_, _>>();
    if decisions.len() != snapshot.decisions.len() {
        return Err(PostseasonError::InvalidInput(
            "selection snapshot contains duplicate program decisions".to_owned(),
        ));
    }
    if !snapshot.decisions.windows(2).all(|window| {
        (window[0].committee_rank, &window[0].program_id)
            < (window[1].committee_rank, &window[1].program_id)
    }) || !snapshot
        .automatic_bids
        .windows(2)
        .all(|window| window[0].conference_id < window[1].conference_id)
        || resumes.len() != snapshot.source_resumes.len()
        || !snapshot
            .source_resumes
            .windows(2)
            .all(|window| window[0].program_id < window[1].program_id)
    {
        return Err(PostseasonError::InvalidInput(
            "selection decisions and automatic bids are not canonical".to_owned(),
        ));
    }
    let mut expected_ranked = snapshot
        .source_resumes
        .iter()
        .filter(|resume| resume.eligible)
        .map(|resume| (resume, resume_rating(resume, &snapshot.criteria)))
        .collect::<Vec<_>>();
    expected_ranked.sort_by(|(left_resume, left_score), (right_resume, right_score)| {
        right_score
            .cmp(left_score)
            .then_with(|| right_resume.wins.cmp(&left_resume.wins))
            .then_with(|| left_resume.losses.cmp(&right_resume.losses))
            .then_with(|| left_resume.program_id.cmp(&right_resume.program_id))
    });
    let expected_rank_by_program = expected_ranked
        .iter()
        .enumerate()
        .map(|(index, (resume, rating))| {
            (
                &resume.program_id,
                (u16::try_from(index + 1).unwrap_or(u16::MAX), *rating),
            )
        })
        .collect::<BTreeMap<_, _>>();
    let automatic = snapshot
        .automatic_bids
        .iter()
        .map(|bid| &bid.champion_id)
        .collect::<BTreeSet<_>>();
    let at_large_count = snapshot
        .national_field
        .len()
        .checked_sub(automatic.len())
        .ok_or_else(|| {
            PostseasonError::InvalidInput(
                "automatic bids exceed the published national field".to_owned(),
            )
        })?;
    let expected_at_large = expected_ranked
        .iter()
        .filter(|(resume, _)| !automatic.contains(&resume.program_id))
        .take(at_large_count)
        .map(|(resume, _)| &resume.program_id)
        .collect::<BTreeSet<_>>();
    let expected_national = automatic
        .union(&expected_at_large)
        .copied()
        .collect::<BTreeSet<_>>();
    let expected_secondary = expected_ranked
        .iter()
        .filter(|(resume, _)| !expected_national.contains(&resume.program_id))
        .take(snapshot.secondary_field.len())
        .map(|(resume, _)| &resume.program_id)
        .collect::<BTreeSet<_>>();
    let ranked = snapshot
        .decisions
        .iter()
        .filter(|decision| decision.committee_rank != u16::MAX)
        .collect::<Vec<_>>();
    if ranked.iter().enumerate().any(|(index, decision)| {
        decision.committee_rank != u16::try_from(index + 1).unwrap_or(u16::MAX)
    }) {
        return Err(PostseasonError::InvalidInput(
            "committee ranks must be unique and contiguous".to_owned(),
        ));
    }
    for decision in &snapshot.decisions {
        validate_explanations(&decision.explanations)?;
        let resume = resumes.get(&decision.program_id).ok_or_else(|| {
            PostseasonError::InvalidInput(
                "selection decision is missing its source resume".to_owned(),
            )
        })?;
        let expected_rank_rating = expected_rank_by_program
            .get(&decision.program_id)
            .copied()
            .unwrap_or((u16::MAX, Score::new(0).expect("bounded constant")));
        let expected_status = if automatic.contains(&decision.program_id) {
            SelectionStatus::AutomaticBid
        } else if expected_at_large.contains(&decision.program_id) {
            SelectionStatus::AtLarge
        } else if expected_secondary.contains(&decision.program_id) {
            SelectionStatus::Secondary
        } else {
            SelectionStatus::Out
        };
        if decision.conference_id != resume.conference_id
            || (decision.committee_rank, decision.resume_rating) != expected_rank_rating
            || decision.status != expected_status
            || decision.explanations
                != explain_decision(resume, decision.resume_rating, decision.status)
        {
            return Err(PostseasonError::InvalidInput(
                "selection decision does not reconcile with its source resume".to_owned(),
            ));
        }
        if matches!(
            decision.status,
            SelectionStatus::AutomaticBid | SelectionStatus::AtLarge | SelectionStatus::Secondary
        ) && decision.committee_rank == u16::MAX
        {
            return Err(PostseasonError::InvalidInput(
                "selected team is missing an eligible committee rank".to_owned(),
            ));
        }
        if decision.committee_rank == u16::MAX
            && (decision.status != SelectionStatus::Out || decision.resume_rating.value() != 0)
        {
            return Err(PostseasonError::InvalidInput(
                "ineligible decisions must be unranked and out".to_owned(),
            ));
        }
    }
    let national = snapshot
        .decisions
        .iter()
        .filter(|decision| {
            matches!(
                decision.status,
                SelectionStatus::AutomaticBid | SelectionStatus::AtLarge
            )
        })
        .map(|decision| &decision.program_id)
        .collect::<BTreeSet<_>>();
    let secondary = snapshot
        .decisions
        .iter()
        .filter(|decision| decision.status == SelectionStatus::Secondary)
        .map(|decision| &decision.program_id)
        .collect::<BTreeSet<_>>();
    let ordered_national = snapshot
        .decisions
        .iter()
        .filter(|decision| {
            matches!(
                decision.status,
                SelectionStatus::AutomaticBid | SelectionStatus::AtLarge
            )
        })
        .map(|decision| decision.program_id.clone())
        .collect::<Vec<_>>();
    let ordered_secondary = snapshot
        .decisions
        .iter()
        .filter(|decision| decision.status == SelectionStatus::Secondary)
        .map(|decision| decision.program_id.clone())
        .collect::<Vec<_>>();
    if national != snapshot.national_field.iter().collect::<BTreeSet<_>>()
        || secondary != snapshot.secondary_field.iter().collect::<BTreeSet<_>>()
        || national.len() != snapshot.national_field.len()
        || secondary.len() != snapshot.secondary_field.len()
        || ordered_national != snapshot.national_field
        || ordered_secondary != snapshot.secondary_field
    {
        return Err(PostseasonError::InvalidInput(
            "selection decision statuses do not reconcile with published fields".to_owned(),
        ));
    }
    let mut bid_conferences = BTreeSet::new();
    let mut bid_champions = BTreeSet::new();
    let mut bid_fact_ids = BTreeSet::new();
    for bid in &snapshot.automatic_bids {
        validate_text(&bid.source_fact_id, "automatic-bid fact ID", 128)?;
        let Some(decision) = decisions.get(&bid.champion_id) else {
            return Err(PostseasonError::InvalidInput(
                "automatic bid champion is missing a decision".to_owned(),
            ));
        };
        if decision.status != SelectionStatus::AutomaticBid
            || decision.conference_id != bid.conference_id
            || !bid_conferences.insert(&bid.conference_id)
            || !bid_champions.insert(&bid.champion_id)
            || !bid_fact_ids.insert(bid.source_fact_id.as_str())
        {
            return Err(PostseasonError::InvalidInput(
                "automatic-bid provenance does not match selection decisions".to_owned(),
            ));
        }
    }
    let automatic_decisions = snapshot
        .decisions
        .iter()
        .filter(|decision| decision.status == SelectionStatus::AutomaticBid)
        .map(|decision| &decision.program_id)
        .collect::<BTreeSet<_>>();
    if automatic_decisions != bid_champions {
        return Err(PostseasonError::InvalidInput(
            "automatic selection statuses must exactly match bid provenance".to_owned(),
        ));
    }
    let mut at_large = snapshot
        .decisions
        .iter()
        .filter(|decision| decision.status == SelectionStatus::AtLarge)
        .collect::<Vec<_>>();
    at_large.sort_by_key(|decision| decision.committee_rank);
    let expected_last = at_large[at_large.len().saturating_sub(4)..]
        .iter()
        .map(|decision| &decision.program_id)
        .collect::<BTreeSet<_>>();
    let mut non_national = snapshot
        .decisions
        .iter()
        .filter(|decision| {
            !matches!(
                decision.status,
                SelectionStatus::AutomaticBid | SelectionStatus::AtLarge
            ) && decision.committee_rank != u16::MAX
        })
        .collect::<Vec<_>>();
    non_national.sort_by_key(|decision| decision.committee_rank);
    let expected_out = non_national
        .iter()
        .take(4)
        .map(|decision| &decision.program_id)
        .collect::<BTreeSet<_>>();
    let expected_last_ordered = at_large[at_large.len().saturating_sub(4)..]
        .iter()
        .map(|decision| decision.program_id.clone())
        .collect::<Vec<_>>();
    let expected_out_ordered = non_national
        .iter()
        .take(4)
        .map(|decision| decision.program_id.clone())
        .collect::<Vec<_>>();
    if expected_last != snapshot.last_four_in.iter().collect::<BTreeSet<_>>()
        || expected_out != snapshot.first_four_out.iter().collect::<BTreeSet<_>>()
        || expected_last_ordered != snapshot.last_four_in
        || expected_out_ordered != snapshot.first_four_out
        || (!snapshot.authoritative_digest.is_empty() && !verify_selection_digest(snapshot))
    {
        return Err(PostseasonError::InvalidInput(
            "published bubble snapshot or digest does not reconcile".to_owned(),
        ));
    }
    Ok(())
}

fn validate_selection_input(input: &SelectionInput) -> Result<(), PostseasonError> {
    validate_schema(input.schema_version)?;
    parse_canonical_seed(&input.save_seed)
        .map_err(|_| PostseasonError::InvalidInput("save seed is not canonical".to_owned()))?;
    if !matches!(input.national_field_size, 68 | 76)
        || !matches!(input.secondary_field_size, 16 | 32 | 64)
        || input.criteria.weight_total() != 1_000
        || (!input.criteria.include_availability_context
            && input.criteria.availability_context_weight != 0)
        || input.resumes.len() > 500
        || input.automatic_bids.len() > 64
    {
        return Err(PostseasonError::InvalidInput(
            "field sizes, criteria weights, or collection bounds are invalid".to_owned(),
        ));
    }
    let programs = input
        .resumes
        .iter()
        .map(|resume| &resume.program_id)
        .collect::<BTreeSet<_>>();
    if programs.len() != input.resumes.len() {
        return Err(PostseasonError::InvalidInput(
            "team resumes contain duplicate programs".to_owned(),
        ));
    }
    let resume_by_program = input
        .resumes
        .iter()
        .map(|resume| (&resume.program_id, resume))
        .collect::<BTreeMap<_, _>>();
    let mut conferences = BTreeSet::new();
    let mut champions = BTreeSet::new();
    let mut fact_ids = BTreeSet::new();
    for bid in &input.automatic_bids {
        validate_text(&bid.source_fact_id, "automatic-bid fact ID", 128)?;
        let Some(resume) = resume_by_program.get(&bid.champion_id) else {
            return Err(PostseasonError::InvalidInput(
                "automatic qualifier has no resume".to_owned(),
            ));
        };
        if !resume.eligible
            || resume.conference_id != bid.conference_id
            || !conferences.insert(&bid.conference_id)
            || !champions.insert(&bid.champion_id)
            || !fact_ids.insert(bid.source_fact_id.as_str())
        {
            return Err(PostseasonError::InvalidInput(
                "automatic bids must be unique, eligible conference champions".to_owned(),
            ));
        }
    }
    Ok(())
}

pub fn resume_rating(resume: &TeamResume, criteria: &crate::CommitteeCriteria) -> Score {
    let availability = if criteria.include_availability_context {
        u32::from(resume.availability_context.value())
            * u32::from(criteria.availability_context_weight)
    } else {
        0
    };
    let weighted = u32::from(resume.adjusted_efficiency.value())
        * u32::from(criteria.adjusted_efficiency_weight)
        + u32::from(resume.strength_of_schedule.value())
            * u32::from(criteria.strength_of_schedule_weight)
        + u32::from(resume.quality_wins.value()) * u32::from(criteria.quality_wins_weight)
        + u32::from(Score::MAX - resume.bad_losses.value()) * u32::from(criteria.bad_losses_weight)
        + u32::from(resume.road_neutral_performance.value())
            * u32::from(criteria.road_neutral_weight)
        + u32::from(resume.conference_performance.value())
            * u32::from(criteria.conference_performance_weight)
        + availability;
    Score::new((weighted / 1_000).min(u32::from(Score::MAX)) as u16)
        .expect("weighted resume is bounded")
}

fn explain_decision(
    resume: &TeamResume,
    rating: Score,
    status: SelectionStatus,
) -> Vec<ExplanationFactor> {
    let status_summary = match status {
        SelectionStatus::AutomaticBid => {
            "Conference championship secured an automatic national-tournament place."
        }
        SelectionStatus::AtLarge => {
            "The team ranked above the at-large cut line under the published criteria."
        }
        SelectionStatus::Secondary => {
            "The team missed the national cut and ranked inside the secondary field."
        }
        SelectionStatus::Out => {
            "The team ranked outside both configured postseason fields or was ineligible."
        }
    };
    vec![
        ExplanationFactor {
            code: "selection-status".to_owned(),
            impact: match status {
                SelectionStatus::AutomaticBid | SelectionStatus::AtLarge => 500,
                SelectionStatus::Secondary => 100,
                SelectionStatus::Out => -500,
            },
            summary: status_summary.to_owned(),
        },
        ExplanationFactor {
            code: "resume-rating".to_owned(),
            impact: (i32::from(rating.value()) - 500).clamp(-1_000, 1_000) as i16,
            summary: format!(
                "Published resume criteria produce a {} / 1000 committee rating.",
                rating.value()
            ),
        },
        ExplanationFactor {
            code: "resume-strength".to_owned(),
            impact: (i32::from(resume.adjusted_efficiency.value()) - 500).clamp(-1_000, 1_000)
                as i16,
            summary: "Adjusted efficiency is a major positive resume component.".to_owned(),
        },
        ExplanationFactor {
            code: "resume-weakness".to_owned(),
            impact: -(i32::from(resume.bad_losses.value()).clamp(0, 1_000) as i16),
            summary: "Bad losses reduce the resume without overriding all other criteria."
                .to_owned(),
        },
    ]
}
