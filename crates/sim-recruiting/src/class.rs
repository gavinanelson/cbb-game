//! Public recruiting grades represent upside and market standing. Projected
//! first-year OVR is a different quantity, especially for prep players.
use crate::{Prospect, RecruitingPool, RecruitingState};
use rand::Rng;
use rand_chacha::ChaCha8Rng;

pub(crate) const CLASS_VERSION: &str = "recruiting-production-v3";

/// Translate ability to roster OVR in tenths, using the enrollment scale.
pub fn roster_grade(ability: u16) -> u16 {
    10 * (25 + (u32::from(ability.min(1000)) * 74 / 1000) as u16)
}

impl RecruitingState {
    pub fn projected_ability(&self, prospect: &Prospect) -> u16 {
        let grade = prospect.public_composite.public_grade;
        if self.simulation_version == CLASS_VERSION {
            projection(grade, prospect.pool)
        } else {
            // Previous classes sampled current ability around the public grade.
            grade
        }
    }
}

pub(crate) fn projection(grade: u16, pool: RecruitingPool) -> u16 {
    // Public grade, freshman ability and upperclass transfer ability.
    let knots = [
        (450, 300, 350),
        (620, 340, 435),
        (720, 415, 530),
        (820, 575, 660),
        (900, 720, 800),
        (970, 825, 895),
    ];
    let grade = grade.clamp(450, 970);
    let upper = knots.partition_point(|&(g, _, _)| g < grade).max(1);
    let (lo, fr, upperclass) = knots[upper - 1];
    let (hi, next_fr, next_upper) = knots[upper];
    let lerp =
        |a: u16, b: u16| a + (u32::from(grade - lo) * u32::from(b - a) / u32::from(hi - lo)) as u16;
    match pool {
        RecruitingPool::HighSchool | RecruitingPool::International => lerp(fr, next_fr),
        RecruitingPool::TransferPortal => lerp(upperclass, next_upper),
        RecruitingPool::JuniorCollege => (lerp(fr, next_fr) + lerp(upperclass, next_upper)) / 2,
    }
}

/// Build the pools independently before merging them into a national board.
/// A transfer-heavy vacancy year must not manufacture more elite prep talent.
pub(crate) fn ranked_class(size: usize, rng: &mut ChaCha8Rng) -> Vec<(RecruitingPool, u16)> {
    use RecruitingPool::*;
    let transfers = size * 24 / 100;
    let international = size * 8 / 100;
    let juco = size * 8 / 100;
    let prep = size - transfers - international - juco;
    let mut class = Vec::with_capacity(size);
    let elite = rng.random_range(14..=21);
    let top = rng.random_range(100..=125);
    for (pool, n, five, four_or_better) in [
        (HighSchool, prep, elite, top),
        (TransferPortal, transfers, transfers / 35, transfers / 5),
        (JuniorCollege, juco, 0, juco / 24),
        (
            International,
            international,
            international / 90,
            international / 10,
        ),
    ] {
        let five = five.min(n / 20);
        let four = four_or_better.min(n / 4);
        let mut start = 0;
        for (end, high, low) in [
            (five, 970, 900),
            (four, 899, 820),
            (n * 7 / 10, 819, 720),
            (n * 9 / 10, 719, 620),
            (n, 619, 450),
        ] {
            let span = (end - start).saturating_sub(1).max(1);
            for i in start..end {
                let grade = high - (high - low) * (i - start) / span;
                class.push((pool, grade as u16));
            }
            start = end;
        }
    }
    class.sort_by_key(|&(_, grade)| std::cmp::Reverse(grade));
    class
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;
    #[test]
    fn prep_depth_is_stable_across_vacancy_counts_and_varies_by_year() {
        let mut strengths = std::collections::BTreeSet::new();
        for seed in 0..12 {
            for size in [96, 1456, 2018, 2700] {
                let class = ranked_class(size, &mut ChaCha8Rng::seed_from_u64(seed));
                assert_eq!(class.len(), size);
                assert!(class.windows(2).all(|p| p[0].1 >= p[1].1));
                for pool in RecruitingPool::ALL {
                    assert!(class.iter().any(|r| r.0 == pool));
                }
                if size == 96 {
                    continue;
                }
                let count = |min| {
                    class
                        .iter()
                        .filter(|&&(p, g)| p == RecruitingPool::HighSchool && g >= min)
                        .count()
                };
                assert!((14..=21).contains(&count(900)));
                assert!((100..=125).contains(&count(820)));
                strengths.insert(count(900));
            }
        }
        assert!(strengths.len() > 1);
    }
}
