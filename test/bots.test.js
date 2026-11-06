import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../src/solver/levels.js';
import { createRun, runToEnd } from '../src/sim/engine.js';
import { BAD_PLANS, BAD_PLAN_IDS } from '../src/analysis/botPlans.js';
import { runStressTest, createStressState, stressSlice, stressReport } from '../src/analysis/stress.js';
import { explainRun, guardStateTimeline, firstCause } from '../src/analysis/explain.js';
import { S } from '../src/planning/plan.js';

const levels = ['bank', 'museum', 'mansion'].map((type) =>
  generateLevel({ seed: 'bots', type, difficulty: 1 }),
);

test('good bots: solver plans still mostly work under random timing and bad luck', () => {
  for (const L of levels) {
    const s = L.solution.clean[0];
    const r = runStressTest(L.B, s.members, s.plan, { runs: 30 });
    assert.ok(r.successRate + r.partialRate > 0.3, `${L.B.type}: ${JSON.stringify(r)}`);
    assert.equal(r.runs, 30);
  }
});

test('bad bots get punished, each in the way their mistake deserves', () => {
  for (const id of BAD_PLAN_IDS) {
    let wins = 0;
    for (const L of levels) {
      const { members, plan } = BAD_PLANS[id](L.B);
      const out = runToEnd(createRun(L.B, members, plan, { variation: 'bad' }));
      if (out.clean) wins++;
    }
    assert.equal(wins, 0, `${id} should never be clean`);
  }
});

test('the sprinter is noticed: loud plans produce detection and police', () => {
  let detected = 0;
  for (const L of levels) {
    const { members, plan } = BAD_PLANS.sprinter(L.B);
    const w = createRun(L.B, members, plan, { variation: 'bad' });
    const out = runToEnd(w);
    if (out.stats.detections + out.stats.alarms + out.stats.footage > 0) detected++;
  }
  assert.ok(detected >= 2);
});

test('an unprepared crew fails with an explanation that names the reason', () => {
  const L = levels[0];
  const { members, plan } = BAD_PLANS.unprepared(L.B);
  const w = createRun(L.B, members, plan, { variation: 'bad' });
  const out = runToEnd(w);
  assert.notEqual(out.result, 'success');
  assert.ok(w.events.some((e) => e.type === 'stepFailed'));
  assert.ok(explainRun(w).lines.some((l) => /could not finish/.test(l.text)));
});

test('a plan with no exit does not count as success', () => {
  const L = levels[1];
  const { members, plan } = BAD_PLANS.noExit(L.B);
  const out = runToEnd(createRun(L.B, members, plan));
  assert.notEqual(out.result, 'success');
});

test('stress test slices match a single run, and report structure is complete', () => {
  const L = levels[2];
  const s = L.solution.clean[0];
  const whole = runStressTest(L.B, s.members, s.plan, { runs: 12, seed: 'x' });
  const state = createStressState(L.B, s.members, s.plan, { runs: 12, seed: 'x' });
  while (!stressSlice(state, 5));
  assert.deepEqual(stressReport(state), whole);
  for (const k of ['successRate', 'cleanRate', 'meanTime', 'causes', 'members', 'timeline'])
    assert.ok(k in whole);
  assert.ok(whole.mostAtRisk);
});

test('live orders are deterministic: replaying recorded orders gives the same run', () => {
  const L = levels[0];
  const s = L.solution.clean[0];
  const live = createRun(L.B, s.members, s.plan, { variation: 'live' });
  live.run(20);
  const id = live.crew[0].id;
  live.recordOrder({ type: 'insert', member: id, steps: [S.wait({ kind: 'now' }, 3)] });
  live.run(10);
  live.recordOrder({ type: 'abort', member: id });
  runToEnd(live);
  const replay = createRun(L.B, s.members, s.plan, { variation: 'live', orders: live.orders });
  runToEnd(replay);
  const strip = (ev) => JSON.stringify(ev.filter((e) => e.type !== 'order'));
  assert.equal(strip(replay.events), strip(live.events));
  assert.equal(JSON.stringify(replay.outcome), JSON.stringify(live.outcome));
});

test('calling off the heist sends everyone to the van', () => {
  const L = levels[1];
  const s = L.solution.clean[0];
  const w = createRun(L.B, s.members, s.plan);
  w.run(15);
  w.recordOrder({ type: 'abortAll' });
  const out = runToEnd(w);
  assert.ok(out.escaped.length + out.captured.length === s.members.length);
  assert.ok(w.events.some((e) => e.type === 'abort'));
});

test('explanation names the first cause; guard timelines cover the run', () => {
  const L = levels[0];
  const { members, plan } = BAD_PLANS.sprinter(L.B);
  const w = createRun(L.B, members, plan, { variation: 'bad' });
  runToEnd(w);
  const report = explainRun(w);
  const cause = firstCause(w);
  assert.ok(cause);
  assert.ok(report.headline.includes('What gave you away'));
  const tl = guardStateTimeline(w);
  assert.equal(tl.length, w.guards.length);
  for (const lane of tl) assert.ok(lane.spans.length >= 1);
});

test('clean solver runs have a clean headline', () => {
  const L = levels[0];
  const s = L.solution.clean[0];
  const w = createRun(L.B, s.members, s.plan, { variation: 'solver' });
  runToEnd(w);
  assert.ok(/Clean|ghost/.test(explainRun(w).headline));
});
