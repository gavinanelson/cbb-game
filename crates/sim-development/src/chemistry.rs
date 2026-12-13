use std::collections::BTreeSet;

use crate::{
    ChemistryContext, ChemistryEffects, DevelopmentError, ExplanationFactor, LeadershipAssessment,
    LeadershipContext, LeadershipProfile, LeadershipStyle, LineupChemistry, PairFamiliarity, Score,
    validate_explanations, validate_schema,
};

pub fn recalculate_pair_familiarity(
    mut pair: PairFamiliarity,
) -> Result<PairFamiliarity, DevelopmentError> {
    validate_schema(pair.schema_version)?;
    let possession_signal = diminishing(pair.shared_possessions, 400, 700);
    let practice_signal = diminishing(u32::from(pair.shared_practices), 80, 140);
    let season_signal = u16::from(pair.shared_seasons).saturating_mul(20).min(60);
    let tactical_signal = pair.tactical_familiarity.value() / 10;
    let role_signal = pair.role_compatibility.value() / 20;
    let affinity_signal = pair.personal_affinity.value() / 25;
    let trust_signal = pair.communication_trust.value() / 20;
    let familiarity = possession_signal
        .saturating_add(practice_signal)
        .saturating_add(season_signal)
        .saturating_add(tactical_signal)
        .saturating_add(role_signal)
        .saturating_add(affinity_signal)
        .saturating_add(trust_signal)
        .min(Score::MAX);
    pair.familiarity = Score::new(familiarity)?;
    pair.explanations = vec![
        factor(
            "shared-possessions",
            possession_signal as i16,
            format!(
                "{} shared possessions provide the primary familiarity signal with diminishing returns.",
                pair.shared_possessions
            ),
        ),
        factor(
            "shared-practice",
            practice_signal as i16,
            format!(
                "{} shared practices add limited supporting familiarity.",
                pair.shared_practices
            ),
        ),
        factor(
            "communication-trust",
            trust_signal as i16,
            "Communication and trust support coordination without replacing shared floor time.",
        ),
    ];
    validate_explanations(&pair.explanations)?;
    Ok(pair)
}

pub fn assess_leadership(
    profiles: &[LeadershipProfile],
    context: &LeadershipContext,
) -> Result<LeadershipAssessment, DevelopmentError> {
    let unique_players = profiles
        .iter()
        .map(|profile| &profile.player_id)
        .collect::<BTreeSet<_>>();
    if profiles.len() > 30 || unique_players.len() != profiles.len() {
        return Err(DevelopmentError::InvalidInput(
            "leadership roster exceeds supported size or contains duplicate players".to_owned(),
        ));
    }
    let credible = profiles
        .iter()
        .filter(|profile| profile.influence.value() >= 600 && profile.presence.value() >= 55)
        .collect::<Vec<_>>();
    let styles = credible
        .iter()
        .map(|profile| profile.style)
        .collect::<BTreeSet<_>>();
    let has_organizer = styles.contains(&LeadershipStyle::VocalOrganizer)
        || styles.contains(&LeadershipStyle::TacticalCommunicator);
    let has_stabilizer = styles.contains(&LeadershipStyle::QuietExampleSetter)
        || styles.contains(&LeadershipStyle::EmotionalStabilizer)
        || styles.contains(&LeadershipStyle::SocialConnector);
    let influence_average = if credible.is_empty() {
        0
    } else {
        credible
            .iter()
            .map(|profile| u32::from(profile.influence.value()))
            .sum::<u32>()
            / credible.len() as u32
    };
    let complementary = u16::from(has_organizer && has_stabilizer);
    let organization = (250
        + i32::try_from(influence_average / 2).unwrap_or(0)
        + i32::from(complementary) * 160
        + if has_organizer { 90 } else { 0 })
    .clamp(0, 1_000);
    let emotional_stability = (260
        + i32::try_from(influence_average / 3).unwrap_or(0)
        + i32::from(complementary) * 190
        + if has_stabilizer { 110 } else { 0 })
    .clamp(0, 1_000);
    let conflict_recovery =
        (220 + i32::try_from(influence_average / 3).unwrap_or(0) + i32::from(complementary) * 200
            - i32::from(context.recent_adversity.value()) / 8)
            .clamp(0, 1_000);
    let late_game_composure =
        (organization + emotional_stability + i32::from(context.team_success.value())) / 3;

    let incompatible_alphas = profiles
        .iter()
        .filter(|profile| {
            profile.alpha_status
                && profile.presence.value() >= 80
                && profile.influence.value() >= 650
                && (profile.team_orientation.value() < 60
                    || profile.role_satisfaction.value() < 650)
        })
        .collect::<Vec<_>>();
    let alpha_tension = if incompatible_alphas.len() >= 3 {
        let average_role = incompatible_alphas
            .iter()
            .map(|profile| u32::from(profile.role_satisfaction.value()))
            .sum::<u32>()
            / incompatible_alphas.len() as u32;
        (280 + i32::from(context.usage_conflict.value()) / 3
            + (1_000 - i32::from(context.team_success.value())) / 5
            + (1_000 - i32::try_from(average_role).unwrap_or(1_000)) / 4)
            .clamp(0, 1_000)
    } else {
        80
    };
    let mut explanations = Vec::new();
    if credible.is_empty() {
        explanations.push(factor(
            "leadership-void",
            -240,
            "No player currently provides credible leadership influence.",
        ));
    } else if complementary == 1 {
        explanations.push(factor(
            "complementary-leadership",
            220,
            "Organizer and stabilizer styles provide complementary leadership coverage.",
        ));
    }
    if incompatible_alphas.len() >= 3 {
        explanations.push(factor(
            "conditional-alpha-tension",
            alpha_tension as i16,
            "Multiple high-Presence alpha leaders have conditional status tension driven by role, usage, and team success.",
        ));
    }
    explanations.push(factor(
        "leadership-is-contextual",
        0,
        "Leadership changes conflict recovery and composure; it never modifies every basketball attribute.",
    ));
    validate_explanations(&explanations)?;
    Ok(LeadershipAssessment {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        organization: Score::new(organization as u16)?,
        emotional_stability: Score::new(emotional_stability as u16)?,
        conflict_recovery: Score::new(conflict_recovery as u16)?,
        late_game_composure: Score::new(late_game_composure as u16)?,
        alpha_tension_risk: Score::new(alpha_tension as u16)?,
        explanations,
    })
}

pub fn calculate_lineup_chemistry(
    context: &ChemistryContext,
) -> Result<LineupChemistry, DevelopmentError> {
    let lineup = context.players.iter().collect::<BTreeSet<_>>();
    let unique_pairs = context
        .pair_familiarity
        .iter()
        .map(|pair| &pair.pair)
        .collect::<BTreeSet<_>>();
    if lineup.len() != 5
        || context.pair_familiarity.len() > 10
        || unique_pairs.len() != context.pair_familiarity.len()
        || context.leadership.schema_version != crate::DEVELOPMENT_SCHEMA_VERSION
        || context.pair_familiarity.iter().any(|pair| {
            !lineup.contains(&pair.pair.first)
                || !lineup.contains(&pair.pair.second)
                || pair.schema_version != crate::DEVELOPMENT_SCHEMA_VERSION
                || !recalculate_pair_familiarity(pair.clone())
                    .is_ok_and(|recalculated| recalculated.familiarity == pair.familiarity)
        })
    {
        return Err(DevelopmentError::InvalidInput(
            "lineup chemistry contains invalid players or pairs".to_owned(),
        ));
    }
    let (weighted_total, support_total) =
        context
            .pair_familiarity
            .iter()
            .fold((0_u64, 0_u64), |(total, support), pair| {
                let pair_support = 100
                    + u64::from(pair.shared_possessions.min(900))
                    + u64::from(pair.shared_practices.min(100));
                (
                    total + u64::from(pair.familiarity.value()) * pair_support,
                    support + pair_support,
                )
            });
    let weighted_pair = weighted_total.checked_div(support_total).unwrap_or(0) as u16;
    let leadership_balance = (u32::from(context.leadership.organization.value())
        + u32::from(context.leadership.emotional_stability.value())
        + u32::from(context.leadership.conflict_recovery.value()))
        / 3;
    let chemistry = (u32::from(weighted_pair) * 35
        + u32::from(context.system_familiarity.value()) * 15
        + u32::from(context.role_clarity.value()) * 15
        + u32::from(context.usage_compatibility.value()) * 10
        + u32::from(context.defensive_communication.value()) * 10
        + u32::from(context.current_morale.value()) * 5
        + u32::from(context.coach_trust.value()) * 5
        + leadership_balance * 5)
        / 100;
    let centered = chemistry as i32 - 500;
    let effects = ChemistryEffects {
        turnover_risk_basis_points: (-centered / 4).clamp(-250, 250) as i16,
        off_ball_timing_basis_points: (centered / 3).clamp(-250, 250) as i16,
        help_rotation_basis_points: (centered / 3).clamp(-250, 250) as i16,
        switching_basis_points: (centered / 4).clamp(-250, 250) as i16,
        transition_organization_basis_points: (centered / 4).clamp(-250, 250) as i16,
        late_game_composure_basis_points: ((i32::from(
            context.leadership.late_game_composure.value(),
        ) - 500)
            / 3)
        .clamp(-250, 250) as i16,
    };
    effects.validate()?;
    let explanations = vec![
        factor(
            "weighted-pair-familiarity",
            (i32::from(weighted_pair) - 500).clamp(-1_000, 1_000) as i16,
            "Pair familiarity is weighted by actual shared-floor and practice support.",
        ),
        factor(
            "system-and-role-clarity",
            ((u32::from(context.system_familiarity.value())
                + u32::from(context.role_clarity.value()))
                / 2) as i16
                - 500,
            "System familiarity and clear roles support coordinated actions.",
        ),
        factor(
            "bounded-specific-effects",
            0,
            "Chemistry affects only named coordination outcomes and is capped below talent effects.",
        ),
    ];
    validate_explanations(&explanations)?;
    Ok(LineupChemistry {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        players: context.players.clone(),
        chemistry: Score::new(chemistry.min(1_000) as u16)?,
        weighted_pair_familiarity: Score::new(weighted_pair)?,
        effects,
        explanations,
    })
}

fn diminishing(signal: u32, half_saturation: u32, maximum: u16) -> u16 {
    if signal == 0 {
        0
    } else {
        (u32::from(maximum) * signal / (signal + half_saturation)) as u16
    }
}

fn factor(code: impl Into<String>, impact: i16, summary: impl Into<String>) -> ExplanationFactor {
    ExplanationFactor {
        code: code.into(),
        impact,
        summary: summary.into(),
    }
}
