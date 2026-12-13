use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha8Rng;
use sim_models::{Rating, Scale100, parse_canonical_seed};

use crate::{
    DevelopmentCheckpointInput, DevelopmentCheckpointResult, DevelopmentDelta, DevelopmentError,
    DevelopmentPlayer, ExplanationFactor, SkillFocus, TendencyFocus, ThreePointProjection,
    validate_explanations, validate_schema, validate_text,
};

const DEVELOPMENT_DIGEST_DOMAIN: &str = "cbb-dynasty/development-checkpoint/v1";

pub fn resolve_development_checkpoint(
    input: &DevelopmentCheckpointInput,
) -> Result<DevelopmentCheckpointResult, DevelopmentError> {
    validate_development_input(input)?;
    let mut player = input.player.clone();
    let mut rng = development_rng(input);
    let quality = development_quality(input);
    let mut deltas = Vec::new();
    if let Some(focus) = input.plan.skill_focus {
        let before = skill_value(&player, focus);
        let ceiling = player.potential.true_ceiling;
        let gap = ceiling.saturating_sub(before);
        let probability = (u32::from(gap) * 65
            + u32::from(quality) * 4
            + u32::from(input.days) * 5
            + u32::from(input.plan.intensity.value()) * 2)
            .clamp(300, 9_500);
        let mut gain = u8::from(rng.random_range(0..10_000) < probability);
        if gap >= 8
            && quality >= 700
            && input.days >= 60
            && rng.random_range(0..10_000) < probability / 3
        {
            gain += 1;
        }
        let after = before.saturating_add(gain).min(ceiling).min(99);
        set_skill_value(&mut player, focus, after)?;
        if after != before {
            deltas.push(DevelopmentDelta {
                field: format!("ability.{focus:?}"),
                before,
                after,
                reason:
                    "Skill training converted development capacity into a bounded ability gain."
                        .to_owned(),
            });
        }
    }
    if let Some(focus) = input.plan.tendency_focus {
        let before = tendency_value(&player, focus);
        let step = (1 + quality / 400 + input.days.min(120) / 60).min(4) as u8;
        let after = tendency_target(before, focus, step);
        set_tendency_value(&mut player, focus, after)?;
        if after != before {
            deltas.push(DevelopmentDelta {
                field: format!("tendency.{focus:?}"),
                before,
                after,
                reason:
                    "Tendency training changes behavior gradually without changing shot ability."
                        .to_owned(),
            });
        }
    }
    let physical_load = i32::from(input.plan.intensity.value()) / 7 + i32::from(input.days) / 4
        - i32::from(input.plan.recovery_emphasis.value()) / 8
        - i32::from(input.plan.conditioning_emphasis.value()) / 15;
    player.availability.short_term_fatigue = player
        .availability
        .short_term_fatigue
        .adjusted(physical_load);
    player.availability.long_term_workload = player
        .availability
        .long_term_workload
        .adjusted(physical_load / 2);
    player.potential.confidence = player
        .potential
        .confidence
        .adjusted(i32::from(input.days) / 3 + i32::from(input.practice_quality.value()) / 50);
    let current_width =
        player.potential.staff_range[1].saturating_sub(player.potential.staff_range[0]);
    if current_width > 4 && input.days >= 30 {
        player.potential.staff_range[0] = player.potential.staff_range[0].saturating_add(1);
        player.potential.staff_range[1] = player.potential.staff_range[1].saturating_sub(1);
    }
    let explanations = vec![
        factor(
            "development-quality",
            i16::try_from(quality).unwrap_or(1_000),
            "Drive, coachability, coaching, practice, facilities, experience, morale, and trust determine development efficiency.",
        ),
        factor(
            "ability-tendency-separation",
            0,
            "Ability and tendency focuses resolve through separate fields and deltas.",
        ),
        factor(
            "training-load",
            (-physical_load).clamp(-1_000, 1_000) as i16,
            "Training intensity creates fatigue and workload tradeoffs unless recovery offsets it.",
        ),
    ];
    validate_explanations(&explanations)?;
    let mut result = DevelopmentCheckpointResult {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        player,
        deltas,
        explanations,
        authoritative_digest: String::new(),
    };
    result.authoritative_digest = development_checkpoint_digest(&result)?;
    Ok(result)
}

pub fn development_checkpoint_digest(
    result: &DevelopmentCheckpointResult,
) -> Result<String, DevelopmentError> {
    let bytes = serde_json::to_vec(&(
        DEVELOPMENT_DIGEST_DOMAIN,
        result.schema_version,
        &result.player,
        &result.deltas,
        &result.explanations,
    ))
    .map_err(|error| DevelopmentError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

pub fn verify_development_checkpoint_digest(result: &DevelopmentCheckpointResult) -> bool {
    development_checkpoint_digest(result).is_ok_and(|digest| digest == result.authoritative_digest)
}

#[must_use]
pub fn project_three_point_profile(player: &DevelopmentPlayer) -> ThreePointProjection {
    ThreePointProjection {
        attempts_per_100_possessions: 3 + u16::from(
            player.tendencies.three_point_frequency.value(),
        ) * 37
            / 100,
        make_percentage_permille: 160 + u16::from(player.attributes.three_point.value()) * 3,
    }
}

fn validate_development_input(input: &DevelopmentCheckpointInput) -> Result<(), DevelopmentError> {
    validate_schema(input.schema_version)?;
    validate_schema(input.player.schema_version)?;
    parse_canonical_seed(&input.save_seed)
        .map_err(|_| DevelopmentError::InvalidInput("save seed is not canonical".to_owned()))?;
    validate_text(&input.season_id, "season ID")?;
    validate_text(&input.checkpoint_id, "checkpoint ID")?;
    if !(17..=30).contains(&input.player.age)
        || !(25..=99).contains(&input.player.potential.true_ceiling)
        || input.player.potential.staff_range[0] > input.player.potential.staff_range[1]
        || input.player.potential.staff_range[1] > 99
        || input.days == 0
        || input.days > 180
    {
        return Err(DevelopmentError::InvalidInput(
            "player age, potential, or checkpoint duration is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn development_quality(input: &DevelopmentCheckpointInput) -> u16 {
    let personality = &input.player.personality;
    let coaching = u32::from(input.coach_development.value()) * 10;
    (((u32::from(personality.drive.value()) * 10 * 18
        + u32::from(personality.coachability.value()) * 10 * 18
        + coaching * 16
        + u32::from(input.practice_quality.value()) * 14
        + u32::from(input.facility_quality.value()) * 10
        + u32::from(input.game_experience.value()) * 8
        + u32::from(input.morale.value()) * 8
        + u32::from(input.coach_trust.value()) * 8)
        / 100)
        .min(1_000)) as u16
}

fn development_rng(input: &DevelopmentCheckpointInput) -> ChaCha8Rng {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/development-rng/v1");
    hasher.update(input.save_seed.as_bytes());
    hasher.update(input.season_id.as_bytes());
    hasher.update(input.player.player_id.as_str().as_bytes());
    hasher.update(input.checkpoint_id.as_bytes());
    ChaCha8Rng::from_seed(*hasher.finalize().as_bytes())
}

fn skill_value(player: &DevelopmentPlayer, focus: SkillFocus) -> u8 {
    match focus {
        SkillFocus::Finishing => player.attributes.finishing.value(),
        SkillFocus::Midrange => player.attributes.midrange.value(),
        SkillFocus::ThreePoint => player.attributes.three_point.value(),
        SkillFocus::BallHandling => player.attributes.ball_handling.value(),
        SkillFocus::Passing => player.attributes.passing.value(),
        SkillFocus::PerimeterDefense => player.attributes.perimeter_defense.value(),
        SkillFocus::InteriorDefense => player.attributes.interior_defense.value(),
        SkillFocus::OffensiveRebounding => player.attributes.offensive_rebounding.value(),
        SkillFocus::DefensiveRebounding => player.attributes.defensive_rebounding.value(),
        SkillFocus::Athleticism => player.attributes.athleticism.value(),
        SkillFocus::Strength => player.attributes.strength.value(),
        SkillFocus::Stamina => player.attributes.stamina.value(),
        SkillFocus::BasketballIq => player.attributes.basketball_iq.value(),
    }
}

fn set_skill_value(
    player: &mut DevelopmentPlayer,
    focus: SkillFocus,
    value: u8,
) -> Result<(), DevelopmentError> {
    let rating = Rating::new(value)
        .map_err(|_| DevelopmentError::OutOfRange("basketball ability", i32::from(value)))?;
    match focus {
        SkillFocus::Finishing => player.attributes.finishing = rating,
        SkillFocus::Midrange => player.attributes.midrange = rating,
        SkillFocus::ThreePoint => player.attributes.three_point = rating,
        SkillFocus::BallHandling => player.attributes.ball_handling = rating,
        SkillFocus::Passing => player.attributes.passing = rating,
        SkillFocus::PerimeterDefense => player.attributes.perimeter_defense = rating,
        SkillFocus::InteriorDefense => player.attributes.interior_defense = rating,
        SkillFocus::OffensiveRebounding => player.attributes.offensive_rebounding = rating,
        SkillFocus::DefensiveRebounding => player.attributes.defensive_rebounding = rating,
        SkillFocus::Athleticism => player.attributes.athleticism = rating,
        SkillFocus::Strength => player.attributes.strength = rating,
        SkillFocus::Stamina => player.attributes.stamina = rating,
        SkillFocus::BasketballIq => player.attributes.basketball_iq = rating,
    }
    Ok(())
}

fn tendency_value(player: &DevelopmentPlayer, focus: TendencyFocus) -> u8 {
    match focus {
        TendencyFocus::MoreThreePointAttempts | TendencyFocus::FewerThreePointAttempts => {
            player.tendencies.three_point_frequency.value()
        }
        TendencyFocus::MorePassing => player.tendencies.pass_versus_shoot.value(),
        TendencyFocus::LessMidrange => player.tendencies.midrange_frequency.value(),
        TendencyFocus::MoreRimPressure => player.tendencies.rim_frequency.value(),
        TendencyFocus::LessDefensiveAggression => player.tendencies.foul_aggression.value(),
        TendencyFocus::MoreTransition => player.tendencies.transition_aggression.value(),
    }
}

fn tendency_target(before: u8, focus: TendencyFocus, step: u8) -> u8 {
    match focus {
        TendencyFocus::FewerThreePointAttempts
        | TendencyFocus::LessMidrange
        | TendencyFocus::LessDefensiveAggression => before.saturating_sub(step),
        _ => before.saturating_add(step).min(100),
    }
}

fn set_tendency_value(
    player: &mut DevelopmentPlayer,
    focus: TendencyFocus,
    value: u8,
) -> Result<(), DevelopmentError> {
    let tendency = Scale100::new(value)
        .map_err(|_| DevelopmentError::OutOfRange("player tendency", i32::from(value)))?;
    match focus {
        TendencyFocus::MoreThreePointAttempts | TendencyFocus::FewerThreePointAttempts => {
            player.tendencies.three_point_frequency = tendency;
        }
        TendencyFocus::MorePassing => player.tendencies.pass_versus_shoot = tendency,
        TendencyFocus::LessMidrange => player.tendencies.midrange_frequency = tendency,
        TendencyFocus::MoreRimPressure => player.tendencies.rim_frequency = tendency,
        TendencyFocus::LessDefensiveAggression => player.tendencies.foul_aggression = tendency,
        TendencyFocus::MoreTransition => player.tendencies.transition_aggression = tendency,
    }
    Ok(())
}

fn factor(code: impl Into<String>, impact: i16, summary: impl Into<String>) -> ExplanationFactor {
    ExplanationFactor {
        code: code.into(),
        impact,
        summary: summary.into(),
    }
}
