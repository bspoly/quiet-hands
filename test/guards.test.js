import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGuardScenario, SCENARIOS } from './helpers/guardScenarios.js';
import { STATE, RANK } from '../src/guards/guard.js';

const QUICK = ['bank', 'mansion', 'train'];

for (const scenario of Object.keys(SCENARIOS)) {
  test(`harness: ${scenario} keeps every guard believable`, () => {
    for (const type of QUICK) {
      const r = runGuardScenario({ seed: 'unit', type, scenario, seconds: 200 });
      assert.deepEqual(r.problems, [], `${type}`);
    }
  });
}

test('with no intruder, guards keep moving and stay calm', () => {
  const r = runGuardScenario({ seed: 'calm', type: 'bank', scenario: 'noIntruder', seconds: 300 });
  const w = r.world;
  assert.equal(w.alert.level, 0);
  assert.ok(w.guards.some((g) => g.routeIdx !== 0 || g.state !== STATE.PATROL));
  assert.ok(
    w.events.some((e) => e.type === 'stateChange'),
    'breaks produce state changes eventually',
  );
});

test('standing in plain view gets you spotted with detection that builds, and then chased', () => {
  for (const seed of ['a', 'b', 'c']) {
    const r = runGuardScenario({ seed, type: 'bank', scenario: 'standStill', seconds: 400 });
    assert.ok(r.detected, `seed ${seed} should detect`);
    const first = r.world.events.find((e) => e.type === 'glimpse');
    const spot = r.world.events.find((e) => e.type === 'spotted');
    assert.ok(first && spot && spot.t >= first.t);
  }
});

test('detection is deterministic: same seed, same event log', () => {
  const a = runGuardScenario({ seed: 'det', type: 'museum', scenario: 'sneakAround', seconds: 120 });
  const b = runGuardScenario({ seed: 'det', type: 'museum', scenario: 'sneakAround', seconds: 120 });
  assert.equal(JSON.stringify(a.world.events), JSON.stringify(b.world.events));
});

test('a knocked out guard misses radio, and someone comes to check', () => {
  const r = runGuardScenario({ seed: 'radio', type: 'bank', scenario: 'koHidden', seconds: 300 });
  const ev = r.world.events;
  assert.ok(
    ev.some((e) => e.type === 'radioMissed'),
    'radio missed',
  );
  assert.ok(
    ev.some((e) => e.type === 'dispatch' && e.kind === 'missedRadio'),
    'dispatched',
  );
});

test('a body found raises the alert to at least level 2', () => {
  let found = false;
  for (const seed of ['b1', 'b2', 'b3', 'b4']) {
    const r = runGuardScenario({ seed, type: 'bank', scenario: 'koGuard', seconds: 400 });
    if (r.world.stats.bodiesFound > 0 || r.world.events.some((e) => e.type === 'guardRevived')) {
      found = true;
      assert.ok(r.world.events.some((e) => e.type === 'alertLevel' && e.level >= 2));
    }
  }
  assert.ok(found, 'at least one body found across seeds');
});

test('the bait trick stops working: repeated noise at one spot escalates', () => {
  let escalated = false;
  for (const seed of ['n1', 'n2', 'n3', 'n4', 'n5']) {
    const r = runGuardScenario({ seed, type: 'bank', scenario: 'baitNoise', seconds: 400 });
    if (r.world.events.some((e) => e.type === 'alertLevel' && e.reason === 'repeat-noise')) escalated = true;
  }
  assert.ok(escalated);
});

test('the camera monitor cannot be baited away from the desk by noise', () => {
  for (const seed of ['n1', 'n2', 'n3']) {
    const r = runGuardScenario({ seed, type: 'bank', scenario: 'baitNoise', seconds: 200 });
    const m = r.world.guards.find((g) => g.monitor);
    assert.equal(m.state, STATE.POST);
    assert.ok(
      !r.world.events.some((e) => e.type === 'stateChange' && e.actor === m.id && e.to === STATE.SUSPICIOUS),
    );
  }
});

test('regression: a guard re-pathing mid-tile never clips a closed door', () => {
  const r = runGuardScenario({ seed: 'h4', type: 'lab', scenario: 'runCircles', seconds: 300 });
  assert.deepEqual(r.problems, []);
});

test('regression: a long chase ends in a catch, it does not run until the police come', () => {
  const r = runGuardScenario({ seed: 'h1', type: 'train', scenario: 'runCircles', seconds: 300 });
  assert.deepEqual(r.problems, []);
  assert.ok(r.caught);
});

test('every guard state has a defined rank', () => {
  for (const s of Object.values(STATE)) assert.ok(RANK[s] !== undefined, s);
});
