// Scripted intruders for the guard harness. Each scenario drives a dummy crew member
// directly, and watchGuards checks the believability invariants on every tick.
import { generateBuilding } from '../../src/buildings/generator.js';
import { World } from '../../src/sim/world.js';
import { createCrewAgent } from '../../src/crew/agent.js';
import { updateStamina, runStaminaScale } from '../../src/crew/visibility.js';
import { followPath, hasPath, pathTo } from '../../src/sim/agent.js';
import { nearestPassable } from '../../src/sim/pathfind.js';
import { WALKABLE, TILE } from '../../src/buildings/tiles.js';
import { RANK, STATE } from '../../src/guards/guard.js';

const openEverything = { canDoor: () => true, vents: false };
const member = {
  id: 'x',
  name: 'Intruder',
  role: 'muscle',
  stats: { stealth: 3, speed: 3, nerve: 3, disguise: 1, strength: 3 },
};

// A permanent transit takes the intruder out of perception, so the scenario tests the guards'
// reaction to the event alone, without them catching the intruder first.
function unseen(c) {
  c.transit ??= { f: c.f, x: c.x, y: c.y, left: Infinity, total: Infinity };
}

function placeInside(world, c, room) {
  const r = world.B.rooms[room];
  const n = nearestPassable(world.grid, r.f, r.x + 1, r.y + 1, openEverything, 4);
  const layer = world.grid.W * world.grid.H;
  c.f = Math.floor(n / layer);
  const i = n - c.f * layer;
  c.x = (i % world.grid.W) + 0.5;
  c.y = Math.floor(i / world.grid.W) + 0.5;
}

function walkToRoom(world, c, room, dt, speed) {
  if (!hasPath(c)) {
    const r = world.B.rooms[room];
    const n = nearestPassable(
      world.grid,
      r.f,
      r.x + Math.floor(r.w / 2),
      r.y + Math.floor(r.h / 2),
      openEverything,
      5,
    );
    if (n >= 0) pathTo(world, c, n, openEverything);
  }
  const res = followPath(world, c, speed, dt, () => true);
  c.moving = res === 'moving';
  return res;
}

export const SCENARIOS = {
  // Nothing happens: guards should patrol calmly and keep moving.
  noIntruder: { place: false },
  // Standing in the corridor, in plain view.
  standStill(world, c) {
    c.moving = false;
  },
  // Hiding in a dark corner of the first back room.
  hideCorner(world, c) {
    c.posture = 'sneak';
    c.moving = false;
  },
  // Running round the corridor loop forever, making noise.
  runCircles(world, c, dt, rt) {
    c.posture = 'run';
    if (!hasPath(c)) {
      rt.leg = ((rt.leg ?? 0) + 1) % 2;
      const cor = world.B.rooms.find((r) => r.f === c.f && r.kind === 'corridor') ?? world.B.rooms[0];
      const x = rt.leg ? cor.x + cor.w - 2 : cor.x + 1;
      const n = nearestPassable(world.grid, c.f, x, cor.y, openEverything, 4);
      if (n >= 0) pathTo(world, c, n, openEverything);
    }
    updateStamina(c, world.tun, dt);
    const r = followPath(world, c, world.tun.runSpeed * runStaminaScale(c, world.tun), dt, () => true);
    c.moving = r === 'moving';
    world.emitNoise(c.f, c.x, c.y, world.tun.noiseRun * 0.2, 'footstep', c.id);
  },
  // Sneaks room to room, door by door.
  sneakAround(world, c, dt, rt) {
    c.posture = 'sneak';
    if (!hasPath(c)) rt.room = world.rng.int(0, world.B.rooms.length - 1);
    walkToRoom(world, c, rt.room ?? 0, dt, world.tun.sneakSpeed);
  },
  // A noise-maker every 20 seconds at the same spot: the bait trick.
  baitNoise(world, c, dt, rt) {
    c.moving = false;
    unseen(c);
    rt.t = (rt.t ?? 0) + dt;
    if (rt.t >= 20) {
      rt.t = 0;
      world.emitNoise(c.f, c.x, c.y, world.tun.noiseGlassBreak, 'distract', c.id, 2);
    }
  },
  // As koGuard, but the body is hidden at once, so only the missed radio call can give it away.
  koHidden(world, c, dt, rt) {
    c.moving = false;
    unseen(c);
    if (!rt.done && world.t >= 5) {
      rt.done = true;
      const g = world.guards.find((o) => !o.post && !o.def.cannotOpenDoors && !o.disabled) ?? world.guards[0];
      world.disableGuard(g, 'tied', null, c.id);
      world.removeClue(g.body);
      g.body = null;
    }
  },
  // Knocks out the first patrolling guard at 30 s, so everyone else has to deal with it.
  koGuard(world, c, dt, rt) {
    c.moving = false;
    unseen(c);
    if (!rt.done && world.t >= 30) {
      rt.done = true;
      const g = world.guards.find((o) => !o.post && !o.def.cannotOpenDoors && !o.disabled) ?? world.guards[0];
      world.disableGuard(g, 'ko', world.t + world.tun.koDuration, c.id);
    }
  },
};

const STILL_LIMIT = {
  patrol: 60,
  returning: 200,
  curious: 30,
  suspicious: 150,
  alert: 150,
  searching: 400,
  pursuing: 200,
};
const OVERLAP_LIMIT = 5;

export function watchGuards(world, problems) {
  const W = world.grid.W;
  const seen = new Map();
  return () => {
    const dt = world.dt;
    for (const g of world.guards) {
      if (![g.x, g.y, g.dir, g.suspicion].every(Number.isFinite)) problems.push(`guard ${g.id} non-finite`);
      if (g.suspicion < 0 || g.suspicion > 100) problems.push(`guard ${g.id} suspicion ${g.suspicion}`);
      for (const a of g.awareness) if (a < 0 || a > 1) problems.push(`guard ${g.id} awareness ${a}`);
      const t = world.grid.floors[g.f].tiles[Math.floor(g.y) * W + Math.floor(g.x)];
      if (!WALKABLE[t] && t !== TILE.DOOR) problems.push(`guard ${g.id} (${g.state}) inside tile type ${t}`);
      if (t === TILE.DOOR) {
        const d = world.grid.doors[world.grid.floors[g.f].doorAt[Math.floor(g.y) * W + Math.floor(g.x)]];
        if (d && !d.open) problems.push(`guard ${g.id} inside closed door ${d.id}`);
      }
      if (g.disabled) continue;
      let w = seen.get(g.id);
      if (!w) seen.set(g.id, (w = { state: g.state, t: 0, x: g.x, y: g.y, f: g.f, still: 0, overlap: 0 }));
      if (w.state === g.state) w.t += dt;
      else {
        w.state = g.state;
        w.t = 0;
      }
      const limit = STILL_LIMIT[g.state];
      if (
        limit &&
        w.t > limit + (g.state === 'searching' ? world.tun.searchTime : 0) &&
        g.state !== 'patrol'
      ) {
        problems.push(`guard ${g.id} in ${g.state} for ${Math.round(w.t)} s`);
      }
      if (Math.hypot(g.x - w.x, g.y - w.y) > 0.05 || g.f !== w.f || g.transit) {
        w.x = g.x;
        w.y = g.y;
        w.f = g.f;
        w.still = 0;
      } else w.still += dt;
      const canIdleForever =
        g.post || g.state === STATE.POST || g.state === STATE.BREAK || RANK[g.state] === 9;
      if (!canIdleForever && g.state === STATE.PATROL && w.still > 120) {
        problems.push(`guard ${g.id} frozen on patrol`);
        w.still = 0;
      }
      let overlapped = false;
      for (const o of world.guards) {
        if (o.id <= g.id || o.disabled || o.f !== g.f || o.transit || g.transit) continue;
        if (Math.hypot(o.x - g.x, o.y - g.y) < 0.2) overlapped = true;
      }
      w.overlap = overlapped && !hasPath(g) ? w.overlap + dt : 0;
      if (w.overlap > OVERLAP_LIMIT) {
        problems.push(`guard ${g.id} stacked on another guard`);
        w.overlap = 0;
      }
    }
  };
}

export function runGuardScenario({ seed, type, scenario, seconds = 300, difficulty = 1, variation = '0' }) {
  const B = generateBuilding({ seed, type, difficulty });
  const script = SCENARIOS[scenario];
  const placed = script.place !== false;
  const c = placed ? createCrewAgent(member, 0, B) : null;
  const rt = {};
  const problems = [];
  const world = new World(B, {
    variation,
    crew: c ? [c] : [],
    crewStep: placed
      ? (w, a, dt) => {
          script(w, a, dt, rt);
          a.low = a.posture === 'sneak';
          a.moveFactor =
            a.posture === 'sneak' ? w.tun.sneakVisibility : a.posture === 'run' ? w.tun.runVisibility : 1;
        }
      : null,
  });
  if (c) {
    const start = B.rooms.find((r) => r.kind === 'corridor' && r.f === B.ground) ?? B.rooms[0];
    placeInside(
      world,
      c,
      scenario === 'hideCorner'
        ? (B.rooms.find((r) => !r.front && r.f === B.ground)?.id ?? start.id)
        : start.id,
    );
    c.posture = 'walk';
  }
  const watch = watchGuards(world, problems);
  for (let i = 0; i < seconds / world.dt; i++) {
    world.step();
    watch();
  }
  const events = world.events;
  return {
    problems: [...new Set(problems)],
    world,
    detected: events.some((e) => e.type === 'spotted'),
    caught: events.some((e) => e.type === 'captured'),
  };
}
