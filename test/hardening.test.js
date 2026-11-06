import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { generateBuilding } from '../src/buildings/generator.js';
import { validateBuilding } from '../src/buildings/validate.js';
import { createRun, runToEnd } from '../src/sim/engine.js';
import { sanitizePlan, createPlan, S } from '../src/planning/plan.js';
import { standardMember } from '../src/crew/members.js';
import { laneArb, checkInvariants } from './helpers/fuzz.js';
import {
  runStressTest,
  createStressState,
  stressOneRun,
  mergeTally,
  stressReport,
} from '../src/analysis/stress.js';
import { banterFor } from '../src/ui/banter.js';
import { updateStamina, runStaminaScale } from '../src/crew/visibility.js';
import { BUILDING_TYPE_IDS } from '../src/data/buildingTypes.js';
import { fullIntel, createIntel } from '../src/campaign/casing.js';
import { dailySeed } from '../src/sim/rng.js';

const members = () => [standardMember('safecracker'), standardMember('hacker')];
const B = generateBuilding({ seed: 'fuzz', type: 'bank', difficulty: 1 });

test('property: hostile plans never crash the sim and never break an invariant', () => {
  fc.assert(
    fc.property(laneArb, laneArb, (a, b) => {
      const crew = members();
      const world = createRun(
        B,
        crew,
        { lanes: { safecracker: a, hacker: b } },
        { tuning: { maxHeistTime: 300 } },
      );
      let ticks = 0;
      while (!world.outcome) {
        world.step();
        if (++ticks % 200 === 0) assert.deepEqual(checkInvariants(world), []);
      }
      assert.deepEqual(checkInvariants(world), []);
      assert.ok(['success', 'partial', 'escaped', 'failed'].includes(world.outcome.result));
    }),
    { numRuns: 60 },
  );
});

test('property: sanitized plans survive a JSON round trip unchanged', () => {
  fc.assert(
    fc.property(laneArb, (a) => {
      const crew = [standardMember('safecracker')];
      const { plan } = sanitizePlan({ lanes: { safecracker: a } }, B, crew);
      const again = sanitizePlan(JSON.parse(JSON.stringify(plan)), B, crew);
      assert.deepEqual(again.plan, plan);
    }),
    { numRuns: 200 },
  );
});

test('impossible timelines end cleanly: circular signals, waits past the cap, follow loops', () => {
  const crew = members();
  const plan = createPlan(
    'x',
    crew.map((m) => m.id),
  );
  plan.lanes.safecracker.steps.push(S.wait({ kind: 'signal', value: 'b' }), S.signal('a'));
  plan.lanes.hacker.steps.push(S.wait({ kind: 'signal', value: 'a' }), S.signal('b'));
  const out = runToEnd(createRun(B, crew, plan));
  assert.notEqual(out.result, 'success');
  assert.ok(out.time < 1500);

  const follow = createPlan(
    'x',
    crew.map((m) => m.id),
  );
  follow.lanes.safecracker.steps.push(S.follow('hacker'));
  follow.lanes.hacker.steps.push(S.follow('safecracker'));
  runToEnd(createRun(B, crew, follow, { tuning: { maxHeistTime: 300 } }));

  const late = createPlan('x', ['safecracker']);
  late.lanes.safecracker.steps.push(S.wait({ kind: 'at', value: 1e9 }));
  assert.ok(runToEnd(createRun(B, [crew[0]], late, { tuning: { maxHeistTime: 300 } })).time <= 301);
});

test('regression: a move with an empty reference is dropped, not run', () => {
  const crew = [standardMember('safecracker')];
  const { plan, warnings } = sanitizePlan(
    { lanes: { safecracker: { steps: [{ kind: 'move', target: { ref: '' } }] } } },
    B,
    crew,
  );
  assert.equal(plan.lanes.safecracker.steps.length, 0);
  assert.ok(warnings.length);
  runToEnd(createRun(B, crew, plan));
});

test('the vault time lock releases biometric doors on schedule, then seals them again', () => {
  const b = generateBuilding({ seed: 'vault', type: 'bank' });
  const v = b.schedule.vaultWindow;
  assert.ok(v, 'a bank has a vault window');
  const w = createRun(
    { ...b, guards: [], cameras: [], sensors: [], civilians: [] },
    [standardMember('driver')],
    createPlan('x', ['driver']),
  );
  const door = w.doors.find((d) => d.lock.type === 'biometric');
  assert.ok(!door.outageOpen);
  w.tun.idleEndTime = 1e9;
  w.run(v.at + 1);
  assert.ok(door.outageOpen, 'open in the window');
  w.run(v.length + 1);
  assert.ok(!door.outageOpen, 'sealed after');
});

test('an inside person starts in the building, in uniform, with a staff card', () => {
  const m = standardMember('inside');
  const w = createRun(B, [m], createPlan('x', [m.id]));
  const c = w.crew[0];
  assert.ok(c.disguised);
  assert.ok(w.teamCard >= 1);
  const room = B.floors[c.f].room[Math.floor(c.y) * B.W + Math.floor(c.x)];
  assert.ok(room >= 0, 'inside a room');
});

test('regression: someone who stayed at the van is not arrested when the job ends', () => {
  const crew = [standardMember('driver'), standardMember('safecracker')];
  const plan = createPlan(
    'x',
    crew.map((m) => m.id),
  );
  plan.lanes.safecracker.steps.push(S.enter(B.entries[0].id), S.exit());
  const out = runToEnd(createRun({ ...B, guards: [], cameras: [], sensors: [], civilians: [] }, crew, plan));
  assert.ok(out.escaped.includes('driver'), JSON.stringify(out.escaped));
  assert.deepEqual(out.leftBehind, []);
});

test('regression: anyone left inside at the end is still left behind', () => {
  const m = standardMember('safecracker');
  const plan = createPlan('x', [m.id]);
  plan.lanes[m.id].steps.push(S.enter(B.entries.find((e) => e.kind === 'front').id));
  const out = runToEnd(createRun({ ...B, guards: [], cameras: [], sensors: [], civilians: [] }, [m], plan));
  assert.deepEqual(out.leftBehind, [m.id]);
});

test('exploit: nobody can outrun a guard forever', () => {
  const c = { posture: 'run', moving: true };
  const tun = { staminaTime: 25, tiredRunScale: 0.78 };
  assert.equal(runStaminaScale(c, tun), 1);
  for (let i = 0; i < 260; i++) updateStamina(c, tun, 0.1);
  const tired = runStaminaScale(c, tun);
  assert.ok(tired < 1, 'tires after a sustained run');
  // A tired runner is slower than a guard at full run, so a chase ends.
  const w = createRun(B, [standardMember('muscle')], createPlan('x', ['muscle']));
  assert.ok(w.tun.runSpeed * tired < w.tun.guardRunSpeed);
  c.moving = false;
  for (let i = 0; i < 600; i++) updateStamina(c, tun, 0.1);
  assert.equal(runStaminaScale(c, tun), 1, 'rest brings it back');
});

test('no crew at all, and crew with empty lanes, end the run', () => {
  assert.ok(runToEnd(createRun(B, [], createPlan('x', []))));
  assert.notEqual(runToEnd(createRun(B, members(), {})).result, 'success');
});

test('extreme building sizes generate validly or refuse cleanly, and the big ones stay usable', () => {
  for (const size of [
    { w: 34, h: 34 },
    { w: 180, h: 34 },
    { w: 34, h: 180 },
    { w: 180, h: 180 },
    { w: 3, h: 3 },
    { w: 1e9, h: -5 },
  ]) {
    let built = null;
    try {
      built = generateBuilding({ seed: 'size', type: 'warehouse', size });
    } catch (e) {
      assert.match(e.message, /No valid/);
    }
    if (!built) continue;
    assert.deepEqual(validateBuilding(built), []);
    assert.ok(built.W <= 180 && built.H <= 180);
    const world = createRun(built, [standardMember('safecracker')], createPlan('x', ['safecracker']));
    const t = performance.now();
    world.run(30);
    assert.ok(performance.now() - t < 4000, `30 s took too long at ${built.W}x${built.H}`);
    assert.deepEqual(checkInvariants(world), []);
  }
});

test('unknown types, tiers and modifiers do not produce a broken level', () => {
  assert.throws(() => generateBuilding({ seed: 'x', type: 'nope' }));
  assert.deepEqual(validateBuilding(generateBuilding({ seed: 'x', type: 'bank', difficulty: 99 })), []);
  assert.deepEqual(
    validateBuilding(generateBuilding({ seed: 'x', type: 'bank', modifiers: ['nope', 'holiday'] })),
    [],
  );
});

test('a believed run hides what intel has not found, and full intel hides nothing', () => {
  const crew = [standardMember('safecracker')];
  const plan = createPlan('x', ['safecracker']);
  const dark = createRun(B, crew, plan, { believed: createIntel() });
  assert.ok(dark.guards.every((g) => g.unknown));
  assert.ok(dark.cameras.every((c) => c.state === 'off'));
  assert.ok(dark.sensors.every((s) => !s.armed));
  dark.run(200);
  assert.equal(dark.alert.level, 0, 'nothing unknown ever raises the alarm');
  const lit = createRun(B, crew, plan, { believed: fullIntel(B) });
  assert.ok(lit.guards.every((g) => !g.unknown));
});

test('a real run never treats an unknown plate as known', () => {
  const b = { ...generateBuilding({ seed: 'plates', type: 'bank', difficulty: 2 }) };
  b.sensors = [{ id: 0, kind: 'plate', f: b.ground, room: 0, armed: true, silent: false, cells: [[10, 10]] }];
  const crew = [standardMember('safecracker')];
  const known = createRun(b, crew, createPlan('x', ['safecracker']));
  assert.ok(known.avoidCost, 'with no intel limit, plates are avoided');
  const blind = createRun(b, crew, createPlan('x', ['safecracker']), { knownSensors: new Set() });
  assert.equal(blind.avoidCost, undefined);
});

test('removing a guard from play leaves no trace in clues when the body is hidden', () => {
  const crew = [standardMember('muscle')];
  const w = createRun(B, crew, createPlan('x', ['muscle']));
  const g = w.guards[1];
  w.disableGuard(g, 'ko', null, 'muscle');
  assert.ok(w.clues.includes(g.body));
  const body = g.body;
  w.removeClue(body);
  g.body = null;
  assert.ok(!w.clues.includes(body));
  assert.deepEqual(checkInvariants(w), []);
});

test('stress shards merge to exactly the single-thread answer', () => {
  const crew = [standardMember('safecracker')];
  const plan = createPlan('x', ['safecracker']);
  plan.lanes.safecracker.steps.push(S.enter(B.entries[0].id), S.exit());
  const whole = runStressTest(B, crew, plan, { runs: 10, seed: 's' });
  const merged = createStressState(B, crew, plan, { runs: 10, seed: 's' });
  for (const [from, to] of [
    [0, 3],
    [3, 7],
    [7, 10],
  ]) {
    const shard = createStressState(B, crew, plan, { runs: 10, seed: 's' });
    for (let i = from; i < to; i++) stressOneRun(shard, i);
    mergeTally(merged, shard.tally, shard.done);
  }
  assert.deepEqual(stressReport(merged), whole);
});

test('crew banter is deterministic and names who said it', () => {
  const crew = [standardMember('safecracker')];
  const w = createRun(B, crew, createPlan('x', ['safecracker']));
  const e = { type: 'alarm', t: 12.3, actor: 'safecracker' };
  assert.equal(banterFor(w, e), banterFor(w, e));
  assert.match(banterFor(w, e), /^Safecracker: "/);
  assert.equal(banterFor(w, { type: 'noise', t: 1 }), null);
});

test('the moving train is a full target: every approach kind is reachable and solvable data is present', () => {
  const t = generateBuilding({ seed: 'rail', type: 'train', difficulty: 2 });
  assert.deepEqual(validateBuilding(t), []);
  assert.equal(t.floors.length, 2);
  assert.ok(t.rooms.some((r) => r.kind === 'carMail' && r.target));
  assert.ok(new Set(t.entries.map((e) => e.kind)).has('roof'));
  assert.ok(BUILDING_TYPE_IDS.includes('train'));
});

test('the daily seed is shared by everyone on the same date and changes the next day', () => {
  const d1 = dailySeed(new Date(Date.UTC(2026, 10, 6, 1)));
  const d2 = dailySeed(new Date(Date.UTC(2026, 10, 6, 22)));
  assert.equal(d1, d2);
  assert.notEqual(d1, dailySeed(new Date(Date.UTC(2026, 10, 7, 1))));
});
