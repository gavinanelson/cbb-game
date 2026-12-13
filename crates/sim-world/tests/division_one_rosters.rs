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
