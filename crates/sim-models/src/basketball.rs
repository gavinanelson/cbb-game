use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde::{Deserialize, Deserializer, Serialize};
use thiserror::Error;

use crate::{
    CoachId, PlayerId, ProgramId, RNG_VERSION, RulesetSnapshot, StableIdError, UniverseSnapshot,
    parse_canonical_seed,
};

pub const PLAYER_SCHEMA_VERSION: u16 = 1;
pub const COACH_SCHEMA_VERSION: u16 = 1;
pub const ROSTER_SCHEMA_VERSION: u16 = 1;
pub const ROTATION_SCHEMA_VERSION: u16 = 1;
pub const BASKETBALL_SCHEMA_VERSION: u16 = 1;
pub const BASKETBALL_GENERATOR_VERSION: &str = "basketball-generator-v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(transparent)]
pub struct Rating(u8);

impl Rating {
    pub fn new(value: u8) -> Result<Self, BasketballModelError> {
        if !(25..=99).contains(&value) {
            return Err(BasketballModelError::InvalidRating(value));
        }
        Ok(Self(value))
    }

    #[must_use]
    pub const fn value(self) -> u8 {
        self.0
    }
}

impl<'de> Deserialize<'de> for Rating {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = u8::deserialize(deserializer)?;
        Self::new(value).map_err(serde::de::Error::custom)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(transparent)]
pub struct Scale100(u8);

impl Scale100 {
    pub fn new(value: u8) -> Result<Self, BasketballModelError> {
        if value > 100 {
            return Err(BasketballModelError::InvalidScale100(value));
        }
        Ok(Self(value))
    }

    #[must_use]
    pub const fn value(self) -> u8 {
        self.0
    }
}

impl<'de> Deserialize<'de> for Scale100 {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = u8::deserialize(deserializer)?;
        Self::new(value).map_err(serde::de::Error::custom)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Position {
    PointGuard,
    ShootingGuard,
    SmallForward,
    PowerForward,
    Center,
}

impl Position {
    pub const ALL: [Self; 5] = [
        Self::PointGuard,
        Self::ShootingGuard,
        Self::SmallForward,
        Self::PowerForward,
        Self::Center,
    ];
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerPositions {
    pub primary: Position,
    pub secondary: Vec<Position>,
}

impl PlayerPositions {
    #[must_use]
    pub fn can_play(&self, position: Position) -> bool {
        self.primary == position || self.secondary.contains(&position)
    }

    fn validate(&self) -> Result<(), BasketballModelError> {
        let unique = self.secondary.iter().copied().collect::<BTreeSet<_>>();
        if unique.len() != self.secondary.len() || unique.contains(&self.primary) {
            return Err(BasketballModelError::InvalidPlayer(
                "secondary positions must be unique and differ from primary".to_owned(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DominantHand {
    Left,
    Right,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerIdentity {
    pub first_name: String,
    pub last_name: String,
    pub home_region: String,
    pub country: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerMeasurements {
    pub height_inches: u8,
    pub weight_pounds: u16,
    pub wingspan_inches: u8,
    pub dominant_hand: DominantHand,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerAttributes {
    pub finishing: Rating,
    pub midrange: Rating,
    pub three_point: Rating,
    pub free_throw: Rating,
    pub ball_handling: Rating,
    pub passing: Rating,
    pub perimeter_defense: Rating,
    pub interior_defense: Rating,
    pub offensive_rebounding: Rating,
    pub defensive_rebounding: Rating,
    pub speed: Rating,
    pub strength: Rating,
    pub athleticism: Rating,
    pub stamina: Rating,
    pub basketball_iq: Rating,
}

impl PlayerAttributes {
    #[must_use]
    pub fn values(&self) -> [Rating; 15] {
        [
            self.finishing,
            self.midrange,
            self.three_point,
            self.free_throw,
            self.ball_handling,
            self.passing,
            self.perimeter_defense,
            self.interior_defense,
            self.offensive_rebounding,
            self.defensive_rebounding,
            self.speed,
            self.strength,
            self.athleticism,
            self.stamina,
            self.basketball_iq,
        ]
    }

    #[must_use]
    pub fn average(&self) -> u8 {
        let total = self
            .values()
            .iter()
            .map(|rating| u16::from(rating.value()))
            .sum::<u16>();
        (total / 15) as u8
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerTendencies {
    pub usage: Scale100,
    pub pass_versus_shoot: Scale100,
    pub rim_frequency: Scale100,
    pub midrange_frequency: Scale100,
    pub three_point_frequency: Scale100,
    pub catch_and_shoot: Scale100,
    pub pull_up: Scale100,
    pub drive_frequency: Scale100,
    pub post_up_frequency: Scale100,
    pub pick_and_roll_handler: Scale100,
    pub pick_and_roll_screener: Scale100,
    pub isolation_frequency: Scale100,
    pub off_ball_movement: Scale100,
    pub transition_aggression: Scale100,
    pub offensive_rebound_aggression: Scale100,
    pub on_ball_pressure: Scale100,
    pub help_aggression: Scale100,
    pub steal_attempts: Scale100,
    pub block_attempts: Scale100,
    pub foul_aggression: Scale100,
    pub rebounding_commitment: Scale100,
    pub switching_comfort: Scale100,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SkillArchetype {
    FloorGeneral,
    ShotCreatingGuard,
    MovementShooter,
    ThreeAndDGuard,
    SlashingWing,
    ThreeAndDWing,
    PointForward,
    Connector,
    StretchForward,
    InteriorScorer,
    PostHub,
    RimProtector,
    MobileDefensiveBig,
    ReboundingBig,
    EnergyBig,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PersonalityArchetype {
    CultureSetter,
    VocalAlpha,
    QuietLeader,
    TeamFirstVeteran,
    LoyalDeveloper,
    IndependentStar,
    OpportunitySeeker,
    MoneyMotivatedProspect,
    VolatileCompetitor,
    LowMaintenanceRolePlayer,
    SocialConnector,
    ReservedSpecialist,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerPersonality {
    pub drive: Scale100,
    pub team_orientation: Scale100,
    pub stability: Scale100,
    pub coachability: Scale100,
    pub presence: Scale100,
    pub archetype: PersonalityArchetype,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClassYear {
    Freshman,
    Sophomore,
    Junior,
    Senior,
    Graduate,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EligibilityStatus {
    Eligible,
    Redshirting,
    Ineligible,
    Exhausted,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerEligibility {
    pub class_year: ClassYear,
    pub seasons_played: u8,
    pub remaining_seasons: u8,
    pub redshirt_used: bool,
    pub academic_eligible: bool,
    pub transfer_eligible: bool,
    pub status: EligibilityStatus,
}

impl PlayerEligibility {
    #[must_use]
    pub fn can_compete(&self) -> bool {
        self.status == EligibilityStatus::Eligible
            && self.remaining_seasons > 0
            && self.academic_eligible
            && self.transfer_eligible
    }

    fn validate(&self) -> Result<(), BasketballModelError> {
        if self.seasons_played > 5
            || self.remaining_seasons > 5
            || self.seasons_played + self.remaining_seasons > 5
            || (self.status == EligibilityStatus::Exhausted && self.remaining_seasons != 0)
            || (self.status == EligibilityStatus::Eligible && !self.can_compete())
        {
            return Err(BasketballModelError::InvalidPlayer(
                "eligibility counters and status are inconsistent".to_owned(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Availability {
    Available,
    Limited,
    Out,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InjuryBodyArea {
    Head,
    Torso,
    Shoulder,
    Arm,
    Hand,
    Hip,
    Leg,
    Knee,
    Ankle,
    Foot,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Injury {
    pub name: String,
    pub body_area: InjuryBodyArea,
    pub severity: u8,
    pub estimated_return_days: [u16; 2],
    pub recurrence_risk: Scale100,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerHealth {
    pub availability: Availability,
    pub durability: Scale100,
    pub short_term_fatigue: Scale100,
    pub long_term_workload: Scale100,
    pub injury: Option<Injury>,
}

impl PlayerHealth {
    #[must_use]
    pub fn can_compete(&self) -> bool {
        self.availability != Availability::Out
    }

    fn validate(&self) -> Result<(), BasketballModelError> {
        if let Some(injury) = &self.injury {
            validate_text(&injury.name, 120)?;
            if !(1..=5).contains(&injury.severity)
                || injury.estimated_return_days[0] > injury.estimated_return_days[1]
            {
                return Err(BasketballModelError::InvalidPlayer(
                    "injury severity or return range is invalid".to_owned(),
                ));
            }
        }
        if self.availability == Availability::Out && self.injury.is_none() {
            return Err(BasketballModelError::InvalidPlayer(
                "an unavailable player requires an injury record".to_owned(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Player {
    pub schema_version: u16,
    pub id: PlayerId,
    pub identity: PlayerIdentity,
    pub measurements: PlayerMeasurements,
    pub positions: PlayerPositions,
    pub attributes: PlayerAttributes,
    pub tendencies: PlayerTendencies,
    pub archetype: SkillArchetype,
    pub personality: PlayerPersonality,
    pub eligibility: PlayerEligibility,
    pub health: PlayerHealth,
}

impl Player {
    pub fn validate(&self) -> Result<(), BasketballModelError> {
        if self.schema_version != PLAYER_SCHEMA_VERSION {
            return Err(BasketballModelError::UnsupportedSchema {
                model: "player",
                found: self.schema_version,
            });
        }
        validate_text(&self.identity.first_name, 80)?;
        validate_text(&self.identity.last_name, 80)?;
        validate_text(&self.identity.home_region, 120)?;
        validate_text(&self.identity.country, 80)?;
        let height = u16::from(self.measurements.height_inches);
        let wingspan = u16::from(self.measurements.wingspan_inches);
        if !(60..=96).contains(&self.measurements.height_inches)
            || !(120..=400).contains(&self.measurements.weight_pounds)
            || wingspan + 4 < height
            || wingspan > height + 20
        {
            return Err(BasketballModelError::InvalidPlayer(
                "measurements are outside supported college ranges".to_owned(),
            ));
        }
        self.positions.validate()?;
        self.eligibility.validate()?;
        self.health.validate()?;
        Ok(())
    }

    #[must_use]
    pub fn can_compete(&self) -> bool {
        self.eligibility.can_compete() && self.health.can_compete()
    }

    #[must_use]
    pub fn can_play(&self, position: Position) -> bool {
        self.positions.can_play(position) && self.can_compete()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CoachAttributes {
    pub recruiting_relationships: Rating,
    pub talent_evaluation: Rating,
    pub player_development: Rating,
    pub offensive_coaching: Rating,
    pub defensive_coaching: Rating,
    pub game_management: Rating,
    pub adaptability: Rating,
    pub motivation_and_culture: Rating,
    pub fundraising_and_donor_influence: Rating,
    pub media_and_reputation_management: Rating,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OffensiveSystem {
    Balanced,
    Motion,
    FiveOut,
    FourOutOneIn,
    PickAndRollHeavy,
    PostFocused,
    TransitionHeavy,
    PrincetonStyle,
    IsolationHeavy,
    DriveAndKick,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DefensiveSystem {
    StandardMan,
    SwitchHeavyMan,
    DropCoverage,
    AggressiveHedge,
    PackLine,
    TwoThreeZone,
    ThreeTwoZone,
    OneThreeOneZone,
    MatchupZone,
    FullCourtPressure,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PacePreference {
    Deliberate,
    Balanced,
    Fast,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Coach {
    pub schema_version: u16,
    pub id: CoachId,
    pub first_name: String,
    pub last_name: String,
    pub attributes: CoachAttributes,
    pub preferred_offense: OffensiveSystem,
    pub preferred_defense: DefensiveSystem,
    pub pace_preference: PacePreference,
    pub risk_tolerance: Scale100,
}

impl Coach {
    pub fn validate(&self) -> Result<(), BasketballModelError> {
        if self.schema_version != COACH_SCHEMA_VERSION {
            return Err(BasketballModelError::UnsupportedSchema {
                model: "coach",
                found: self.schema_version,
            });
        }
        validate_text(&self.first_name, 80)?;
        validate_text(&self.last_name, 80)?;
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramRoster {
    pub schema_version: u16,
    pub program_id: ProgramId,
    pub head_coach_id: CoachId,
    pub player_ids: Vec<PlayerId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PositionMinutes {
    pub position: Position,
    pub minutes: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RotationAssignment {
    pub player_id: PlayerId,
    pub position_minutes: Vec<PositionMinutes>,
    pub total_minutes: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RotationPlan {
    pub schema_version: u16,
    pub program_id: ProgramId,
    pub regulation_minutes: u16,
    pub assignments: Vec<RotationAssignment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coaching: Option<crate::RotationCoaching>,
}

impl RotationPlan {
    pub fn validate(
        &self,
        roster: &ProgramRoster,
        players: &[Player],
        ruleset: &RulesetSnapshot,
    ) -> Result<(), BasketballModelError> {
        let mut player_map = HashMap::with_capacity(players.len());
        for player in players {
            player_map.insert(&player.id, player);
        }
        validate_rotation(self, roster, &player_map, ruleset)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BasketballSnapshot {
    pub schema_version: u16,
    pub generator_version: String,
    pub rng_version: String,
    pub generator_seed: String,
    pub revision: u64,
    pub players: Vec<Player>,
    pub coaches: Vec<Coach>,
    pub rosters: Vec<ProgramRoster>,
    pub rotations: Vec<RotationPlan>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub newcomer_records: Vec<BasketballNewcomerRecord>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BasketballRecruitingPool {
    HighSchool,
    TransferPortal,
    JuniorCollege,
    International,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum BasketballNewcomerSource {
    Recruited {
        prospect_id: String,
        pool: BasketballRecruitingPool,
    },
    WalkOnContingency {
        vacated_by: PlayerId,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BasketballNewcomerRecord {
    pub player_id: PlayerId,
    pub program_id: ProgramId,
    pub season_year: u16,
    pub source: BasketballNewcomerSource,
}

impl BasketballSnapshot {
    #[must_use]
    pub fn canonicalize(mut self) -> Self {
        self.players.sort_by(|left, right| left.id.cmp(&right.id));
        self.coaches.sort_by(|left, right| left.id.cmp(&right.id));
        for roster in &mut self.rosters {
            roster.player_ids.sort();
        }
        self.rosters
            .sort_by(|left, right| left.program_id.cmp(&right.program_id));
        for rotation in &mut self.rotations {
            for assignment in &mut rotation.assignments {
                assignment
                    .position_minutes
                    .sort_by_key(|minutes| minutes.position);
            }
            rotation
                .assignments
                .sort_by(|left, right| left.player_id.cmp(&right.player_id));
        }
        self.rotations
            .sort_by(|left, right| left.program_id.cmp(&right.program_id));
        self.newcomer_records
            .sort_by(|left, right| left.player_id.cmp(&right.player_id));
        self
    }

    pub fn validate(
        &self,
        universe: &UniverseSnapshot,
        ruleset: &RulesetSnapshot,
    ) -> Result<(), BasketballModelError> {
        if self.schema_version != BASKETBALL_SCHEMA_VERSION {
            return Err(BasketballModelError::UnsupportedSchema {
                model: "basketball",
                found: self.schema_version,
            });
        }
        if self.generator_version != BASKETBALL_GENERATOR_VERSION
            || self.rng_version != RNG_VERSION
            || parse_canonical_seed(&self.generator_seed).is_err()
            || self.generator_seed != universe.generator_seed
        {
            return Err(BasketballModelError::InvalidSnapshot(
                "generator version, RNG, or seed is inconsistent".to_owned(),
            ));
        }
        universe
            .validate()
            .map_err(|error| BasketballModelError::InvalidSnapshot(error.to_string()))?;
        ruleset
            .validate()
            .map_err(|error| BasketballModelError::InvalidSnapshot(error.to_string()))?;
        if !strictly_sorted_by(&self.players, |player| &player.id)
            || !strictly_sorted_by(&self.coaches, |coach| &coach.id)
            || !strictly_sorted_by(&self.rosters, |roster| &roster.program_id)
            || !strictly_sorted_by(&self.rotations, |rotation| &rotation.program_id)
            || !strictly_sorted_by(&self.newcomer_records, |record| &record.player_id)
        {
            return Err(BasketballModelError::InvalidSnapshot(
                "basketball collections must use canonical stable-ID order".to_owned(),
            ));
        }
        for player in &self.players {
            player.validate()?;
        }
        for coach in &self.coaches {
            coach.validate()?;
        }

        let mut players = HashMap::with_capacity(self.players.len());
        for player in &self.players {
            players.insert(&player.id, player);
        }
        let mut coaches = HashMap::with_capacity(self.coaches.len());
        for coach in &self.coaches {
            coaches.insert(&coach.id, coach);
        }
        if players.len() != self.players.len() || coaches.len() != self.coaches.len() {
            return Err(BasketballModelError::InvalidSnapshot(
                "player and coach IDs must be unique".to_owned(),
            ));
        }
        let universe_programs = universe
            .programs
            .iter()
            .map(|program| &program.id)
            .collect::<HashSet<_>>();
        let roster_programs = self
            .rosters
            .iter()
            .map(|roster| &roster.program_id)
            .collect::<HashSet<_>>();
        let rotation_programs = self
            .rotations
            .iter()
            .map(|rotation| &rotation.program_id)
            .collect::<HashSet<_>>();
        if universe_programs != roster_programs || universe_programs != rotation_programs {
            return Err(BasketballModelError::InvalidSnapshot(
                "every universe program requires exactly one roster and rotation".to_owned(),
            ));
        }

        let mut rostered_players = HashSet::with_capacity(self.players.len());
        let mut assigned_coaches = HashSet::with_capacity(self.coaches.len());
        for roster in &self.rosters {
            if roster.schema_version != ROSTER_SCHEMA_VERSION
                || roster.player_ids.len() < usize::from(ruleset.roster.minimum_players)
                || roster.player_ids.len() > usize::from(ruleset.roster.maximum_players)
                || !strictly_sorted(&roster.player_ids)
                || !coaches.contains_key(&roster.head_coach_id)
                || !assigned_coaches.insert(&roster.head_coach_id)
            {
                return Err(BasketballModelError::InvalidRoster(
                    roster.program_id.clone(),
                ));
            }
            for player_id in &roster.player_ids {
                if !players.contains_key(player_id) || !rostered_players.insert(player_id) {
                    return Err(BasketballModelError::InvalidRoster(
                        roster.program_id.clone(),
                    ));
                }
            }
        }
        if rostered_players.len() != players.len() || assigned_coaches.len() != coaches.len() {
            return Err(BasketballModelError::InvalidSnapshot(
                "every generated player and coach must belong to exactly one program".to_owned(),
            ));
        }

        let mut rosters = HashMap::with_capacity(self.rosters.len());
        for roster in &self.rosters {
            rosters.insert(&roster.program_id, roster);
        }
        for record in &self.newcomer_records {
            if !(2020..=9_999).contains(&record.season_year)
                || !players.contains_key(&record.player_id)
                || !rosters.get(&record.program_id).is_some_and(|roster| {
                    roster.player_ids.binary_search(&record.player_id).is_ok()
                })
                || matches!(
                    &record.source,
                    BasketballNewcomerSource::Recruited { prospect_id, .. }
                        if validate_text(prospect_id, 64).is_err()
                )
            {
                return Err(BasketballModelError::InvalidSnapshot(
                    "newcomer provenance must identify one rostered player and a valid explicit source"
                        .to_owned(),
                ));
            }
        }
        for rotation in &self.rotations {
            validate_rotation(
                rotation,
                rosters
                    .get(&rotation.program_id)
                    .expect("roster program set checked"),
                &players,
                ruleset,
            )?;
        }
        Ok(())
    }
}

fn validate_rotation(
    rotation: &RotationPlan,
    roster: &ProgramRoster,
    players: &HashMap<&PlayerId, &Player>,
    ruleset: &RulesetSnapshot,
) -> Result<(), BasketballModelError> {
    let regulation_minutes =
        u16::from(ruleset.game.regulation_periods) * u16::from(ruleset.game.period_minutes);
    if rotation.schema_version != ROTATION_SCHEMA_VERSION
        || rotation.program_id != roster.program_id
        || rotation.regulation_minutes != regulation_minutes
        || rotation.assignments.is_empty()
        || !strictly_sorted_by(&rotation.assignments, |assignment| &assignment.player_id)
    {
        return Err(BasketballModelError::InvalidRotation(
            rotation.program_id.clone(),
        ));
    }
    let roster_players = roster.player_ids.iter().collect::<BTreeSet<_>>();
    let mut position_totals = BTreeMap::<Position, u32>::new();
    let mut plan_total = 0_u32;
    for assignment in &rotation.assignments {
        let Some(player) = players.get(&assignment.player_id) else {
            return Err(BasketballModelError::InvalidRotation(
                rotation.program_id.clone(),
            ));
        };
        if !roster_players.contains(&assignment.player_id)
            || assignment.total_minutes == 0
            || assignment.total_minutes > regulation_minutes
            || !strictly_sorted_by(&assignment.position_minutes, |minutes| &minutes.position)
        {
            return Err(BasketballModelError::InvalidRotation(
                rotation.program_id.clone(),
            ));
        }
        let assignment_total = assignment
            .position_minutes
            .iter()
            .map(|minutes| u32::from(minutes.minutes))
            .sum::<u32>();
        if assignment_total != u32::from(assignment.total_minutes) {
            return Err(BasketballModelError::InvalidRotation(
                rotation.program_id.clone(),
            ));
        }
        for minutes in &assignment.position_minutes {
            if minutes.minutes == 0 || !player.can_compete() {
                return Err(BasketballModelError::InvalidRotation(
                    rotation.program_id.clone(),
                ));
            }
            *position_totals.entry(minutes.position).or_default() += u32::from(minutes.minutes);
        }
        plan_total += u32::from(assignment.total_minutes);
    }
    let regulation_minutes = u32::from(regulation_minutes);
    if Position::ALL
        .iter()
        .any(|position| position_totals.get(position) != Some(&regulation_minutes))
        || plan_total != regulation_minutes * 5
        || !rotation
            .valid_coaching(|id, _| players.get(id).is_some_and(|player| player.can_compete()))
    {
        return Err(BasketballModelError::InvalidRotation(
            rotation.program_id.clone(),
        ));
    }
    Ok(())
}

fn strictly_sorted<T: Ord>(items: &[T]) -> bool {
    items.windows(2).all(|window| window[0] < window[1])
}

fn strictly_sorted_by<T, K: Ord>(items: &[T], key: impl for<'a> Fn(&'a T) -> &'a K) -> bool {
    items
        .windows(2)
        .all(|window| key(&window[0]) < key(&window[1]))
}

fn validate_text(value: &str, max_length: usize) -> Result<(), BasketballModelError> {
    if value.trim().is_empty() || value.len() > max_length || value.chars().any(char::is_control) {
        return Err(BasketballModelError::InvalidText);
    }
    Ok(())
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum BasketballModelError {
    #[error("unsupported {model} schema version {found}")]
    UnsupportedSchema { model: &'static str, found: u16 },
    #[error("rating {0} is outside the supported 25..=99 range")]
    InvalidRating(u8),
    #[error("value {0} is outside the supported 0..=100 range")]
    InvalidScale100(u8),
    #[error("identity text is empty, too long, or contains control characters")]
    InvalidText,
    #[error("player is invalid: {0}")]
    InvalidPlayer(String),
    #[error("basketball snapshot is invalid: {0}")]
    InvalidSnapshot(String),
    #[error("roster is invalid for program {0}")]
    InvalidRoster(ProgramId),
    #[error("rotation is invalid for program {0}")]
    InvalidRotation(ProgramId),
    #[error(transparent)]
    InvalidStableId(#[from] StableIdError),
}

#[cfg(test)]
mod tests {
    use super::{Rating, Scale100};

    #[test]
    fn bounded_values_validate_during_construction_and_deserialization() {
        assert_eq!(Rating::new(25).expect("minimum rating").value(), 25);
        assert_eq!(Rating::new(99).expect("maximum rating").value(), 99);
        assert!(Rating::new(24).is_err());
        assert!(Rating::new(100).is_err());
        assert!(serde_json::from_str::<Rating>("100").is_err());

        assert_eq!(Scale100::new(0).expect("minimum scale").value(), 0);
        assert_eq!(Scale100::new(100).expect("maximum scale").value(), 100);
        assert!(Scale100::new(101).is_err());
        assert!(serde_json::from_str::<Scale100>("101").is_err());
    }
}
