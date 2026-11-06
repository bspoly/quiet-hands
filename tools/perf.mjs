// Performance: the headless budget at the target load (60 guards, 30 cameras on a large
// multi-floor map), the stress test speed, and a check for memory growth over many runs.
import { generateBuilding } from '../src/buildings/generator.js';
import { generateLevel } from '../src/solver/levels.js';
import { createRun, runToEnd } from '../src/sim/engine.js';
import { runStressTest } from '../src/analysis/stress.js';
import { makeRoute } from '../src/buildings/securityGen.js';
import { createRng } from '../src/sim/rng.js';
import { createPlan, S } from '../src/planning/plan.js';
import { standardMember } from '../src/crew/members.js';

const TICK_BUDGET_MS = 16.6 / 2; // Half a frame at 60 fps, leaving the rest for drawing.

export function heavyBuilding() {
  const B = generateBuilding({ seed: 'perf', type: 'casino', difficulty: 3 });
  const rng = createRng('perf-load');
  const floors = B.floors.map((_, i) => i);
  while (B.guards.length < 60) {
    const f = floors[B.guards.length % floors.length];
    const route = makeRoute(rng, B, f, 4);
    if (route.length < 2) continue;
    B.guards.push({
      id: B.guards.length,
      type: 'private',
      post: false,
      route,
      f: route[0].f,
      x: route[0].x,
      y: route[0].y,
      breakAt: 500,
    });
  }
  while (B.cameras.length < 30) {
    const src = B.cameras[B.cameras.length % 5];
    B.cameras.push({ ...src, id: B.cameras.length });
  }
  return B;
}

function benchTicks() {
  const B = heavyBuilding();
  const members = ['safecracker', 'hacker', 'climber', 'muscle'].map((r) => standardMember(r));
  const plan = createPlan(
    'p',
    members.map((m) => m.id),
  );
  const front = B.entries.find((e) => e.kind === 'front');
  for (const m of members) plan.lanes[m.id].steps.push(S.enter(front.id), S.wait({ kind: 'now' }, 900));
  const w = createRun(B, members, plan, { variation: 'perf' });
  const samples = [];
  for (let i = 0; i < 1500; i++) {
    const t = performance.now();
    w.step();
    samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  return {
    guards: w.guards.length,
    cameras: w.cameras.length,
    mean,
    p99: samples[Math.floor(samples.length * 0.99)],
    worst: samples[samples.length - 1],
  };
}

function benchStress() {
  const L = generateLevel({ seed: 'perf', type: 'bank', difficulty: 2 });
  const s = L.solution.clean[0];
  const t = performance.now();
  const r = runStressTest(L.B, s.members, s.plan, { runs: 500 });
  return { ms: performance.now() - t, success: r.successRate };
}

function benchMemory() {
  const L = generateLevel({ seed: 'mem', type: 'museum', difficulty: 1 });
  const s = L.solution.clean[0];
  const sample = [];
  for (let round = 0; round < 6; round++) {
    for (let i = 0; i < 150; i++) runToEnd(createRun(L.B, s.members, s.plan, { variation: `m${i}` }));
    globalThis.gc?.();
    sample.push(process.memoryUsage().heapUsed / 1e6);
  }
  return sample;
}

if (process.argv[1].endsWith('perf.mjs')) {
  const ticks = benchTicks();
  console.log(
    `Tick at target load (${ticks.guards} guards, ${ticks.cameras} cameras): mean ${ticks.mean.toFixed(2)} ms, p99 ${ticks.p99.toFixed(2)} ms, worst ${ticks.worst.toFixed(2)} ms. Budget ${TICK_BUDGET_MS.toFixed(1)} ms.`,
  );
  const st = benchStress();
  console.log(
    `Stress test, 500 runs on one thread: ${(st.ms / 1000).toFixed(1)} s (success ${(st.success * 100).toFixed(0)}%).`,
  );
  const mem = benchMemory();
  console.log(
    `Heap after each 150 runs (MB): ${mem.map((v) => v.toFixed(0)).join(', ')}${globalThis.gc ? '' : ' (run with --expose-gc for a cleaner reading)'}.`,
  );
}
