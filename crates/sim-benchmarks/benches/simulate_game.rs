use std::hint::black_box;

use criterion::{Criterion, criterion_group, criterion_main};
use sim_benchmarks::{reference_detailed_game, reference_game};

fn benchmark_one_game(criterion: &mut Criterion) {
    let request = reference_game(42, 1);
    criterion.bench_function("one_fast_sim_game", |bencher| {
        bencher.iter(|| {
            sim_core::simulate_game(black_box(&request)).expect("reference game should simulate")
        });
    });
    let detailed = reference_detailed_game(42, 1);
    criterion.bench_function("one_authoritative_possession_game", |bencher| {
        bencher.iter(|| {
            sim_core::simulate_detailed_game(black_box(&detailed))
                .expect("reference detailed game should simulate")
        });
    });
}

fn benchmark_national_game_day(criterion: &mut Criterion) {
    let requests = (0..180)
        .map(|game| reference_game(42, game))
        .collect::<Vec<_>>();
    criterion.bench_function("national_game_day_180_games_serial_baseline", |bencher| {
        bencher.iter(|| {
            requests
                .iter()
                .map(|request| {
                    sim_core::simulate_game(black_box(request))
                        .expect("reference game should simulate")
                })
                .collect::<Vec<_>>()
        });
    });
}

fn benchmark_authoritative_national_game_day(criterion: &mut Criterion) {
    let requests = (0..180)
        .map(|game| reference_detailed_game(42, game))
        .collect::<Vec<_>>();
    criterion.bench_function(
        "authoritative_national_game_day_180_games_serial_baseline",
        |bencher| {
            bencher.iter(|| {
                requests
                    .iter()
                    .map(|request| {
                        sim_core::simulate_detailed_game(black_box(request))
                            .expect("reference detailed game should simulate")
                    })
                    .collect::<Vec<_>>()
            });
        },
    );
}

fn benchmark_authoritative_season(criterion: &mut Criterion) {
    let requests = (0..5_642)
        .map(|game| reference_detailed_game(42, game))
        .collect::<Vec<_>>();
    let mut group = criterion.benchmark_group("authoritative_complete_season");
    group.sample_size(10);
    group.bench_function("5642_games_serial_baseline", |bencher| {
        bencher.iter(|| {
            requests
                .iter()
                .map(|request| {
                    sim_core::simulate_detailed_game(black_box(request))
                        .expect("reference detailed game should simulate")
                })
                .collect::<Vec<_>>()
        });
    });
    group.finish();
}

fn benchmark_event_analytics_packaging(criterion: &mut Criterion) {
    let input = reference_detailed_game(42, 1);
    let result =
        sim_core::simulate_detailed_game(&input).expect("reference detailed game should simulate");
    criterion.bench_function("authoritative_event_analytics_package", |bencher| {
        bencher.iter(|| {
            sim_core::build_postgame_analytics(black_box(&input), black_box(&result))
                .expect("reference analytics should package")
        });
    });
}

criterion_group!(
    benches,
    benchmark_one_game,
    benchmark_national_game_day,
    benchmark_authoritative_national_game_day,
    benchmark_authoritative_season,
    benchmark_event_analytics_packaging
);
criterion_main!(benches);
