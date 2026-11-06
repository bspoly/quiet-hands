// Civilians notice, panic and call the police. They do not fight, and a crowd gives cover.
import { CIVILIAN_TYPES } from '../data/guardTypes.js';
import { createRng } from '../sim/rng.js';
import { sightStrength } from '../perception/vision.js';
import { hasPath, followPath, turnToward, pathTo } from '../sim/agent.js';
import { nodeOf, nearestPassable } from '../sim/pathfind.js';
import { freeTileIn } from '../buildings/layout.js';
import { crewLegitimate } from '../crew/visibility.js';

const CIV_SPEED = 1.1;
const PANIC_SPEED = 2.6;
const NOTICE_TIME = 2.4;
const CALL_DELAY = 10;
const WANDER_PAUSE = [6, 18];
const SIGHT_RANGE = 6.5;
const SCREAM_RADIUS = 9;
const PANIC_FLEE = 14;

export function createCivilian(spec, world) {
  const def = CIVILIAN_TYPES[spec.type];
  const rng = createRng(`${world.variation}/civ/${spec.id}`);
  return {
    kind: 'civ',
    id: spec.id,
    type: spec.type,
    def,
    f: spec.f,
    x: spec.x + 0.5,
    y: spec.y + 0.5,
    dir: rng.range(-Math.PI, Math.PI),
    heading: 0,
    path: null,
    pathIdx: 0,
    doorWait: 0,
    transit: null,
    state: 'idle',
    wander: spec.wander,
    wanderIdx: 0,
    pauseLeft: rng.range(...WANDER_PAUSE),
    aware: 0,
    callAt: null,
    disabled: null,
    rng,
    view: {
      x: 0,
      y: 0,
      dir: 0,
      range: SIGHT_RANGE * def.vision,
      focusFov: 1.4,
      peripheralFov: 2.4,
      torch: false,
    },
  };
}

const civRules = { canDoor: (d) => d.open || d.lock.type === 'none' || d.lock.type === 'pin' };

function panic(world, civ, c) {
  civ.state = 'panic';
  civ.callAt = world.t + CALL_DELAY;
  world.stats.civiliansPanicked++;
  world.log('civilianPanic', { actor: civ.id, target: c?.id, f: civ.f, x: civ.x, y: civ.y });
  world.emitNoise(civ.f, civ.x, civ.y, SCREAM_RADIUS, 'scream', civ.id);
  fleeFrom(world, civ, c ?? civ);
}

function fleeFrom(world, civ, from) {
  const a = Math.atan2(civ.y - from.y, civ.x - from.x) + civ.rng.range(-0.8, 0.8);
  const x = Math.floor(civ.x + Math.cos(a) * PANIC_FLEE);
  const y = Math.floor(civ.y + Math.sin(a) * PANIC_FLEE);
  const cx = Math.max(0, Math.min(world.grid.W - 1, x));
  const cy = Math.max(0, Math.min(world.grid.H - 1, y));
  const node = nearestPassable(world.grid, civ.f, cx, cy, civRules, 10);
  if (node >= 0) pathTo(world, civ, node, civRules);
}

export function updateCivilian(world, civ, dt) {
  if (civ.disabled) {
    if (civ.disabled.until !== null && world.t >= civ.disabled.until) {
      civ.disabled = null;
      panic(world, civ, null);
    }
    return;
  }
  if (civ.state === 'panic') {
    if (civ.callAt !== null && world.t >= civ.callAt) {
      civ.callAt = null;
      world.stats.civilianCalls++;
      world.callPolice('civilian', civ.id, true);
    }
    if (hasPath(civ)) {
      turnToward(civ, civ.heading, 6, dt);
      followPath(world, civ, PANIC_SPEED, dt, civRules.canDoor);
    }
    return;
  }
  const v = civ.view;
  v.x = civ.x;
  v.y = civ.y;
  v.dir = civ.dir;
  const fl = world.grid.floors[civ.f];
  let spotted = null;
  for (const c of world.crew) {
    if (!c.active || c.transit || c.f !== civ.f) continue;
    const s = sightStrength(fl, world.grid.W, v, c, world.tun);
    if (!s.seen || crewLegitimate(world, c, DEFAULT_OBSERVER)) continue;
    civ.aware += (s.strength / NOTICE_TIME) * dt;
    if (civ.aware >= 1) spotted = c;
  }
  civ.aware = Math.max(0, civ.aware - 0.05 * dt);
  if (spotted) {
    panic(world, civ, spotted);
    return;
  }
  if (hasPath(civ)) {
    turnToward(civ, civ.heading, 4, dt);
    followPath(world, civ, CIV_SPEED, dt, civRules.canDoor);
    return;
  }
  civ.pauseLeft -= dt;
  if (civ.pauseLeft > 0 || !civ.wander.length) return;
  civ.pauseLeft = civ.rng.range(...WANDER_PAUSE);
  civ.wanderIdx = (civ.wanderIdx + 1) % civ.wander.length;
  const room = world.B.rooms[civ.wander[civ.wanderIdx]];
  const t = freeTileIn(world.B, room);
  if (t) pathTo(world, civ, nodeOf(world.grid, room.f, t.x, t.y), civRules);
}

// Civilians are fooled by any disguise; they do not know the staff list.
const DEFAULT_OBSERVER = { def: { seesThroughDisguise: false } };
