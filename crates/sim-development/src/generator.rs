use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha8Rng;
use sim_models::{
    PlayerAttributes, PlayerId, PlayerTendencies, Rating, Scale100, parse_canonical_seed,
};

use crate::{
    DevelopmentError, DevelopmentScoutingReport, FreshmanClass, FreshmanClassInput,
    GeneratedFreshman, ProductionProjection, Score, ScoutedAttribute, ScoutingRequest,
    validate_schema, validate_text,
};

const FRESHMAN_CLASS_DIGEST_DOMAIN: &str = "cbb-dynasty/freshman-class/v1";
const FRESHMAN_GENERATOR_RNG_DOMAIN: &str = "cbb-dynasty/freshman-generator-rng/v1";
const SCOUTING_TRUTH_DIGEST_DOMAIN: &str = "cbb-dynasty/scouting-truth/v1";
const SCOUTING_REPORT_DIGEST_DOMAIN: &str = "cbb-dynasty/scouting-report/v1";
const SCOUTING_RNG_DOMAIN: &str = "cbb-dynasty/scouting-rng/v1";

pub fn generate_freshman_class(
    input: &FreshmanClassInput,
) -> Result<FreshmanClass, DevelopmentError> {
    validate_schema(input.schema_version)?;
    parse_canonical_seed(&input.save_seed)
        .map_err(|_| DevelopmentError::InvalidInput("save seed is not canonical".to_owned()))?;
    validate_text(&input.class_id, "class ID")?;
    if !(1..=500).contains(&input.size) {
        return Err(DevelopmentError::InvalidInput(
            "freshman class size must be 1-500".to_owned(),
        ));
    }

    let players = (0..input.size)
        .map(|index| generate_freshman(input, index))
        .collect::<Result<Vec<_>, _>>()?;
    let mut class = FreshmanClass {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        players,
        authoritative_digest: String::new(),
    };
    class.authoritative_digest = freshman_class_digest(&class)?;
    Ok(class)
}

pub fn freshman_class_digest(class: &FreshmanClass) -> Result<String, DevelopmentError> {
    digest(&(
        FRESHMAN_CLASS_DIGEST_DOMAIN,
        class.schema_version,
        &class.players,
    ))
}

pub fn verify_freshman_class_digest(class: &FreshmanClass) -> bool {
    freshman_class_digest(class).is_ok_and(|digest| digest == class.authoritative_digest)
}

pub fn scout_development_player(
    request: &ScoutingRequest,
) -> Result<DevelopmentScoutingReport, DevelopmentError> {
    validate_schema(request.schema_version)?;
    validate_schema(request.truth.schema_version)?;
    parse_canonical_seed(&request.save_seed)
        .map_err(|_| DevelopmentError::InvalidInput("save seed is not canonical".to_owned()))?;
    validate_text(&request.report_id, "report ID")?;
    if request.prior_evaluations > 100 {
        return Err(DevelopmentError::InvalidInput(
            "prior evaluations must be 0-100".to_owned(),
        ));
    }

    let truth_digest = scouting_truth_digest(&request.truth)?;
    let evaluation_sequence = request.prior_evaluations.saturating_add(1);
    let quality = (u32::from(request.evaluator_skill.value()) * 40
        + u32::from(request.film_quality.value()) * 25
        + u32::from(request.competition_translation.value()) * 20)
        / 100
        + u32::from(request.prior_evaluations.min(10)) * 15;
    let uncertainty = (22_i32 - i32::try_from(quality / 50).unwrap_or(0)).clamp(2, 22) as u8;
    let confidence = Score::new((350 + quality / 2).min(980) as u16)?;
    let mut rng = scouting_rng(request);
    let names_and_values = [
        ("finishing", request.truth.attributes.finishing.value()),
        ("midrange", request.truth.attributes.midrange.value()),
        ("threePoint", request.truth.attributes.three_point.value()),
        ("freeThrow", request.truth.attributes.free_throw.value()),
        (
            "ballHandling",
            request.truth.attributes.ball_handling.value(),
        ),
        ("passing", request.truth.attributes.passing.value()),
        (
            "perimeterDefense",
            request.truth.attributes.perimeter_defense.value(),
        ),
        (
            "interiorDefense",
            request.truth.attributes.interior_defense.value(),
        ),
        (
            "offensiveRebounding",
            request.truth.attributes.offensive_rebounding.value(),
        ),
        (
            "defensiveRebounding",
            request.truth.attributes.defensive_rebounding.value(),
        ),
        ("speed", request.truth.attributes.speed.value()),
        ("strength", request.truth.attributes.strength.value()),
        ("athleticism", request.truth.attributes.athleticism.value()),
        ("stamina", request.truth.attributes.stamina.value()),
        (
            "basketballIq",
            request.truth.attributes.basketball_iq.value(),
        ),
    ];
    let attributes = names_and_values
        .into_iter()
        .map(|(attribute, truth)| ScoutedAttribute {
            attribute: attribute.to_owned(),
            estimated_range: containing_range(truth, uncertainty, &mut rng),
            confidence,
        })
        .collect();
    let potential_range = containing_range(request.truth.potential_ceiling, uncertainty, &mut rng);
    let mut report = DevelopmentScoutingReport {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        player_id: request.truth.player_id.clone(),
        evaluation_sequence,
        attributes,
        potential_range,
        overall_confidence: confidence,
        truth_digest,
        report_digest: String::new(),
    };
    report.report_digest = scouting_report_digest(&report)?;
    Ok(report)
}

pub fn scouting_truth_digest(truth: &GeneratedFreshman) -> Result<String, DevelopmentError> {
    digest(&(SCOUTING_TRUTH_DIGEST_DOMAIN, truth))
}

pub fn scouting_report_digest(
    report: &DevelopmentScoutingReport,
) -> Result<String, DevelopmentError> {
    digest(&(
        SCOUTING_REPORT_DIGEST_DOMAIN,
        report.schema_version,
        &report.player_id,
        report.evaluation_sequence,
        &report.attributes,
        report.potential_range,
        report.overall_confidence,
        &report.truth_digest,
    ))
}

pub fn verify_scouting_report_digest(report: &DevelopmentScoutingReport) -> bool {
    scouting_report_digest(report).is_ok_and(|digest| digest == report.report_digest)
}

fn generate_freshman(
    input: &FreshmanClassInput,
    index: u16,
) -> Result<GeneratedFreshman, DevelopmentError> {
    let mut rng = freshman_rng(input, index);
    let rarity_roll = rng.random_range(0..10_000_u16);
    let (base, offsets) = if rarity_roll < 10 {
        (rng.random_range(96..=98), HISTORIC_OFFSETS.as_slice())
    } else if rarity_roll < 110 {
        (rng.random_range(91..=95), ELITE_OFFSETS.as_slice())
    } else {
        let base = (0..4)
            .map(|_| u16::from(rng.random_range(45..=89_u8)))
            .sum::<u16>()
            / 4;
        (base as u8, ORDINARY_OFFSETS.as_slice())
    };
    let offset_rotation = rng.random_range(0..offsets.len());
    let mut ratings = [base; 15];
    for (attribute_index, rating) in ratings.iter_mut().enumerate() {
        let offset = offsets[(attribute_index + offset_rotation) % offsets.len()];
        *rating = (i16::from(base) + i16::from(offset)).clamp(25, 99) as u8;
    }
    let attributes = attributes_from(ratings)?;
    let overall = attributes.average();
    let player_id = generated_player_id(input, index)?;
    let potential_ceiling = overall
        .saturating_add(rng.random_range(4..=14))
        .min(99)
        .max(overall);
    let tendencies = random_tendencies(&mut rng)?;
    let production_projection = ProductionProjection {
        minutes_per_game: ((overall.saturating_sub(42)) / 2).clamp(4, 32),
        usage: tendencies.usage.value().clamp(8, 32),
        scoring_efficiency: 410
            + u16::from(attributes.finishing.value())
            + u16::from(attributes.three_point.value()) / 2,
    };
    Ok(GeneratedFreshman {
        schema_version: crate::DEVELOPMENT_SCHEMA_VERSION,
        player_id,
        attributes,
        tendencies,
        overall,
        potential_ceiling,
        production_projection,
    })
}

fn freshman_rng(input: &FreshmanClassInput, index: u16) -> ChaCha8Rng {
    let mut hasher = blake3::Hasher::new();
    hasher.update(FRESHMAN_GENERATOR_RNG_DOMAIN.as_bytes());
    hasher.update(input.save_seed.as_bytes());
    hasher.update(input.class_id.as_bytes());
    hasher.update(&index.to_le_bytes());
    ChaCha8Rng::from_seed(*hasher.finalize().as_bytes())
}

fn scouting_rng(request: &ScoutingRequest) -> ChaCha8Rng {
    let mut hasher = blake3::Hasher::new();
    hasher.update(SCOUTING_RNG_DOMAIN.as_bytes());
    hasher.update(request.save_seed.as_bytes());
    hasher.update(request.report_id.as_bytes());
    hasher.update(request.truth.player_id.as_str().as_bytes());
    hasher.update(&request.prior_evaluations.to_le_bytes());
    ChaCha8Rng::from_seed(*hasher.finalize().as_bytes())
}

fn generated_player_id(
    input: &FreshmanClassInput,
    index: u16,
) -> Result<PlayerId, DevelopmentError> {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/freshman-player-id/v1");
    hasher.update(input.save_seed.as_bytes());
    hasher.update(input.class_id.as_bytes());
    hasher.update(&index.to_le_bytes());
    let digest = hasher.finalize().to_hex().to_string();
    PlayerId::new(format!("ply_{}", &digest[..16]))
        .map_err(|error| DevelopmentError::InvalidInput(error.to_string()))
}

fn attributes_from(values: [u8; 15]) -> Result<PlayerAttributes, DevelopmentError> {
    let mut ratings = values
        .into_iter()
        .map(rating)
        .collect::<Result<Vec<_>, _>>()?
        .into_iter();
    Ok(PlayerAttributes {
        finishing: ratings.next().expect("15 generated ratings"),
        midrange: ratings.next().expect("15 generated ratings"),
        three_point: ratings.next().expect("15 generated ratings"),
        free_throw: ratings.next().expect("15 generated ratings"),
        ball_handling: ratings.next().expect("15 generated ratings"),
        passing: ratings.next().expect("15 generated ratings"),
        perimeter_defense: ratings.next().expect("15 generated ratings"),
        interior_defense: ratings.next().expect("15 generated ratings"),
        offensive_rebounding: ratings.next().expect("15 generated ratings"),
        defensive_rebounding: ratings.next().expect("15 generated ratings"),
        speed: ratings.next().expect("15 generated ratings"),
        strength: ratings.next().expect("15 generated ratings"),
        athleticism: ratings.next().expect("15 generated ratings"),
        stamina: ratings.next().expect("15 generated ratings"),
        basketball_iq: ratings.next().expect("15 generated ratings"),
    })
}

fn random_tendencies(rng: &mut ChaCha8Rng) -> Result<PlayerTendencies, DevelopmentError> {
    let mut next = || scale(rng.random_range(18..=82));
    Ok(PlayerTendencies {
        usage: next()?,
        pass_versus_shoot: next()?,
        rim_frequency: next()?,
        midrange_frequency: next()?,
        three_point_frequency: next()?,
        catch_and_shoot: next()?,
        pull_up: next()?,
        drive_frequency: next()?,
        post_up_frequency: next()?,
        pick_and_roll_handler: next()?,
        pick_and_roll_screener: next()?,
        isolation_frequency: next()?,
        off_ball_movement: next()?,
        transition_aggression: next()?,
        offensive_rebound_aggression: next()?,
        on_ball_pressure: next()?,
        help_aggression: next()?,
        steal_attempts: next()?,
        block_attempts: next()?,
        foul_aggression: next()?,
        rebounding_commitment: next()?,
        switching_comfort: next()?,
    })
}

fn containing_range(truth: u8, uncertainty: u8, rng: &mut ChaCha8Rng) -> [u8; 2] {
    let left = rng.random_range(uncertainty / 3..=uncertainty);
    let right = uncertainty.saturating_mul(2).saturating_sub(left);
    [
        truth.saturating_sub(left).max(25),
        truth.saturating_add(right).min(99),
    ]
}

fn rating(value: u8) -> Result<Rating, DevelopmentError> {
    Rating::new(value)
        .map_err(|_| DevelopmentError::OutOfRange("generated rating", i32::from(value)))
}

fn scale(value: u8) -> Result<Scale100, DevelopmentError> {
    Scale100::new(value)
        .map_err(|_| DevelopmentError::OutOfRange("generated tendency", i32::from(value)))
}

fn digest(value: &impl serde::Serialize) -> Result<String, DevelopmentError> {
    let bytes = serde_json::to_vec(value)
        .map_err(|error| DevelopmentError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

const ORDINARY_OFFSETS: [i8; 15] = [-8, -7, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 7, 8];
const ELITE_OFFSETS: [i8; 15] = [-2, -2, -1, -1, -1, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2];
const HISTORIC_OFFSETS: [i8; 15] = [-1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1];
