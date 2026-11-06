import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateBuilding } from '../src/buildings/generator.js';
import { createRun, runToEnd } from '../src/sim/engine.js';
import { createPlan, S, sanitizePlan } from '../src/planning/plan.js';
import { standardMember, generateMember } from '../src/crew/members.js';
import { createRng } from '../src/sim/rng.js';
import { ROLE_IDS } from '../src/data/roles.js';
import { describeAction, chooseOpenMethod } from '../src/crew/actions.js';
import { updateSensors, laserOn, disarmAll } from '../src/security/sensors.js';
import { cameraDirAt } from '../src/security/cameras.js';

const sealed = (B) => ({ ...B, guards: [], cameras: [], sensors: [], civilians: [] });

function setup(type = 'bank', roles = ['safecracker'], seed = 'crew') {
  const B = generateBuilding({ seed, type });
  const members = roles.map((r) => standardMember(r));
  return { B, members };
}

test('generated members stay in range and every role is available', () => {
  const rng = createRng('m');
  for (const role of ROLE_IDS) {
    for (let i = 0; i < 20; i++) {
      const m = generateMember(rng, role, `${role}${i}`);
      assert.equal(m.role, role);
      for (const v of Object.values(m.stats)) assert.ok(v >= 1 && v <= 5);
      assert.ok(m.loyalty >= 0 && m.loyalty <= 100 && m.cost > 0 && m.quirks.length >= 1);
    }
  }
});

test('lock logic: skill gates picking, tools give louder alternatives', () => {
  const { B, members } = setup();
  const w = createRun(sealed(B), members, createPlan('x', ['safecracker']));
  const c = w.crew[0];
  c.tools = { lockpicks: 999 };
  assert.equal(chooseOpenMethod(w, c, { type: 'pin', level: 3 }, 'auto'), 'pick');
  c.member = { ...c.member, stats: { ...c.member.stats, lockpick: 1 } };
  assert.equal(chooseOpenMethod(w, c, { type: 'pin', level: 3 }, 'auto'), null);
  c.tools.drill = 1;
  assert.equal(chooseOpenMethod(w, c, { type: 'pin', level: 3 }, 'auto'), 'drill');
  assert.equal(chooseOpenMethod(w, c, { type: 'biometric', level: 4 }, 'auto'), null);
  c.tools.thermite = 1;
  assert.equal(chooseOpenMethod(w, c, { type: 'biometric', level: 4 }, 'auto'), 'thermite');
  w.teamCard = 2;
  assert.equal(chooseOpenMethod(w, c, { type: 'keycard', level: 2 }, 'auto'), 'keycard');
});

test('higher skill picks faster; drill is louder than picks', () => {
  const { B } = setup();
  const pro = standardMember('safecracker');
  const novice = {
    ...standardMember('safecracker'),
    id: 'n',
    stats: { ...standardMember('safecracker').stats, lockpick: 3 },
  };
  const w = createRun(sealed(B), [pro, novice], createPlan('x', [pro.id, novice.id]));
  const door = w.doors.find((d) => d.lock.type === 'pin' && d.lock.level <= 3);
  const step = { action: 'pick', target: { ref: `door:${door.id}` } };
  const a = describeAction(w, w.crew[0], step);
  const b = describeAction(w, w.crew[1], step);
  assert.ok(a.ok && b.ok && a.time < b.time);
  const d = describeAction(w, w.crew[0], { action: 'drill', target: { ref: `door:${door.id}` } });
  assert.ok(d.noise > a.noise);
});

test('a looped camera stops seeing, then glitches when the loop runs out', () => {
  const { B, members } = setup('bank', ['hacker']);
  const w = createRun({ ...sealed(B), cameras: B.cameras }, members, createPlan('x', [members[0].id]));
  const cam = w.cameras[0];
  w.crew[0].x = cam.x;
  w.crew[0].y = cam.y;
  w.crew[0].f = cam.f;
  const r = describeAction(w, w.crew[0], { action: 'loop', target: { ref: `camera:${cam.id}` } });
  assert.ok(r.ok);
  r.finish();
  assert.equal(cam.state, 'looped');
  w.tick = Math.ceil(w.tun.loopDuration / w.dt) + 2;
  w.step();
  assert.equal(cam.state, 'on');
  assert.ok(w.events.some((e) => e.type === 'loopGlitch'));
});

test('cameras sweep on a fixed cycle', () => {
  const cam = { dir: 0, sweep: 1, phase: 0, period: 10 };
  assert.ok(Math.abs(cameraDirAt(cam, 0)) < 1e-9);
  assert.ok(Math.abs(cameraDirAt(cam, 2.5) - 0.5) < 1e-9);
  assert.ok(Math.abs(cameraDirAt(cam, 7.5) + 0.5) < 1e-9);
});

function sensorWorld(sensor) {
  const { B, members } = setup();
  const base = sealed(B);
  const w = createRun(
    { ...base, sensors: [{ id: 0, armed: true, silent: false, f: B.ground, room: 0, ...sensor }] },
    members,
    createPlan('x', [members[0].id]),
  );
  const c = w.crew[0];
  c.f = B.ground;
  return { w, c };
}

test('pressure plate trips on the exact tile only', () => {
  const { w, c } = sensorWorld({ kind: 'plate', cells: [[10, 10]] });
  c.x = 9.5;
  c.y = 10.5;
  updateSensors(w);
  assert.equal(w.stats.sensorTrips, 0);
  c.x = 10.5;
  updateSensors(w);
  assert.equal(w.stats.sensorTrips, 1);
  assert.ok(w.alert.level >= 3);
});

test('motion sensor ignores a sneaking crew member', () => {
  const { w, c } = sensorWorld({ kind: 'motion', x: 2, y: 2, radius: 3 });
  c.f = w.B.ground;
  c.x = 3.5;
  c.y = 2.5;
  c.moving = true;
  c.posture = 'sneak';
  updateSensors(w);
  assert.equal(w.stats.sensorTrips, 0);
  c.posture = 'walk';
  updateSensors(w);
  assert.equal(w.stats.sensorTrips, 1);
});

test('laser only fires while on, and a silent sensor calls police without an alarm', () => {
  const s = { on: 3, off: 2, phase: 0 };
  assert.equal(laserOn(s, 1), true);
  assert.equal(laserOn(s, 4), false);
  const { w, c } = sensorWorld({ kind: 'plate', cells: [[6, 6]], silent: true });
  c.x = 6.5;
  c.y = 6.5;
  updateSensors(w);
  assert.equal(w.alert.alarmAt, null);
  assert.ok(w.alert.policeCalledAt !== null);
});

test('a disarmed panel stops every sensor', () => {
  const { w, c } = sensorWorld({ kind: 'plate', cells: [[6, 6]] });
  disarmAll(w);
  c.x = 6.5;
  c.y = 6.5;
  updateSensors(w);
  assert.equal(w.stats.sensorTrips, 0);
});

test('stress builds near a guard and a nervy member freezes before bolting', () => {
  const { B } = setup();
  const m = { ...standardMember('hacker'), stats: { ...standardMember('hacker').stats, nerve: 1 } };
  const plan = createPlan('x', [m.id]);
  plan.lanes[m.id].steps.push(S.wait({ kind: 'now' }, 9999));
  const w = createRun({ ...sealed(B), guards: [B.guards[1]] }, [m], plan);
  const c = w.crew[0];
  const g = w.guards[0];
  g.state = 'patrol';
  const preStep = w.preStep;
  w.preStep = (wd, dt) => {
    preStep(wd, dt);
    c.f = g.f;
    c.x = g.x + 1;
    c.y = g.y;
    g.awareness[0] = 0.9;
  };
  // Stop the guard ending the test early, so it measures only stress.
  g.def = { ...g.def, sharpness: 0 };
  w.tun.catchTime = 1e9;
  for (let i = 0; i < 400 && !c.bolted; i++) w.step();
  assert.ok(
    w.events.some((e) => e.type === 'panic' && e.kind === 'freeze'),
    'froze',
  );
  assert.ok(c.bolted, 'bolted');
});

test('carrying heavy loot slows a crew member', () => {
  const { B, members } = setup();
  const target = B.loot[0];
  const plan = createPlan('x', [members[0].id]);
  plan.lanes[members[0].id].steps.push(S.move(B.ground, 2, 2, 'walk', { cautious: false }));
  const run = (carry) => {
    const w = createRun(sealed(B), members, plan);
    if (carry) {
      w.crew[0].carrying = [target.id];
      w.loot[target.id].weight = 60;
    }
    const c = w.crew[0];
    const x0 = c.x;
    const y0 = c.y;
    for (let i = 0; i < 50; i++) w.step();
    return Math.hypot(c.x - x0, c.y - y0);
  };
  assert.ok(run(true) < run(false));
});

test('a sealed building lets a crew walk to the target and back out', () => {
  const { B, members } = setup('warehouse', ['safecracker']);
  const loot = B.loot.find((l) => l.target);
  const front = B.entries.find((e) => e.kind === 'front');
  const plan = createPlan('x', [members[0].id]);
  plan.lanes[members[0].id].steps.push(
    S.enter(front.id),
    S.action('open', `container:${loot.containerId}`),
    S.action('grab', `loot:${loot.id}`),
    S.exit('walk'),
  );
  const w = createRun(sealed(B), members, plan);
  const out = runToEnd(w);
  assert.equal(out.result, 'success', JSON.stringify(w.events.filter((e) => e.type === 'stepFailed')));
  assert.ok(out.value > 0);
});

test('window entry needs its tools; a crew without a rope fails on an upper window', () => {
  const B = generateBuilding({ seed: 'win', type: 'museum' });
  const entry = B.entries.find((e) => e.kind === 'window' && e.f > B.ground);
  const m = standardMember('hacker');
  const plan = createPlan('x', [m.id]);
  plan.lanes[m.id].steps.push(S.enter(entry.id), S.exit('walk'));
  const w = createRun(sealed(B), [m], plan);
  runToEnd(w);
  assert.ok(w.events.some((e) => e.type === 'stepFailed' && /rope/.test(e.reason)));
});

test('contingency: on alarm the crew member switches to the named branch', () => {
  const { B, members } = setup();
  const id = members[0].id;
  const plan = createPlan('x', [id]);
  plan.lanes[id].steps.push(S.wait({ kind: 'now' }, 300));
  plan.lanes[id].branches.flee = [S.exit('run')];
  plan.lanes[id].contingencies.push({ on: 'alarm', branch: 'flee' });
  const w = createRun(sealed(B), members, plan);
  w.run(5);
  w.raiseAlarm(0, 'test', { f: B.ground, x: 5, y: 5 });
  runToEnd(w);
  assert.ok(w.events.some((e) => e.type === 'contingency' && e.branch === 'flee'));
});

test('plan sanitizing drops bad data and warns, and never throws', () => {
  const { B, members } = setup();
  const junk = [
    null,
    7,
    'x',
    {},
    { lanes: 3 },
    {
      lanes: {
        [members[0].id]: {
          steps: [
            null,
            { kind: 'nope' },
            { kind: 'move', target: { f: 99, x: -1, y: 1e9 } },
            { kind: 'action', action: 'explode' },
            { kind: 'wait', seconds: NaN, trigger: { kind: 'zzz' } },
          ],
        },
      },
    },
  ];
  for (const p of junk) {
    const { plan } = sanitizePlan(p, B, members);
    assert.ok(plan.lanes[members[0].id]);
    runToEnd(createRun(sealed(B), members, plan));
  }
  const { warnings } = sanitizePlan(junk[5], B, members);
  assert.ok(warnings.length >= 3);
});

test('same plan and seed give byte-identical outcomes, and speed of stepping does not matter', () => {
  const { B, members } = setup('bank', ['safecracker']);
  const loot = B.loot.find((l) => l.target);
  const front = B.entries.find((e) => e.kind === 'front');
  const id = members[0].id;
  const plan = createPlan('x', [id]);
  plan.lanes[id].steps.push(
    S.enter(front.id),
    S.action('open', `container:${loot.containerId}`),
    S.action('grab', `loot:${loot.id}`),
    S.exit(),
  );
  const a = createRun(B, members, plan);
  const b = createRun(B, members, plan);
  runToEnd(a);
  // Stepped in irregular batches, as a variable frame rate would.
  let batch = 1;
  while (!b.outcome) {
    for (let i = 0; i < batch && !b.outcome; i++) b.step();
    batch = (batch % 7) + 1;
  }
  assert.equal(JSON.stringify(a.events), JSON.stringify(b.events));
  assert.equal(JSON.stringify(a.outcome), JSON.stringify(b.outcome));
});
