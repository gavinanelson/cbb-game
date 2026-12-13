use sim_world::{
    SaveStore, create_division_one_world, generate_basketball_snapshot, jersey_number,
    rollover_basketball_snapshot,
};

#[test]
fn actual_membership_and_rosters_survive_new_save_reload_and_graduation() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("sec.sqlite");
    let mut store = SaveStore::open(&path).unwrap();
    let world = store.create_division_one_world(41).unwrap();
    let u = &world.universe;
    assert_eq!((u.programs.len(), u.conferences.len()), (365, 32));
    for (name, count) in [
        ("SEC", 16),
        ("ACC", 18),
        ("Big Ten", 18),
        ("Big 12", 16),
        ("Big East", 11),
    ] {
        let conference = u.conferences.iter().find(|c| c.short_name == name).unwrap();
        let mut members = u
            .programs
            .iter()
            .filter(|p| p.conference_id == conference.id)
            .map(|p| p.location_name.as_str())
            .collect::<Vec<_>>();
        assert_eq!(members.len(), count);
        if name == "SEC" {
            members.sort_unstable();
            assert_eq!(
                members,
                [
                    "Alabama",
                    "Arkansas",
                    "Auburn",
                    "Florida",
                    "Georgia",
                    "Kentucky",
                    "LSU",
                    "Mississippi State",
                    "Missouri",
                    "Oklahoma",
                    "Ole Miss",
                    "South Carolina",
                    "Tennessee",
                    "Texas",
                    "Texas A&M",
                    "Vanderbilt"
                ]
            );
        }
    }
    let save = store.load_authoritative_save_snapshot().unwrap();
    let basketball = &save.basketball;
    assert_eq!(basketball.players.len(), 5598);
    assert_eq!(basketball.rosters.len(), 365);
    assert_eq!(basketball.coaches.len(), 365);
    for (name, coach, star, number) in [
        ("Auburn Tigers", "Pearl", "Pettiford", "0"),
        ("Alabama Crimson Tide", "Oats", "Holloway", "2"),
    ] {
        let program = u.programs.iter().find(|p| p.display_name == name).unwrap();
        let roster = basketball
            .rosters
            .iter()
            .find(|r| r.program_id == program.id)
            .unwrap();
        assert!(
            basketball
                .coaches
                .iter()
                .any(|c| c.id == roster.head_coach_id && c.last_name == coach)
        );
        let player = basketball
            .players
            .iter()
            .find(|p| roster.player_ids.contains(&p.id) && p.identity.last_name == star)
            .unwrap();
        assert_eq!(jersey_number(&player.id, 99), number);
    }
    drop(store);
    let reopened = SaveStore::open(&path)
        .unwrap()
        .load_authoritative_save_snapshot()
        .unwrap();
    assert_eq!(save.authoritative_digest, reopened.authoritative_digest);
    let next = rollover_basketball_snapshot(basketball, u, &world.ruleset, 41, 2027, None).unwrap();
    assert_eq!(next.players.len(), basketball.players.len());
    assert!(
        next.players
            .iter()
            .any(|p| p.identity.last_name == "Pettiford" && p.eligibility.remaining_seasons == 1)
    );
}

#[test]
fn changing_the_seed_does_not_shuffle_real_programs_or_players() {
    let a = create_division_one_world(42).unwrap();
    let b = create_division_one_world(642).unwrap();
    assert_eq!(a.universe.programs, b.universe.programs);
    let x = generate_basketball_snapshot(&a.universe, &a.ruleset, 42).unwrap();
    let y = generate_basketball_snapshot(&b.universe, &b.ruleset, 642).unwrap();
    assert_eq!(x.rosters, y.rosters);
    for (left, right) in x.players.iter().zip(&y.players) {
        assert_eq!(left.identity, right.identity);
    }
}

#[test]
fn opening_polls_survive_calendar_advances_until_tipoff() {
    use sim_models::PollKind;
    assert_eq!(sim_world::weekly_poll_days(167), (None, 168));
    assert_eq!(sim_world::weekly_poll_days(168), (Some(168), 175));
    assert_eq!(sim_world::weekly_poll_days(174), (Some(168), 175));
    assert_eq!(sim_world::weekly_poll_days(190), (Some(189), 196));
    let world = create_division_one_world(42).unwrap();
    let season = sim_world::generate_season_snapshot(&world).unwrap();
    let before = &season.rankings.polls;
    for kind in [PollKind::Media, PollKind::Coaches] {
        assert_eq!(before[&kind][0].program_id.as_str(), "prg_00000057");
    }
    assert_eq!(
        before[&PollKind::Media][19].program_id.as_str(),
        "prg_00000333"
    );
    let advanced = sim_world::plan_season_advance(&world, &season, 160, |_| false).unwrap();
    assert_eq!(&advanced.season.rankings.polls, before);
    assert_eq!(advanced.season.rankings.as_of_day, 160);
    let opener = season.schedule.games.iter().min_by_key(|g| g.day).unwrap();
    let first = sim_world::plan_season_advance(&world, &season, opener.day, |_| false).unwrap();
    let played =
        sim_world::record_game_result(&first.season, &first.world, &opener.id, 81, 69).unwrap();
    assert_eq!(&played.rankings.polls, before);
    let monday =
        sim_world::plan_season_advance(&first.world, &played, 168 - opener.day, |_| false).unwrap();
    assert_ne!(monday.season.rankings.polls, *before);
}

#[test]
fn recruiting_class_is_shared_while_shortlists_reflect_school_interest() {
    use sim_recruiting::{BoardPriority, initialize_production_recruiting_with_basketball};
    use sim_world::generate_season_snapshot;
    use std::collections::{BTreeMap, BTreeSet};

    let world = create_division_one_world(42).unwrap();
    let season = generate_season_snapshot(&world).unwrap();
    let roster = generate_basketball_snapshot(&world.universe, &world.ruleset, 42).unwrap();
    let generate = |index: usize| {
        let school = &world.universe.programs[index].id;
        initialize_production_recruiting_with_basketball(&world, &season, &roster, school).unwrap()
    };
    let first = generate(0);
    let second = generate(1);
    let mut order = first
        .prospects
        .values()
        .map(|r| &r.prospect)
        .collect::<Vec<_>>();
    order.sort_by_key(|p| p.public_composite.national_rank);
    let mut positions = BTreeMap::new();
    let mut regions = BTreeMap::new();
    let mut names = BTreeSet::new();
    for (index, p) in order.into_iter().enumerate() {
        assert_eq!(p, &second.prospects[&p.id].prospect);
        let identity = p.identity.as_ref().unwrap();
        assert!(names.insert((&identity.first_name, &identity.last_name)));
        assert_eq!(usize::from(p.public_composite.national_rank), index + 1);
        let position = positions.entry(&p.position).or_insert(0);
        let region = regions.entry(&p.origin_region).or_insert(0);
        *position += 1;
        *region += 1;
        assert_eq!(p.public_composite.position_rank, *position);
        assert_eq!(p.public_composite.geographic_rank, *region);
    }
    let mut boards = Vec::new();
    for (i, class) in [first, second].into_iter().enumerate() {
        let user = world.universe.programs[i].id.as_str();
        let mut list = BTreeSet::new();
        let mut backups = BTreeSet::new();
        for entry in class.boards[user].entries.values().filter(|e| e.active) {
            let p = &class.prospects[&entry.prospect_id].prospect;
            list.insert(p.id.clone());
            match entry.priority {
                BoardPriority::Backup => {
                    assert!(p.market_cents() <= 25_000_000);
                    backups.insert(&p.position);
                }
                BoardPriority::Priority => assert!(p.market_cents() <= 100_000_000),
                BoardPriority::Watch => assert!(p.public_composite.national_rank <= 3),
                BoardPriority::MustHave => panic!("Coach sets must-have targets"),
            }
        }
        assert_eq!(list.len(), 13);
        assert_eq!(backups.len(), 5);
        boards.push(list);
    }
    assert_ne!(boards[0], boards[1]);
}
