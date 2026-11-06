// Runs one crew member's lane of the plan. Each tick: stress, contingencies, then the current
// step: wait for its trigger, then move, act, signal, follow or leave.
import { followPath, hasPath, clearPath, setPath, agentNode, turnToward } from '../sim/agent.js';
import { nodeOf, decodeNode, findPath } from '../sim/pathfind.js';
import { describeAction, chooseOpenMethod, isLocked, resolveRef, REACH, carriedWeight } from './actions.js';
import { updateStress } from './stress.js';
import { updateVisibility, updateStamina, runStaminaScale } from './visibility.js';
import { tileExposed, nearestHiddenTile, laserBlocks, onLaserCell } from './caution.js';
import { SURFACE_NOISE, TILE, DIRS8 } from '../buildings/tiles.js';
import { memberScale } from './members.js';
import { cameraDirAt, cameraLive } from '../security/cameras.js';
import { sightStrength } from '../perception/vision.js';
import { setDoorOpen } from '../sim/grid.js';

const CAUTION_TICKS = 2;
const FOOT_WEIGHT = 0.35;
const DEFAULT_WAIT_LIMIT = 60;
const COMMIT_TIME = 5;
const EVADE_WAIT_COST = 2;
const EVADE_SPEED_SCALE = 1.7;
const NO_ROUTE_RETRY = 4;
const REACH_TIMEOUT = 420;
// Actions done from a distance: how close the crew member needs to walk first.
const RANGED = { emp: 9, smoke: 9, jam: 9, distract: 9, tranq: 5, loop: 10 };
const FOLLOW_GAP = 1.6;
const REPATH_FOLLOW = 1;
const NOISE_PULSE = 1;
const DOOR_CLOSE_DIST = 1.4;
const CUT_NOTICE = 1;
const LINK_COST = 8;
const scratch = {};

export function installLane(c, lane) {
  c.lane = {
    steps: lane.steps,
    branches: lane.branches ?? {},
    contingencies: lane.contingencies ?? [],
    idx: 0,
    phase: 'trigger',
    t: 0,
    fired: new Set(),
    name: 'main',
  };
  // Known from the start, so a leader can route through doors only a follower can open.
  const first = lane.steps[0];
  if (first?.kind === 'follow') c.followTarget = first.member;
}

function startBranch(world, c, name, why) {
  const steps = c.lane.branches[name];
  if (!steps) return false;
  world.log('contingency', { actor: c.id, branch: name, why, f: c.f, x: c.x, y: c.y });
  c.lane.steps = steps;
  c.lane.idx = 0;
  c.lane.phase = 'trigger';
  c.lane.t = 0;
  c.lane.name = name;
  c.work = null;
  c.evading = false;
  clearPath(c);
  return true;
}

export function triggerBranch(world, c, name) {
  return startBranch(world, c, name, 'order');
}

// Abort: drop everything and head for the van.
export function abortToExit(world, c, why) {
  world.log('abort', { actor: c.id, why, f: c.f, x: c.x, y: c.y });
  c.lane = {
    steps: [
      { id: 'abort', kind: 'exit', mode: 'run', cautious: false, autoOpen: true, trigger: { kind: 'now' } },
    ],
    branches: {},
    contingencies: [],
    idx: 0,
    phase: 'trigger',
    t: 0,
    fired: new Set(),
    name: 'abort',
  };
  c.work = null;
  c.evading = false;
  clearPath(c);
}

function fireContingency(world, c, event) {
  const lane = c.lane;
  if (!lane || lane.fired.has(event)) return;
  const con = lane.contingencies.find((k) => k.on === event);
  if (!con) return;
  lane.fired.add(event);
  startBranch(world, c, con.branch, event);
}

function checkContingencies(world, c) {
  if (!c.lane || !c.lane.contingencies.length) return;
  if (c.flagged?.size) fireContingency(world, c, 'spotted');
  if (world.alert.alarmAt !== null) fireContingency(world, c, 'alarm');
  if (world.alert.policeCalledAt !== null && (!world.alert.silent || c.tools.comms > 0))
    fireContingency(world, c, 'police');
  if (world.crew.some((o) => o !== c && o.status === 'captured')) fireContingency(world, c, 'teammateDown');
}

function triggerMet(world, c, step, lane) {
  const t = step.trigger;
  switch (t?.kind) {
    case 'at':
      return world.t >= t.value;
    case 'after':
      return lane.t >= (t.value ?? 0);
    case 'signal':
      return world.signals.has(t.value);
    case 'clear':
      return !tileExposed(world, c, c.f, Math.floor(c.x), Math.floor(c.y));
    case 'guardLeaves': {
      const g = world.guards[t.guard];
      if (!g || g.disabled) return true;
      if (t.room !== undefined) {
        const r = world.B.rooms[t.room];
        if (!r) return true;
        return g.f !== r.f || g.x < r.x || g.y < r.y || g.x > r.x + r.w || g.y > r.y + r.h;
      }
      return g.f !== c.f || Math.hypot(g.x - c.x, g.y - c.y) > (t.value ?? 6);
    }
    case 'cameraAway': {
      const cam = world.cameras[t.camera];
      if (!cam || !cameraLive(world, cam)) return true;
      const tile = t.tile ?? { f: c.f, x: Math.floor(c.x), y: Math.floor(c.y) };
      if (tile.f !== cam.f) return true;
      const view = { ...cam.view, dir: cameraDirAt(cam, world.t) };
      return !sightStrength(
        world.grid.floors[cam.f],
        world.grid.W,
        view,
        { x: tile.x + 0.5, y: tile.y + 0.5, low: c.low, moveFactor: c.moveFactor },
        world.tun,
      ).seen;
    }
    default:
      return true;
  }
}

function canPassDoor(world, c, d, autoOpen) {
  if (d.open || d.destroyed || !isLocked(d)) return true;
  if (!autoOpen) return false;
  if (chooseOpenMethod(world, c, d.lock, 'auto')) return true;
  // A teammate following this crew member may be able to open it for them.
  return world.crew.some(
    (o) => o !== c && o.active && o.followTarget === c.id && chooseOpenMethod(world, o, d.lock, 'auto'),
  );
}

function rulesFor(world, c, autoOpen) {
  const bulky = c.carrying.some((id) => world.loot[id].size >= 3);
  return {
    canDoor: (d) => canPassDoor(world, c, d, autoOpen),
    vents: !bulky,
    links: world.links,
    avoid: world.avoidCost,
    closedVent: (fl, i) => isGratedVent(world, fl, i),
  };
}

// An exterior vent has a grate on it until an enter step takes it off.
function isGratedVent(world, fl, i) {
  for (const e of world.entries) {
    if (!e.ventTile || e.opened) continue;
    if (world.grid.floors[e.f] === fl && e.ventTile.y * world.grid.W + e.ventTile.x === i) return true;
  }
  return false;
}

function goalNodeFor(world, c, step) {
  const t = step.target;
  if (t && t.ref) {
    const o = resolveRef(world, t.ref);
    if (!o) return -1;
    return nodeOf(world.grid, o.f, o.x, o.y);
  }
  return nodeOf(world.grid, t.f, t.x, t.y);
}

function speedFor(world, c) {
  const { tun, grid } = world;
  const s = c.member.stats;
  let base = c.posture === 'sneak' ? tun.sneakSpeed : c.posture === 'run' ? tun.runSpeed : tun.walkSpeed;
  base *= 0.85 + s.speed * 0.05;
  if (c.posture === 'run') base *= runStaminaScale(c, tun);
  const free = tun.carryFreeKg + memberScale(c.member, 'carryBonus') - 1 + (s.strength - 3) * 3;
  const over = Math.max(0, carriedWeight(world, c) - free);
  base *= Math.max(tun.minCarrySpeedScale, 1 - over * tun.carrySlowPerKg);
  if (grid.floors[c.f].tiles[Math.floor(c.y) * grid.W + Math.floor(c.x)] === TILE.VENT)
    base *= tun.ventSpeedScale;
  if (c.member.injury) base *= 1 - c.member.injury * 0.12;
  if (c.evading) base *= EVADE_SPEED_SCALE;
  return base;
}

function footstep(world, c) {
  const { tun, grid } = world;
  const fl = grid.floors[c.f];
  const i = Math.floor(c.y) * grid.W + Math.floor(c.x);
  if (fl.tiles[i] === TILE.VENT) {
    const vs = c.member.quirks?.includes('claustrophobic') ? 25 : 0;
    c.stress = Math.min(100, c.stress + vs * 0.1);
    return;
  }
  const base = c.posture === 'sneak' ? tun.noiseSneak : c.posture === 'run' ? tun.noiseRun : tun.noiseWalk;
  const stealth = 1.2 - c.member.stats.stealth * 0.07;
  const radius =
    base *
    SURFACE_NOISE[fl.surface[i]] *
    stealth *
    memberScale(c.member, 'footScale') *
    memberScale(c.member, 'noiseScale');
  world.emitNoise(c.f, Math.floor(c.x), Math.floor(c.y), radius, 'footstep', c.id, FOOT_WEIGHT);
}

function closeDoorBehind(world, c) {
  const { grid } = world;
  const fl = grid.floors[c.f];
  const did = fl.doorAt[Math.floor(c.y) * grid.W + Math.floor(c.x)];
  if (did >= 0) {
    c.lastDoor = grid.doors[did];
    return;
  }
  const d = c.lastDoor;
  if (!d) return;
  if (d.f !== c.f || Math.hypot(d.x + 0.5 - c.x, d.y + 0.5 - c.y) >= DOOR_CLOSE_DIST) {
    const someoneElse = world.crew.some((o) => o !== c && o.active && o.followTarget === c.id);
    if (
      d.open &&
      d.normallyClosed &&
      !d.destroyed &&
      d.openedBy === 'crew' &&
      !world.someoneInDoorway(d) &&
      !someoneElse &&
      c.posture !== 'run'
    ) {
      setDoorOpen(grid, d, false);
      world.emitNoise(d.f, d.x, d.y, world.tun.noiseDoor * 0.3, 'door', c.id, 0.5);
    }
    c.lastDoor = null;
  }
}

const doorIsOpenable = (d) => d.destroyed || !isLocked(d);

// Advance along the current path, stopping at any door that still needs opening.
function walk(world, c, dt, step) {
  const res = followPath(world, c, speedFor(world, c), dt, doorIsOpenable, () => footstep(world, c));
  if (res === 'blocked') {
    const d = doorAhead(world, c);
    if (d && step.autoOpen !== false) {
      c.blockedDoor = d;
      return 'door';
    }
    return 'blocked';
  }
  c.moving = res === 'moving';
  if (c.moving && c.heading !== undefined) turnToward(c, c.heading, 8, dt);
  return res;
}

function doorAhead(world, c) {
  if (!hasPath(c)) return null;
  const n = decodeNode(world.grid, c.path[c.pathIdx], scratch);
  const fl = world.grid.floors[n.f];
  const did = fl.doorAt[n.y * world.grid.W + n.x];
  return did >= 0 ? world.doors[did] : null;
}

function beginWork(world, c, desc, label) {
  const saved = c.lane?.progress?.[label];
  const left = saved !== undefined ? Math.min(saved, desc.time) : desc.time;
  c.work = {
    ...desc,
    left,
    total: desc.time,
    label,
    pulse: 0,
    cautious: c.lane?.steps[c.lane.idx]?.cautious !== false,
  };
  c.moving = false;
  world.log('workStart', { actor: c.id, label, kind: desc.kind, time: desc.time, f: c.f, x: c.x, y: c.y });
  if (desc.time <= 0) finishWork(world, c);
}

function finishWork(world, c) {
  const w = c.work;
  c.work = null;
  c.busySuspicious = false;
  if (w.finish) w.finish(world, c);
  world.log('workDone', { actor: c.id, label: w.label, kind: w.kind });
}

function doWork(world, c, dt) {
  const w = c.work;
  c.moving = false;
  // Someone is coming: put the tools down and get out of sight. Progress is kept.
  if (w.cautious && w.suspicious && w.left > 1 && world.tick % CAUTION_TICKS === 0 && c.lane) {
    if (tileExposed(world, c, c.f, Math.floor(c.x), Math.floor(c.y))) {
      (c.lane.progress ??= {})[w.label] = w.left;
      c.work = null;
      c.busySuspicious = false;
      if (c.lane.phase === 'finishing') c.lane.phase = 'run';
      world.log('workPaused', { actor: c.id, label: w.label, left: w.left });
      return;
    }
  }
  c.busySuspicious = !!w.suspicious;
  w.left -= dt;
  w.pulse -= dt;
  if (w.noise > 0 && w.pulse <= 0) {
    w.pulse = NOISE_PULSE;
    world.emitNoise(
      c.f,
      Math.floor(c.x),
      Math.floor(c.y),
      w.noise * memberScale(c.member, 'noiseScale'),
      w.kind,
      c.id,
    );
  }
  if (w.left <= 0) finishWork(world, c);
}

// Open the door in the way, or ask a following teammate to, and wait for it.
function handleBlockedDoor(world, c) {
  const d = c.blockedDoor;
  if (!d || !isLocked(d) || d.open) {
    c.blockedDoor = null;
    return true;
  }
  const method = chooseOpenMethod(world, c, d.lock, 'auto');
  // On a quiet job, wait for a follower who can do it silently rather than burning the door.
  const loud = method === 'thermite' || method === 'drill';
  const quieter = world.crew.some((o) => {
    if (o === c || !o.active || o.followTarget !== c.id) return false;
    const m = chooseOpenMethod(world, o, d.lock, 'auto');
    return m && m !== 'thermite' && m !== 'drill';
  });
  if (loud && quieter && c.posture !== 'run') {
    c.moving = false;
    return true;
  }
  if (method) {
    c.blockedDoor = null;
    const desc = describeAction(world, c, { action: 'open', target: { ref: `door:${d.id}` } });
    if (!desc.ok) return false;
    beginWork(world, c, desc, `open door ${d.id}`);
    return true;
  }
  c.moving = false;
  return world.crew.some(
    (o) => o !== c && o.active && o.followTarget === c.id && chooseOpenMethod(world, o, d.lock, 'auto'),
  );
}

function failStep(world, c, step, reason) {
  world.stats.stepFailures = (world.stats.stepFailures ?? 0) + 1;
  world.log('stepFailed', {
    actor: c.id,
    step: step.id,
    kind: step.kind,
    action: step.action,
    reason,
    f: c.f,
    x: c.x,
    y: c.y,
  });
  const lane = c.lane;
  if (step.onFail === 'abort') return abortToExit(world, c, reason);
  if (step.onFail && lane.branches[step.onFail]) return void startBranch(world, c, step.onFail, 'stepFailed');
  if (lane.contingencies.some((k) => k.on === 'stepFailed') && !lane.fired.has('stepFailed'))
    return fireContingency(world, c, 'stepFailed');
  nextStep(c);
}

function nextStep(c) {
  const lane = c.lane;
  lane.idx++;
  lane.phase = 'trigger';
  lane.t = 0;
  lane.waited = 0;
  c.stepLabel = null;
  c.evading = false;
  clearPath(c);
}

// Keep out of sight on the way: wait if the next tile is watched, back off if this one is.
// Returns true if the crew member should not walk this tick.
function cautionHold(world, c, step, dt) {
  const lane = c.lane;
  if (world.tick % CAUTION_TICKS === 0 || lane.cautionHere === undefined) {
    const here = tileExposed(world, c, c.f, Math.floor(c.x), Math.floor(c.y));
    let ahead = false;
    let laser = false;
    if (hasPath(c)) {
      const n = decodeNode(world.grid, c.path[c.pathIdx], scratch);
      if (n.f === c.f) {
        ahead = tileExposed(world, c, n.f, n.x, n.y);
        laser = laserBlocks(world, n.f, n.x, n.y);
      }
    }
    lane.cautionHere = here;
    lane.cautionAhead = ahead;
    lane.laserAhead = laser;
  }
  if (lane.laserAhead) {
    c.moving = false;
    return true;
  }
  // Waited long enough: commit, and make a break for it for a few seconds.
  if (world.t < (lane.commitUntil ?? 0)) return false;
  // Never stop on a laser cell: step off it to somewhere safe straight away.
  if (
    !c.evading &&
    !hasPath(c) &&
    onLaserCell(world, c.f, Math.floor(c.y) * world.grid.W + Math.floor(c.x))
  ) {
    const node = nearestHiddenTile(world, c);
    const path =
      node >= 0 ? findPath(world.pf, world.grid, agentNode(world, c), node, rulesFor(world, c, false)) : null;
    if (path) {
      setPath(world, c, path);
      c.evading = true;
      return false;
    }
  }
  const limit = step.timeout ?? DEFAULT_WAIT_LIMIT;
  if ((lane.waited ?? 0) > limit) {
    lane.waited = 0;
    lane.commitUntil = world.t + COMMIT_TIME;
    world.log('commit', { actor: c.id, f: c.f, x: c.x, y: c.y });
    return false;
  }
  if (lane.cautionHere && !c.evading) {
    const node = nearestHiddenTile(world, c);
    if (node >= 0) {
      const path = findPath(world.pf, world.grid, agentNode(world, c), node, rulesFor(world, c, false));
      if (path) {
        setPath(world, c, path);
        c.evading = true;
        lane.waited = (lane.waited ?? 0) + EVADE_WAIT_COST;
        world.log('evade', { actor: c.id, f: c.f, x: c.x, y: c.y });
        return false;
      }
    }
    lane.waited = (lane.waited ?? 0) + dt;
    c.moving = false;
    return true;
  }
  if (lane.cautionAhead && !c.evading) {
    lane.waited = (lane.waited ?? 0) + dt;
    c.moving = false;
    return true;
  }
  return false;
}

function runMove(world, c, dt, step, goal, arrivedFn) {
  c.posture = step.mode ?? c.posture;
  updateVisibility(world, c);
  if (c.blockedDoor) {
    if (!handleBlockedDoor(world, c)) {
      c.blockedDoor = null;
      failStep(world, c, step, 'door in the way cannot be opened');
    }
    return;
  }
  if (!hasPath(c) && !c.transit) {
    if (c.evading) {
      c.evading = false;
      return;
    }
    if (goal === agentNode(world, c)) {
      arrivedFn();
      return;
    }
    const path = findPath(
      world.pf,
      world.grid,
      agentNode(world, c),
      goal,
      rulesFor(world, c, step.autoOpen !== false),
    );
    if (!path) {
      // Give a teammate a moment to catch up and open the way before calling it failed.
      c.lane.noRoute = (c.lane.noRoute ?? 0) + dt;
      if (c.lane.noRoute >= NO_ROUTE_RETRY) failStep(world, c, step, 'no route');
      return;
    }
    c.lane.noRoute = 0;
    setPath(world, c, path);
    if (!path.length) {
      arrivedFn();
      return;
    }
  }
  if (!c.transit && step.cautious && cautionHold(world, c, step, dt)) return;
  const r = walk(world, c, dt, step);
  if (r === 'blocked') {
    clearPath(c);
    c.lane.blocks = (c.lane.blocks ?? 0) + 1;
    if (c.lane.blocks > 3) failStep(world, c, step, 'blocked');
  } else if (r === 'arrived' && !c.evading && goal === agentNode(world, c)) {
    arrivedFn();
  } else if (r === 'arrived' && c.evading) {
    c.evading = false;
  }
}

// Step to a tile within reach of a target, for doing something to it.
function approachNode(world, c, tx, ty, f, autoOpen) {
  const rules = rulesFor(world, c, autoOpen);
  const here = agentNode(world, c);
  const opts = [];
  for (const [dx, dy] of DIRS8) {
    const nx = tx + dx;
    const ny = ty + dy;
    if (nx < 0 || ny < 0 || nx >= world.grid.W || ny >= world.grid.H) continue;
    const t = world.grid.floors[f].tiles[ny * world.grid.W + nx];
    if (t === TILE.WALL || t === TILE.FURNITURE || t === TILE.COVER || t === TILE.VOID) continue;
    if (onLaserCell(world, f, ny * world.grid.W + nx)) continue;
    const candidate = nodeOf(world.grid, f, nx, ny);
    if (world.avoidCost && world.avoidCost(candidate) > 0) continue;
    opts.push(candidate);
  }
  let best = -1;
  let bestLen = Infinity;
  for (const n of opts) {
    if (n === here) return { node: n, path: [] };
    const path = findPath(world.pf, world.grid, here, n, rules);
    if (path && path.length < bestLen) {
      best = n;
      bestLen = path.length;
    }
  }
  if (best < 0) return null;
  return { node: best, path: findPath(world.pf, world.grid, here, best, rules) };
}

function targetPos(world, step) {
  const t = step.target;
  if (!t) return null;
  if (t.ref) {
    const o = resolveRef(world, t.ref);
    return o ? { f: o.f, x: o.x, y: o.y, obj: o } : null;
  }
  return { f: t.f, x: t.x + 0.5, y: t.y + 0.5, obj: null };
}

function runAction(world, c, dt, step) {
  c.posture = step.mode ?? 'sneak';
  updateVisibility(world, c);
  if (c.blockedDoor) {
    if (!handleBlockedDoor(world, c)) {
      c.blockedDoor = null;
      failStep(world, c, step, 'door in the way cannot be opened');
    }
    return;
  }
  const lane = c.lane;
  const pos = targetPos(world, step);
  const inPlace = step.action === 'disguise' || step.action === 'drop';
  if (!pos && !inPlace) return failStep(world, c, step, 'no target');
  if (pos && !inPlace) {
    const dist = pos.f === c.f ? Math.hypot(pos.x - c.x, pos.y - c.y) : Infinity;
    if (dist > (RANGED[step.action] ?? REACH)) {
      lane.repath = (lane.repath ?? 0) - dt;
      if ((!hasPath(c) && !c.transit) || lane.repath <= 0) {
        lane.repath = pos.obj?.kind === 'guard' ? REPATH_FOLLOW : Infinity;
        const a = approachNode(
          world,
          c,
          Math.floor(pos.x),
          Math.floor(pos.y),
          pos.f,
          step.autoOpen !== false,
        );
        if (!a) {
          // A teammate may still be opening the way there.
          lane.noRoute = (lane.noRoute ?? 0) + dt;
          lane.repath = 0;
          if (lane.noRoute >= NO_ROUTE_RETRY) failStep(world, c, step, 'cannot reach target');
          return;
        }
        lane.noRoute = 0;
        setPath(world, c, a.path);
      }
      if (
        !c.transit &&
        step.cautious !== false &&
        pos.obj?.kind !== 'guard' &&
        cautionHold(world, c, step, dt)
      )
        return;
      const r = walk(world, c, dt, step);
      if (r === 'blocked') {
        clearPath(c);
        lane.blocks = (lane.blocks ?? 0) + 1;
        if (lane.blocks > 3) failStep(world, c, step, 'blocked');
      }
      if ((step.timeout ?? REACH_TIMEOUT) < lane.t) failStep(world, c, step, 'timed out reaching target');
      return;
    }
  }
  // Wait for a quiet moment before starting anything that gives the game away.
  if (step.cautious !== false && pos?.obj?.kind !== 'guard') {
    if (hasPath(c) || c.evading) {
      const r = walk(world, c, dt, step);
      if (r !== 'moving') c.evading = false;
      return;
    }
    if (cautionHold(world, c, step, dt)) return;
    if (c.evading) return;
  }
  const desc = describeAction(world, c, step);
  if (!desc.ok) return failStep(world, c, step, desc.reason);
  clearPath(c);
  if (pos) c.dir = Math.atan2(pos.y - c.y, pos.x - c.x);
  beginWork(world, c, desc, step.label ?? step.action);
  lane.phase = 'finishing';
}

function runFollow(world, c, dt, step) {
  const leader = world.crew.find((o) => o.id === step.member);
  if (!leader || !leader.active || (step.until && world.signals.has(step.until))) {
    c.followTarget = null;
    return nextStep(c);
  }
  c.followTarget = leader.id;
  c.posture = leader.posture === 'run' ? 'run' : (step.mode ?? 'sneak');
  updateVisibility(world, c);
  // Help with a door the leader is stuck at.
  const d = leader.blockedDoor;
  const helperMethod = d && isLocked(d) ? chooseOpenMethod(world, c, d.lock, 'auto') : null;
  if (
    helperMethod &&
    (leader.posture === 'run' || (helperMethod !== 'thermite' && helperMethod !== 'drill'))
  ) {
    const dist = d.f === c.f ? Math.hypot(d.x + 0.5 - c.x, d.y + 0.5 - c.y) : Infinity;
    if (dist <= REACH) {
      clearPath(c);
      const desc = describeAction(world, c, { action: 'open', target: { ref: `door:${d.id}` } });
      if (desc.ok) beginWork(world, c, desc, `open door ${d.id} for ${leader.id}`);
      return;
    }
    if (!hasPath(c)) {
      const a = approachNode(world, c, d.x, d.y, d.f, false);
      if (a) setPath(world, c, a.path);
    }
    walk(world, c, dt, step);
    return;
  }
  const lane = c.lane;
  const cautious = step.cautious !== false && leader.posture !== 'run';
  // Mid-evasion, finish getting out of sight before catching up.
  if (c.evading) {
    if (walk(world, c, dt, step) !== 'moving') c.evading = false;
    return;
  }
  const same = leader.f === c.f;
  const gap = same ? Math.hypot(leader.x - c.x, leader.y - c.y) : Infinity;
  if (gap <= FOLLOW_GAP) {
    clearPath(c);
    c.moving = false;
    if (cautious) cautionHold(world, c, step, dt);
    return;
  }
  lane.repath = (lane.repath ?? 0) - dt;
  if ((!hasPath(c) || lane.repath <= 0) && !c.transit) {
    lane.repath = REPATH_FOLLOW;
    const n = nodeOf(world.grid, leader.f, leader.x, leader.y);
    const path = findPath(world.pf, world.grid, agentNode(world, c), n, rulesFor(world, c, false));
    if (path) setPath(world, c, path);
  }
  if (!c.transit && cautious && cautionHold(world, c, step, dt)) return;
  const r = walk(world, c, dt, step);
  if (r === 'blocked' || r === 'door') {
    c.blockedDoor = null;
    clearPath(c);
  }
}

function exitNode(world, c) {
  const z = world.B.exitZone;
  const i = c.index % z.w;
  const j = Math.floor(c.index / z.w) % z.h;
  return nodeOf(world.grid, z.f, z.x + i, z.y + j);
}

function inExitZone(world, c) {
  const z = world.B.exitZone;
  return c.f === z.f && c.x >= z.x && c.y >= z.y && c.x < z.x + z.w && c.y < z.y + z.h;
}

function escape(world, c) {
  c.active = false;
  c.status = 'escaped';
  c.escapedAt = world.t;
  c.moving = false;
  for (const id of c.carrying) world.secured.push(id);
  world.log('escaped', { actor: c.id, loot: c.carrying.length, f: c.f, x: c.x, y: c.y });
}

// Going in the way this entry demands: walk to the spot outside, do the work, and open the link.
function runEnter(world, c, dt, step) {
  const e = world.entries[step.entry];
  const lane = c.lane;
  c.posture = step.mode ?? 'sneak';
  updateVisibility(world, c);
  if (e.doorId !== undefined) {
    const inside = nodeOf(world.grid, e.f, e.x, e.y);
    runMove(world, c, dt, step, inside, () => nextStep(c));
    return;
  }
  const outNode = nodeOf(world.grid, world.B.ground, e.out.x, e.out.y);
  const insideNode = nodeOf(world.grid, e.f, e.x, e.y);
  if (lane.entered) {
    if (agentNode(world, c) === insideNode) return nextStep(c);
    c.linkTime = lane.linkTime;
    runMove(world, c, dt, { ...step, cautious: false }, insideNode, () => nextStep(c));
    return;
  }
  if (agentNode(world, c) !== outNode && !lane.atOut) {
    runMove(world, c, dt, step, outNode, () => (lane.atOut = true));
    return;
  }
  lane.atOut = true;
  if (e.opened) {
    lane.entered = true;
    lane.linkTime = 2;
    return;
  }
  const spec = entrySpec(world, c, e);
  if (!spec.ok) return failStep(world, c, step, spec.reason);
  beginWork(world, c, { ...spec, finish: () => openEntry(world, c, e, lane, spec) }, `enter ${e.kind}`);
}

function entrySpec(world, c, e) {
  const { tun } = world;
  const s = c.member.stats;
  const climb = () => tun.climbTime * Math.max(0.4, 1 - (s.climb - 3) * tun.skillTimeScale);
  if (e.kind === 'window') {
    const w = world.windows[e.windowId];
    if (w.barred) return { ok: false, reason: 'window is barred' };
    const upper = e.f > world.B.ground;
    if (upper && !(c.tools.rope > 0 || s.climb >= 4))
      return { ok: false, reason: 'needs a rope to reach it' };
    if (w.state === 'open' || w.state === 'cut')
      return { ok: true, time: upper ? climb() : 1, noise: 0, kind: 'climb', suspicious: true };
    const cut = c.tools.glasscutter > 0;
    return {
      ok: true,
      time: (upper ? climb() : 1) + (cut ? tun.cutTime : 0.6),
      noise: cut ? tun.noiseGlassCut : tun.noiseGlassBreak,
      kind: cut ? 'cut' : 'smash',
      suspicious: true,
    };
  }
  if (e.kind === 'roof') {
    if (!(c.tools.rope > 0 || s.climb >= 4)) return { ok: false, reason: 'needs a rope to reach the roof' };
    let time = climb();
    if (e.hatch && !e.hatch.opened && e.hatch.lock) {
      if (!(c.tools.lockpicks > 0 && s.lockpick >= e.hatch.lock.level))
        return { ok: false, reason: 'cannot open the hatch' };
      time += tun.pickTimePerLevel * e.hatch.lock.level;
    }
    return { ok: true, time, noise: tun.noiseLockpick * 0.5, kind: 'climb', suspicious: true };
  }
  return { ok: true, time: tun.ventGrateTime, noise: tun.noiseLockpick, kind: 'grate', suspicious: true };
}

function openEntry(world, c, e, lane, spec) {
  e.opened = true;
  lane.entered = true;
  const outNode = nodeOf(world.grid, world.B.ground, e.out.x, e.out.y);
  const insideNode = nodeOf(world.grid, e.f, e.x, e.y);
  if (e.kind === 'window') {
    const w = world.windows[e.windowId];
    if (w.state === 'closed') {
      w.state = spec.kind === 'smash' ? 'broken' : 'cut';
      world.addClue(
        spec.kind === 'smash' ? 'brokenGlass' : 'cutWindow',
        e.f,
        e.x,
        e.y,
        spec.kind === 'smash' ? 2 : CUT_NOTICE,
      );
    }
  }
  // Vents are walked through once the grate is off. Everything else needs a rope or a ladder.
  if (e.ventTile === undefined) world.addLink(outNode, insideNode, LINK_COST);
  c.linkTime = 3;
  lane.linkTime = 3;
  world.log('entryOpened', { actor: c.id, entry: e.id, kind: e.kind });
}

export function crewStep(world, c, dt) {
  updateStamina(c, world.tun, dt);
  updateStress(world, c, dt);
  updateVisibility(world, c);
  c.moving = false;
  if (c.panic?.kind === 'freeze') return;
  if (c.bolted && c.lane?.name !== 'abort') abortToExit(world, c, 'panicked');
  checkContingencies(world, c);
  closeDoorBehind(world, c);
  if (c.work) {
    doWork(world, c, dt);
    return;
  }
  c.busySuspicious = false;
  const lane = c.lane;
  if (!lane) return;
  lane.t += dt;
  const step = lane.steps[lane.idx];
  if (!step) {
    c.idle = true;
    return;
  }
  c.idle = false;
  c.stepLabel = step.label ?? `${step.kind}${step.action ? ` ${step.action}` : ''}`;
  if (lane.phase === 'finishing') {
    // The work for this action step has just ended.
    nextStep(c);
    return;
  }
  if (lane.phase === 'trigger') {
    if (!triggerMet(world, c, step, lane)) {
      // If the whole crew ends up waiting on signals nobody will send, the run must still end.
      c.idle = step.trigger.kind === 'signal';
      return;
    }
    lane.phase = 'run';
    lane.t = 0;
    lane.waited = 0;
    lane.blocks = 0;
    lane.entered = false;
    lane.atOut = false;
    c.stepId = step.id;
    world.log('step', { actor: c.id, step: step.id, kind: step.kind, label: c.stepLabel });
  }
  switch (step.kind) {
    case 'wait':
      if (lane.t >= (step.seconds ?? 0)) nextStep(c);
      break;
    case 'signal':
      world.signals.set(step.signal, world.t);
      world.log('signal', { actor: c.id, name: step.signal });
      nextStep(c);
      break;
    case 'move':
      runMove(world, c, dt, step, goalNodeFor(world, c, step), () => nextStep(c));
      break;
    case 'action':
      runAction(world, c, dt, step);
      break;
    case 'follow':
      runFollow(world, c, dt, step);
      break;
    case 'enter':
      runEnter(world, c, dt, step);
      break;
    case 'exit':
      if (inExitZone(world, c)) escape(world, c);
      else runMove(world, c, dt, step, exitNode(world, c), () => escape(world, c));
      break;
    default:
      nextStep(c);
  }
}
