// Running a plan: wires a world to its crew and plan, applies recorded live orders at their
// exact tick, and scores the outcome. A run is fully described by { B, members, plan,
// variation, orders }, which is what makes replays and the stress test possible.
import { World } from './world.js';
import { createCrewAgent } from '../crew/agent.js';
import { crewStep, installLane, abortToExit, triggerBranch } from '../crew/executor.js';
import { sanitizePlan } from '../planning/plan.js';
import { LOOT_KINDS } from '../data/loot.js';
import { freeTileIn } from '../buildings/layout.js';

const GETAWAY_POLICE_SCALE = 0.1;
const PLATE_AVOID = 200;

export function createRun(B, members, rawPlan, opts = {}) {
  const { plan, warnings } = sanitizePlan(rawPlan, B, members);
  const crew = members.map((m, i) => createCrewAgent(m, i, B));
  const orders = (opts.orders ?? []).slice().sort((a, b) => a.tick - b.tick);
  let nextOrder = 0;
  let idleT = 0;
  const world = new World(B, {
    variation: opts.variation,
    tuning: opts.tuning,
    guardTiming: opts.guardTiming,
    hardMode: opts.hardMode,
    crew,
    crewStep,
    preStep(w) {
      while (nextOrder < orders.length && orders[nextOrder].tick <= w.tick)
        applyOrder(w, orders[nextOrder++]);
    },
    checkOutcome(w) {
      if (w.crew.every((c) => !c.active)) return finish(w, 'all out');
      if (w.t >= w.tun.maxHeistTime) return finish(w, 'out of time');
      const anyBusy = w.crew.some((c) => c.active && (!c.idle || c.work));
      idleT = anyBusy ? 0 : idleT + w.dt;
      if (idleT >= w.tun.idleEndTime) finish(w, 'no more steps');
    },
  });
  world.plan = plan;
  world.warnings = warnings;
  // Route around pressure plates the crew knows about. Unknown ones are a nasty surprise.
  const plates = new Set();
  const layer = B.W * B.H;
  for (const s of B.sensors) {
    if (s.kind !== 'plate') continue;
    if (opts.knownSensors && !opts.knownSensors.has(s.id)) continue;
    for (const [x, y] of s.cells) plates.add(s.f * layer + y * B.W + x);
  }
  if (plates.size) world.avoidCost = (node) => (plates.has(node) ? PLATE_AVOID : 0);
  world.orders = orders;
  world.recordOrder = (order) => {
    const o = { ...order, tick: world.tick };
    orders.push(o);
    nextOrder = orders.length;
    applyOrder(world, o);
    return o;
  };
  if (opts.believed) applyBelief(world, opts.believed);
  for (const c of crew) {
    const lane = plan.lanes[c.id];
    if (lane) installLane(c, lane);
    if (lane?.start && opts.freePlacement) {
      c.f = lane.start.f;
      c.x = lane.start.x + 0.5;
      c.y = lane.start.y + 0.5;
    }
    if (c.member.role === 'inside') {
      // They work here: already in uniform, with a staff card, somewhere staff belong.
      c.disguised = true;
      world.teamCard = Math.max(world.teamCard, 1);
      const home = B.rooms.find((r) => r.kind === 'staff' || r.kind === 'kitchen' || r.kind === 'office');
      const t = home && !lane?.start ? freeTileIn(B, home) : null;
      if (t) {
        c.f = home.f;
        c.x = t.x + 0.5;
        c.y = t.y + 0.5;
      }
    }
  }
  return world;
}

// The building as the crew believes it to be: anything intel has not found is switched off.
// Ghost previews and stress tests run against this, so planning cannot leak what is hidden.
function applyBelief(world, intel) {
  for (const g of world.guards) {
    if ((intel.guards[g.id] ?? 0) >= 1) continue;
    g.unknown = true;
    g.disabled = { kind: 'unknown', until: null, by: null };
    g.state = 'disabled';
    g.path = null;
    g.radioNext = undefined;
  }
  const cams = new Set(intel.cameras);
  for (const cam of world.cameras) {
    if (cams.has(cam.id)) continue;
    cam.unknown = true;
    cam.state = 'off';
  }
  const sensors = new Set(intel.sensors);
  for (const s of world.sensors) if (!sensors.has(s.id)) s.armed = false;
}

function applyOrder(world, order) {
  const c = world.crew.find((m) => m.id === order.member);
  world.log('order', { order: order.type, member: order.member });
  if (order.type === 'abortAll') {
    for (const m of world.crew) if (m.active) abortToExit(world, m, 'called off');
    return;
  }
  if (!c || !c.active) return;
  switch (order.type) {
    case 'abort':
      abortToExit(world, c, 'order');
      break;
    case 'branch':
      triggerBranch(world, c, order.branch);
      break;
    case 'insert':
      // A live order: run these steps now, then carry on with the plan.
      if (c.lane && Array.isArray(order.steps)) {
        c.lane.steps = [...order.steps, ...c.lane.steps.slice(c.lane.idx)];
        c.lane.idx = 0;
        c.lane.phase = 'trigger';
        c.lane.t = 0;
        c.work = null;
        c.path = null;
      }
      break;
    case 'posture':
      if (['sneak', 'walk', 'run'].includes(order.posture)) c.posture = order.posture;
      break;
    default:
      break;
  }
}

// Getting away. A clean exit is free; once police are on scene the driver's skill decides how
// much loot survives the chase. Deterministic: skill against pressure, no dice.
function getawayResult(world) {
  const a = world.alert;
  if (!a.policeHere) return { chased: false, lostFraction: 0 };
  const driver = world.crew
    .filter((c) => c.status === 'escaped')
    .reduce((m, c) => Math.max(m, c.member.stats.drive), 1);
  const pressure = world.tun.policeUnits * GETAWAY_POLICE_SCALE + (world.t - a.policeAt) / 300;
  return { chased: true, lostFraction: Math.max(0, Math.min(0.8, pressure - driver * 0.14)) };
}

function finish(world, reason) {
  const z = world.B.exitZone;
  for (const c of world.crew) {
    if (!c.active) continue;
    c.active = false;
    // Anyone still at the van when the job ends is already away. Anyone else is not.
    if (c.f === z.f && c.x >= z.x && c.y >= z.y && c.x < z.x + z.w && c.y < z.y + z.h) {
      c.status = 'escaped';
      for (const id of c.carrying) world.secured.push(id);
    } else c.status = 'left behind';
  }
  const lootItems = world.secured.map((id) => world.loot[id]);
  const raw = lootItems.reduce((sum, l) => sum + l.value, 0);
  const getaway = getawayResult(world);
  const value = Math.round(raw * (1 - getaway.lostFraction));
  const escaped = world.crew.filter((c) => c.status === 'escaped');
  const target = lootItems.some((l) => l.target);
  let result = 'failed';
  if (escaped.length && target && escaped.length === world.crew.length) result = 'success';
  else if (escaped.length && lootItems.length) result = 'partial';
  else if (escaped.length) result = 'escaped';
  const s = world.stats;
  const ghost =
    result === 'success' &&
    s.detections === 0 &&
    s.alarms === 0 &&
    s.kos === 0 &&
    s.footage === 0 &&
    !s.policeCalled;
  const clean = result === 'success' && s.alarms === 0 && !s.policeCalled && s.detections === 0;
  world.outcome = {
    result,
    reason,
    time: world.t,
    value,
    rawValue: raw,
    loot: lootItems.map((l) => ({ id: l.id, kind: l.kind, value: l.value, label: LOOT_KINDS[l.kind].label })),
    target,
    escaped: escaped.map((c) => c.id),
    captured: world.crew.filter((c) => c.status === 'captured').map((c) => c.id),
    leftBehind: world.crew.filter((c) => c.status === 'left behind').map((c) => c.id),
    getaway,
    stats: { ...s, toolUses: { ...s.toolUses } },
    clean,
    ghost,
    alertPeak: Math.max(0, ...world.alert.reasons.map((r) => r.level)),
  };
  world.log('outcome', { result, reason, value });
}

export function runToEnd(world) {
  while (!world.outcome) world.step();
  return world.outcome;
}
