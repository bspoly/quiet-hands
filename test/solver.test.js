import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../src/solver/levels.js';
import { summarizeForPage } from '../src/solver/summary.js';
import { generateBuilding } from '../src/buildings/generator.js';
import { solveLevel, computePar } from '../src/solver/solver.js';
import { createRun, runToEnd } from '../src/sim/engine.js';
import { buildThreatMap } from '../src/solver/threat.js';
import { BUILDING_TYPE_IDS } from '../src/data/buildingTypes.js';

for (const type of BUILDING_TYPE_IDS) {
  test(`${type}: shipped levels have a clean solution and two distinct approaches`, () => {
    for (const difficulty of [0, 1, 2, 3]) {
      const L = generateLevel({ seed: 'unit', type, difficulty });
      assert.ok(L.solution.clean.length >= 1, `difficulty ${difficulty}`);
      assert.ok(L.solution.approaches >= 2, `difficulty ${difficulty}`);
      assert.ok(new Set(L.solution.solutions.map((s) => s.entryKind)).size >= 2);
      for (const s of L.solution.clean) {
        assert.equal(s.outcome.stats.alarms, 0);
        assert.equal(s.outcome.stats.detections, 0);
        assert.equal(s.outcome.stats.policeCalled, false);
        assert.ok(s.outcome.value > 0);
      }
    }
  });
}

test('solutions replay exactly: a shipped plan is a real plan, deterministic through the engine', () => {
  const L = generateLevel({ seed: 'replay', type: 'bank', difficulty: 1 });
  const s = L.solution.clean[0];
  const out = runToEnd(createRun(L.B, s.members, s.plan, { variation: 'solver' }));
  assert.equal(out.result, 'success');
  assert.equal(out.time, s.outcome.time);
  assert.equal(out.value, s.outcome.value);
});

test('regression: expert train seeds that once had no solvable level now produce one', () => {
  const L = generateLevel({ seed: 'bot1', type: 'train', difficulty: 3 });
  assert.ok(L.solution.clean.length >= 1 && L.solution.approaches >= 2);
});

test('the page rebuilds exactly the building the solver proved, thinning included', () => {
  // An expert train often needs late retries, which is where sensors get eased.
  for (const seed of ['bot1', 'rate3', 'rate7']) {
    const L = generateLevel({ seed, type: 'train', difficulty: 3 });
    const res = summarizeForPage(L);
    const tuning = { guardDensity: res.density, cameraDensity: res.density, sensorDrop: res.sensorDrop };
    const B = generateBuilding({ seed: res.seed, type: 'train', difficulty: 3, tuning });
    assert.equal(B.sensors.length, L.B.sensors.length);
    assert.equal(B.guards.length, L.B.guards.length);
    assert.deepEqual(Array.from(B.floors[0].tiles), Array.from(L.B.floors[0].tiles));
  }
});

test('level generation is deterministic', () => {
  const a = generateLevel({ seed: 'det', type: 'museum', difficulty: 2 });
  const b = generateLevel({ seed: 'det', type: 'museum', difficulty: 2 });
  assert.equal(a.seed, b.seed);
  assert.equal(a.solution.clean[0].outcome.time, b.solution.clean[0].outcome.time);
});

test('par reports the fastest and quietest clean runs', () => {
  const clean = [
    { entryKind: 'front', style: 'quiet', roles: [], outcome: { time: 200, stats: { noiseTotal: 10 } } },
    { entryKind: 'roof', style: 'fast', roles: [], outcome: { time: 100, stats: { noiseTotal: 50 } } },
  ];
  const par = computePar(clean);
  assert.equal(par.fastest.entryKind, 'roof');
  assert.equal(par.quietest.entryKind, 'front');
  assert.equal(computePar([]), null);
});

test('threat map is finite and marks somewhere as watched', () => {
  const B = generateBuilding({ seed: 'threat', type: 'bank' });
  const map = buildThreatMap(B);
  let hot = 0;
  for (const v of map) {
    assert.ok(Number.isFinite(v) && v >= 0);
    if (v > 0) hot++;
  }
  assert.ok(hot > 20);
});

test('no building has a window into its target room', () => {
  for (const type of BUILDING_TYPE_IDS) {
    for (let s = 0; s < 6; s++) {
      const B = generateBuilding({ seed: `w${s}`, type });
      for (const w of B.windows) assert.ok(!B.rooms[w.room].target, `${type} window in target room`);
    }
  }
});

test('solver reports zero solutions honestly on an impossible level', () => {
  const B = generateBuilding({ seed: 'none', type: 'bank' });
  const res = solveLevel({ ...B, loot: B.loot.filter((l) => !l.target) });
  assert.equal(res.clean.length, 0);
  assert.equal(res.par, null);
});
