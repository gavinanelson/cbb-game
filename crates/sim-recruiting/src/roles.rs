//! Public recruiting terms. Neither scouting nor private ability changes the price.
use crate::{Prospect, RecruitingCycleContext, RecruitingOffer};
use serde::{Deserialize, Serialize};
use sim_models::OffensiveSystem;

impl Prospect {
    pub fn market_cents(&self) -> u64 {
        // 2026–27 annual package model. See the calibration notes in
        // docs/page-purpose-ia.md. Interpolate in dollars, then round once.
        use crate::RecruitingPool::*;
        const CURVE: [(u64, u64); 9] = [
            (450, 10_000),
            (600, 35_000),
            (720, 110_000),
            (750, 200_000),
            (820, 500_000),
            (900, 1_500_000),
            (940, 2_200_000),
            (960, 3_100_000),
            (970, 4_000_000),
        ];
        let grade = u64::from(self.public_composite.public_grade).clamp(450, 970);
        let upper = CURVE.partition_point(|&(g, _)| g < grade).max(1);
        let (lo, base) = CURVE[upper - 1];
        let (hi, top) = CURVE[upper];
        let dollars = base + (grade - lo) * (top - base) / (hi - lo);
        let pool = match self.pool {
            TransferPortal => 100,
            International => 85,
            HighSchool => 75,
            JuniorCollege => 60,
        };
        let position = match self.position.as_str() {
            "C" => 125,
            "PF" => 110,
            _ => 100,
        };
        // Round to $1,000 so the exact floor is always reachable in $500 steps.
        ((dollars * pool * position + 5_000_000) / 10_000_000) * 100_000
    }

    pub fn minimum_cents(&self) -> u64 {
        self.market_cents().div_ceil(2)
    }

    pub fn qualifies(&self, offer: &RecruitingOffer) -> bool {
        offer.compensation.guaranteed_annual() >= self.minimum_cents()
    }

    pub fn nil_points(&self, offer: &RecruitingOffer) -> i32 {
        if !self.qualifies(offer) || self.market_cents() == 0 {
            return 0;
        }
        // Ten points per percentage point. Further spending cannot buy an unlimited lead.
        (offer.compensation.guaranteed_annual().saturating_mul(1000) / self.market_cents())
            .min(1250) as i32
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CourtRole {
    LeadGuard,
    CornerShooter,
    ShotCreator,
    Slasher,
    WingStopper,
    StretchBig,
    RollMan,
    PaintAnchor,
}

impl RecruitingCycleContext {
    pub fn role_points(&self, prospect: &Prospect, program: &str, role: CourtRole) -> i32 {
        use CourtRole::*;
        use OffensiveSystem::*;
        let style = self.offenses.get(program).copied().unwrap_or(Balanced);
        let archetype = prospect
            .identity
            .as_ref()
            .map_or("", |i| i.archetype.as_str());
        let position = prospect.position.as_str();
        let (natural, positional, system) = match role {
            LeadGuard => (
                matches!(archetype, "Floor General" | "Point Forward"),
                matches!(position, "PG" | "SG"),
                matches!(style, PickAndRollHeavy | Motion | PrincetonStyle),
            ),
            CornerShooter => (
                archetype == "Movement Shooter",
                matches!(position, "SG" | "SF" | "PF"),
                matches!(style, FiveOut | FourOutOneIn | DriveAndKick),
            ),
            ShotCreator => (
                archetype == "Shot Creator",
                matches!(position, "PG" | "SG" | "SF"),
                matches!(style, IsolationHeavy | PickAndRollHeavy),
            ),
            Slasher => (
                archetype == "Slashing Wing",
                matches!(position, "SG" | "SF"),
                matches!(style, TransitionHeavy | DriveAndKick | FiveOut),
            ),
            WingStopper => (
                matches!(archetype, "Switch Defender" | "Two-Way Guard"),
                matches!(position, "SG" | "SF" | "PF"),
                style == TransitionHeavy,
            ),
            StretchBig => (
                archetype == "Stretch Big",
                matches!(position, "PF" | "C"),
                matches!(style, FiveOut | PickAndRollHeavy | PrincetonStyle),
            ),
            RollMan => (
                archetype == "Rim Runner",
                matches!(position, "PF" | "C"),
                matches!(style, PickAndRollHeavy | TransitionHeavy | FourOutOneIn),
            ),
            PaintAnchor => (
                archetype == "Interior Anchor",
                matches!(position, "PF" | "C"),
                matches!(style, PostFocused | FourOutOneIn),
            ),
        };
        350 * i32::from(natural)
            + 200 * i32::from(positional)
            + if system {
                200
            } else if style == Balanced {
                100
            } else {
                0
            }
    }

    pub fn role_options(&self, prospect: &Prospect, program: &str) -> [(CourtRole, i32); 8] {
        use CourtRole::*;
        let mut roles = [
            LeadGuard,
            CornerShooter,
            ShotCreator,
            Slasher,
            WingStopper,
            StretchBig,
            RollMan,
            PaintAnchor,
        ]
        .map(|role| (role, self.role_points(prospect, program, role)));
        roles.sort_by_key(|(_, points)| std::cmp::Reverse(*points));
        roles
    }
}

impl crate::ProspectRecruitment {
    pub fn has_qualifying_offer(&self, program: &str) -> bool {
        self.courtships
            .get(program)
            .and_then(|courtship| courtship.offer.as_ref())
            .is_some_and(|offer| self.prospect.qualifies(offer))
    }
}
