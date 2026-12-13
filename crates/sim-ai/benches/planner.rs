use std::hint::black_box;

use criterion::{Criterion, criterion_group, criterion_main};
use sim_ai::{StrategicAiPlanner, canonical_snapshot};

fn planner_throughput(criterion: &mut Criterion) {
    let snapshot = canonical_snapshot();
    let planner = StrategicAiPlanner::new(9_001, "criterion/v1").expect("valid planner");
    criterion.bench_function("strategic_ai_plan", |bencher| {
        bencher.iter(|| planner.plan(black_box(&snapshot)).expect("valid plan"));
    });
}

criterion_group!(benches, planner_throughput);
criterion_main!(benches);
