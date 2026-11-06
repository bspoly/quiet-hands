import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  newCampaign,
  hire,
  buyTool,
  buyUpgrade,
  advanceDays,
  applyAftermath,
  maxDifficulty,
  heatTuning,
  repayBoss,
  dismiss,
  toolPrice,
} from '../src/campaign/campaign.js';
import {
  createIntel,
  gatherIntel,
  INTEL_IDS,
  fullIntel,
  intelCoverage,
  intelErrorRate,
} from '../src/campaign/casing.js';
import { evaluateRun, evaluateStress, award } from '../src/campaign/achievements.js';
import { defaultSave, serialize, deserialize, writeSave, readSave, cleanCampaign } from '../src/save/save.js';
import { encodeLevel, decodeLevel } from '../src/save/levelCodec.js';
import { generateBuilding } from '../src/buildings/generator.js';
import { T } from '../src/data/tunables.js';

const out = (o = {}) => ({
  result: 'success',
  value: 100000,
  rawValue: 100000,
  time: 200,
  escaped: [],
  captured: [],
  leftBehind: [],
  clean: false,
  ghost: false,
  getaway: { chased: false, lostFraction: 0 },
  stats: { alarms: 0, kos: 0, footage: 0, policeCalled: false, captured: 0, kills: 0 },
  ...o,
});

test('new campaign is deterministic and starts playable', () => {
  const a = newCampaign('s');
  assert.equal(JSON.stringify(a), JSON.stringify(newCampaign('s')));
  assert.ok(a.crew.length === 3 && a.jobs.length === 3 && a.pool.length === 5);
  assert.ok(a.funds > 0 && a.boss.debt > 0);
});

test('hiring costs money and refuses without it', () => {
  const c = newCampaign('h');
  const m = c.pool[0];
  const before = c.funds;
  assert.ok(hire(c, m.id).ok);
  assert.equal(c.funds, before - m.cost);
  assert.ok(c.crew.includes(m));
  c.funds = 0;
  assert.equal(hire(c, c.pool[0].id).ok, false);
});

test('tools and upgrades spend money; workshop cuts prices', () => {
  const c = newCampaign('t');
  c.funds = 1e6;
  const base = toolPrice(c, 'drill');
  assert.ok(buyUpgrade(c, 'workshop').ok);
  assert.ok(toolPrice(c, 'drill') < base);
  const m = c.crew[0];
  const had = m.loadout.emp ?? 0;
  assert.ok(buyTool(c, m.id, 'emp').ok);
  assert.ok(m.loadout.emp > had);
  buyUpgrade(c, 'workshop');
  assert.equal(buyUpgrade(c, 'workshop').ok, false, 'max level');
});

test('reputation unlocks harder and richer work', () => {
  const c = newCampaign('r');
  assert.equal(maxDifficulty(c), 0);
  c.rep = 60;
  assert.equal(maxDifficulty(c), 2);
});

test('time heals and cools, and deadlines expire', () => {
  const c = newCampaign('d');
  c.heat = 50;
  c.crew[0].fatigue = 50;
  advanceDays(c, 3);
  assert.ok(c.heat < 50 && c.crew[0].fatigue < 50);
  assert.equal(c.day, 4);
  for (const j of c.jobs) assert.ok(j.deadline > c.day);
});

test('heat brings the police sooner', () => {
  const c = newCampaign('heat');
  c.heat = 100;
  assert.ok(heatTuning(c).policeEta < T.policeEta);
});

test('aftermath pays out, splits, and reports', () => {
  const c = newCampaign('a');
  const job = c.jobs[0];
  const ids = c.crew.map((m) => m.id);
  const before = c.funds;
  const r = applyAftermath(c, job, out({ escaped: ids, clean: true }), ids);
  assert.ok(r.payout > 0 && c.funds === before + r.payout);
  assert.equal(r.fenced, Math.round(100000 * T.fenceRate));
  assert.equal(r.fenced, r.bossCut + r.crewCut + r.payout);
  assert.ok(c.rep > 0);
  assert.ok(!c.jobs.includes(job));
  assert.equal(c.done.length, 1);
});

test('a loud job costs heat, tightens the next job of that type, and a low-loyalty capture talks', () => {
  const c = newCampaign('b');
  const job = c.jobs[0];
  const [a, b] = c.crew;
  b.loyalty = 5;
  const r = applyAftermath(
    c,
    job,
    out({
      result: 'partial',
      escaped: [a.id],
      captured: [b.id],
      stats: { alarms: 2, kos: 1, footage: 3, policeCalled: true, captured: 1, kills: 0 },
    }),
    [a.id, b.id],
  );
  assert.ok(r.heatGained > 20);
  assert.deepEqual(r.betrayals, [b.name]);
  assert.ok(!c.crew.includes(b));
  assert.ok(c.consequences.alertedTypes.includes(job.type));
});

test('a captured loyal crew member is bailed out, or lost if you cannot pay', () => {
  const c = newCampaign('bail');
  const m = c.crew[1];
  m.loyalty = 90;
  applyAftermath(c, c.jobs[0], out({ result: 'failed', value: 0, rawValue: 0, captured: [m.id] }), [m.id]);
  assert.ok(c.crew.includes(m) && m.injury >= 1);
  c.funds = 0;
  const r = applyAftermath(c, c.jobs[0], out({ result: 'failed', value: 0, rawValue: 0, captured: [m.id] }), [
    m.id,
  ]);
  assert.ok(r.losses.includes(m.name) && !c.crew.includes(m));
});

test('hard mode makes violence burn', () => {
  const stats = { alarms: 0, kos: 1, footage: 0, policeCalled: false, captured: 0, kills: 1 };
  const soft = newCampaign('v');
  const hard = newCampaign('v', { hardMode: true });
  const a = applyAftermath(soft, soft.jobs[0], out({ stats }), []);
  const b = applyAftermath(hard, hard.jobs[0], out({ stats }), []);
  assert.ok(b.heatGained >= a.heatGained + T.violenceHeat);
});

test('paying the boss clears debt and builds favour', () => {
  const c = newCampaign('boss');
  const debt = c.boss.debt;
  assert.ok(repayBoss(c, 4000).ok);
  assert.equal(c.boss.debt, debt - 4000);
  assert.ok(c.boss.favour > 0);
  c.funds = 0;
  assert.equal(repayBoss(c, 100).ok, false);
});

test('dismissing a disloyal member costs heat', () => {
  const c = newCampaign('x');
  c.crew[0].loyalty = 1;
  assert.ok(dismiss(c, c.crew[0].id).ok);
  assert.ok(c.heat > 0);
});

test('intel sources reveal different things', () => {
  const B = generateBuilding({ seed: 'intel', type: 'bank' });
  const intel = createIntel();
  gatherIntel(B, intel, 'blueprints');
  assert.equal(intel.rooms.length, B.rooms.length);
  assert.equal(Object.keys(intel.guards).length, 0, 'blueprints show no security');
  assert.equal(gatherIntel(B, createIntel(), 'feeds', { crewRoles: [] }).ok, false, 'needs a hacker');
  const i2 = createIntel();
  gatherIntel(B, i2, 'feeds', { crewRoles: ['hacker'] });
  assert.equal(i2.cameras.length, B.cameras.length);
  const i3 = createIntel();
  gatherIntel(B, i3, 'inside');
  assert.ok(i3.schedule && i3.sensors.length === B.sensors.length);
});

test('all intel sources run safely on every kind of building, and more intel means fewer errors', () => {
  for (const type of ['bank', 'train', 'mansion']) {
    const B = generateBuilding({ seed: 'all', type });
    const intel = createIntel();
    const low = intelErrorRate(B, intel, 0.1);
    for (const id of INTEL_IDS)
      assert.ok(gatherIntel(B, intel, id, { crewRoles: ['hacker'], seed: 'q', floor: 0 }).ok);
    assert.ok(intelErrorRate(B, intel, 0.1) <= low);
    assert.ok(intelCoverage(B, intel) > intelCoverage(B, createIntel()));
    assert.equal(intelCoverage(B, fullIntel(B)), 1);
  }
});

test('stale blueprints are flagged after a renovation', () => {
  const B = generateBuilding({ seed: 'reno', type: 'bank', modifiers: ['renovation'] });
  const intel = createIntel();
  gatherIntel(B, intel, 'blueprints');
  assert.ok(intel.staleLayout);
});

test('achievements only come from wins, and award adds each once', () => {
  assert.deepEqual(evaluateRun(out({ result: 'failed' }), {}), []);
  const got = evaluateRun(out({ ghost: true, clean: true, time: 50 }), {
    crewSize: 1,
    par: { fastest: { time: 100 } },
  });
  for (const a of ['ghost', 'noAlarms', 'noKnockouts', 'solo', 'underPar']) assert.ok(got.includes(a), a);
  assert.deepEqual(evaluateStress({ runs: 100, successRate: 1 }), ['perfectStress']);
  assert.deepEqual(evaluateStress({ runs: 20, successRate: 1 }), []);
  const list = [];
  assert.deepEqual(award(list, ['a', 'b']), ['a', 'b']);
  assert.deepEqual(award(list, ['a', 'c']), ['c']);
});

test('save round trip preserves the campaign', () => {
  const s = defaultSave();
  s.campaign = newCampaign('save');
  s.settings.palette = 'tritanopia';
  const r = deserialize(serialize(s));
  assert.ok(r.ok);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.save.campaign.funds, s.campaign.funds);
  assert.equal(r.save.settings.palette, 'tritanopia');
  assert.equal(r.save.campaign.crew[0].name, s.campaign.crew[0].name);
  assert.equal(JSON.stringify(cleanCampaign(r.save.campaign)), JSON.stringify(r.save.campaign));
});

test('edited saves load with a warning; nonsense is refused', () => {
  const s = defaultSave();
  const text = serialize(s).replace('standard', 'highContrast');
  const r = deserialize(text);
  assert.ok(r.ok && r.warnings.length === 1);
  for (const bad of [
    '',
    'x',
    '{}',
    '[]',
    'null',
    '{"app":"quiet-hands"}',
    '{"app":"quiet-hands","body":"nope"}',
    '{"app":"quiet-hands","body":"[]","sum":1}',
  ])
    assert.equal(deserialize(bad).ok, false, bad);
  assert.equal(
    deserialize(JSON.stringify({ app: 'quiet-hands', body: JSON.stringify({ version: 99 }), sum: 0 })).ok,
    false,
  );
});

test('property: arbitrary JSON in a save never throws and never yields out-of-range values', () => {
  fc.assert(
    fc.property(fc.jsonValue(), fc.jsonValue(), (a, b) => {
      const body = JSON.stringify({
        version: 1,
        campaign: { seed: 's', crew: [a], pool: b, funds: a, heat: b, jobs: [a, b], boss: a, rivals: b },
        settings: a,
        plans: b,
        levels: a,
        achievements: b,
      });
      const r = deserialize(JSON.stringify({ app: 'quiet-hands', body, sum: 0 }));
      assert.ok(r.ok);
      const c = r.save.campaign;
      if (c) {
        assert.ok(Number.isFinite(c.funds) && c.heat >= 0 && c.heat <= 100);
        for (const m of c.crew) for (const v of Object.values(m.stats)) assert.ok(v >= 1 && v <= 5);
      }
    }),
    { numRuns: 300 },
  );
});

test('storage failures never throw', () => {
  const broken = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('full');
    },
  };
  assert.equal(writeSave(broken, defaultSave()).ok, false);
  const r = readSave(broken);
  assert.ok(r.ok && r.warnings.length);
  const mem = {
    v: null,
    getItem() {
      return this.v;
    },
    setItem(_k, v) {
      this.v = v;
    },
  };
  assert.ok(readSave(mem).ok);
  writeSave(mem, defaultSave());
  assert.ok(readSave(mem).ok);
  mem.v = 'garbage';
  const g = readSave(mem);
  assert.ok(g.ok && g.corrupt === 'garbage', 'corrupt saves are kept for the player, not deleted');
});

test('level codec round trips and rejects corrupt codes', () => {
  const B = generateBuilding({ seed: 'codec', type: 'museum' });
  const text = encodeLevel(B, { name: 'Test' });
  const r = decodeLevel(text);
  assert.ok(r.ok, r.reason);
  assert.equal(r.meta.name, 'Test');
  assert.deepEqual(Array.from(r.B.floors[0].tiles), Array.from(B.floors[0].tiles));
  assert.equal(r.B.guards.length, B.guards.length);
  const doc = JSON.parse(text);
  for (const mutate of [
    (d) => (d.W = -4),
    (d) => (d.W = 1e9),
    (d) => (d.floors = []),
    (d) => (d.floors[0].tiles = [1, 5]),
    (d) => (d.guards[0].route[0].x = 9999),
    (d) => (d.exitZone = null),
    (d) => delete d.rooms,
    (d) => (d.entries = []),
    (d) => (d.loot = []),
  ]) {
    const copy = JSON.parse(JSON.stringify(doc));
    mutate(copy);
    assert.equal(decodeLevel(JSON.stringify(copy)).ok, false);
  }
  assert.equal(decodeLevel('nonsense').ok, false);
});
