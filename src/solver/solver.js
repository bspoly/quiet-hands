// The solver. For each way in, it works out which crew the route needs, writes a real plan in
// the same format a player would, and runs it through the full sim. Only what actually works
// in the sim counts as a solution, so it can never disagree with the game.
import { createRun, runToEnd } from '../sim/engine.js';
import { createPlan, S } from '../planning/plan.js';
import { standardMember, makeLoadout } from '../crew/members.js';
import { createPathfinder, findPath, nodeOf } from '../sim/pathfind.js';
import { createGrid } from '../sim/grid.js';
import { buildThreatMap } from './threat.js';
import { DIRS8, TILE } from '../buildings/tiles.js';
import { T } from '../data/tunables.js';
import { angleDiff } from '../perception/vision.js';
import { lineOfSight } from '../perception/los.js';

const THREAT_WEIGHT = 2.5;
const LOCK_COST = 10;
const MAX_WINDOW_ENTRIES = 2;
const WAYPOINT_SPACING = 10;
const MAX_LOOPS = 3;
const LOOP_LEAD = 4;
export const STYLES = ['quiet', 'ghost', 'fast', 'loud'];

// Every door counts as passable for route planning, with a cost for locks.
function routeRules(threat) {
  return {
    canDoor: () => true,
    vents: true,
    avoid: (node) => threat[node] * THREAT_WEIGHT,
  };
}

function targetLoot(B) {
  return B.loot.filter((l) => l.target);
}

// Tile next to the container, for measuring a route.
function standNode(grid, l) {
  for (const [dx, dy] of DIRS8) {
    const x = l.x + dx;
    const y = l.y + dy;
    const t = grid.floors[l.f].tiles[y * grid.W + x];
    if (t === TILE.FLOOR || t === TILE.STAIRS || t === TILE.OUTSIDE) return nodeOf(grid, l.f, x, y);
  }
  return nodeOf(grid, l.f, l.x, l.y);
}

// Doors the route crosses, in order.
function doorsOnRoute(B, grid, path) {
  const layer = grid.W * grid.H;
  const out = [];
  for (const n of path) {
    const f = Math.floor(n / layer);
    const i = n - f * layer;
    const did = grid.floors[f].doorAt[i];
    if (did >= 0) out.push(B.doors[did]);
  }
  return out;
}

// Which roles this route and container need, given how each lock can be opened.
function crewFor(entry, doors, containers, style) {
  const need = new Set();
  const climbs = entry.kind === 'roof' || (entry.kind === 'window' && entry.requires.includes('climb'));
  if (climbs || entry.kind === 'window') need.add('climber');
  if (entry.kind === 'vent' || entry.kind === 'sewer') need.add('climber');
  for (const d of doors) {
    const l = d.lock;
    if (l.type === 'keycard' || l.type === 'biometric') need.add('hacker');
    if (l.type === 'pin' && l.level > 2) need.add('safecracker');
  }
  for (const c of containers) {
    if (c.lock.type === 'hack') need.add('hacker');
    else if (c.lock.type === 'safe' || c.lock.type === 'pin') need.add('safecracker');
    else if (c.lock.type === 'case') need.add('climber');
  }
  if (style === 'loud') need.add('muscle');
  if (style === 'ghost') need.add('hacker');
  if (!need.size) need.add('safecracker');
  // The leader goes first and has to be able to use the entry.
  const order = ['climber', 'safecracker', 'hacker', 'muscle'];
  return order.filter((r) => need.has(r));
}

// A member able to deal with this lock, preferring the leader so nobody has to walk over.
function whoOpens(members, lock) {
  const canOpen = (m) => {
    const s = m.stats;
    const t = m.loadout;
    switch (lock.type) {
      case 'none':
        return true;
      case 'pin':
        return (t.lockpicks > 0 && s.lockpick >= lock.level) || t.drill > 0;
      case 'safe':
        return s.lockpick >= lock.level || t.drill > 0;
      case 'hack':
        return s.hack >= lock.level;
      case 'case':
        return t.glasscutter > 0;
      case 'keycard':
        return s.hack >= lock.level + 1 || t.badge > 0;
      case 'biometric':
        return s.hack >= 4 || t.thermite > 0;
      default:
        return false;
    }
  };
  return members.find(canOpen) ?? null;
}

// Thin a route into waypoints: just past each door, and at regular intervals, so the plan
// follows the low-threat route rather than the shortest one.
function routeWaypoints(B, path) {
  const layer = B.W * B.H;
  const out = [];
  let since = 0;
  let afterDoor = false;
  for (const n of path) {
    const f = Math.floor(n / layer);
    const i = n - f * layer;
    const t = B.floors[f].tiles[i];
    since++;
    if (t === TILE.DOOR) {
      afterDoor = true;
      continue;
    }
    if (t === TILE.VENT || t === TILE.STAIRS || t === TILE.LIFT) continue;
    if (afterDoor || since >= WAYPOINT_SPACING) {
      out.push({ f, x: i % B.W, y: Math.floor(i / B.W), node: n });
      afterDoor = false;
      since = 0;
    }
  }
  return out;
}

// Static or slow cameras that watch the route, each with the path index where they begin to.
function camerasOnRoute(B, grid, path) {
  const layer = B.W * B.H;
  const fov = T.cameraFov;
  const out = [];
  for (const cam of B.cameras) {
    const cx = cam.x + 0.5;
    const cy = cam.y + 0.5;
    for (let k = 0; k < path.length; k++) {
      const f = Math.floor(path[k] / layer);
      if (f !== cam.f) continue;
      const i = path[k] - f * layer;
      const x = (i % B.W) + 0.5;
      const y = Math.floor(i / B.W) + 0.5;
      if (Math.hypot(x - cx, y - cy) > T.cameraRange) continue;
      if (angleDiff(Math.atan2(y - cy, x - cx), cam.dir) > fov / 2 + cam.sweep / 2) continue;
      if (!lineOfSight(grid.floors[f], B.W, cx, cy, x, y)) continue;
      out.push({ cam, at: k });
      break;
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_LOOPS);
}

// Writes the plan: the leader enters and walks; the rest follow, stepping out to open whatever
// the leader cannot, on a signal, and everyone leaves together. The ghost style also has the
// hacker loop every camera that watches the route before the crew walks into its view.
function synthesizePlan(B, entry, roles, loots, style, route = null, grid = null) {
  const members = roles.map((r) => standardMember(r));
  if (style === 'loud')
    for (const m of members) m.loadout = { ...m.loadout, ...makeLoadout(['thermite', 'drill']) };
  const leader = members[0];
  const plan = createPlan(
    B.seed,
    members.map((m) => m.id),
  );
  const mode = style === 'fast' ? 'walk' : style === 'loud' ? 'run' : 'sneak';
  const cautious = style !== 'loud';
  const lead = plan.lanes[leader.id];
  const others = members.slice(1);
  const follow = (m, until) => plan.lanes[m.id].steps.push(S.follow(leader.id, until, { mode }));

  lead.steps.push(S.enter(entry.id, { mode, cautious }));
  let seq = 0;
  for (const m of others) follow(m, `go${seq}`);

  const hacker = members.find((m) => m.role === 'hacker');
  const loops = style === 'ghost' && hacker && route && grid ? camerasOnRoute(B, grid, route) : [];
  let nextLoop = 0;
  const runLoop = (cam) => {
    const label = `loop camera ${cam.id}`;
    if (hacker === leader) {
      lead.steps.push(S.action('loop', `camera:${cam.id}`, { mode, cautious, label }));
      return;
    }
    lead.steps.push(S.signal(`go${seq}`));
    for (const m of others) {
      plan.lanes[m.id].steps.push(
        m === hacker
          ? S.action('loop', `camera:${cam.id}`, { mode, cautious: false, label })
          : S.wait({ kind: 'signal', value: `back${seq}` }),
      );
      if (m === hacker) plan.lanes[m.id].steps.push(S.signal(`back${seq}`));
    }
    lead.steps.push(S.wait({ kind: 'signal', value: `back${seq}` }));
    seq++;
    for (const m of others) follow(m, `go${seq}`);
  };
  if (route) {
    route.forEach((node, k) => {
      while (nextLoop < loops.length && loops[nextLoop].at <= k + LOOP_LEAD) runLoop(loops[nextLoop++].cam);
      const w = waypointAt(B, route, k);
      if (w) lead.steps.push(S.move(w.f, w.x, w.y, mode, { cautious }));
    });
  }
  while (nextLoop < loops.length) runLoop(loops[nextLoop++].cam);

  for (const l of loots) {
    const c = B.containers[l.containerId];
    const opener = whoOpens(members, c.lock);
    if (!opener) return null;
    const label = `loot ${l.id}`;
    if (c.lock.type !== 'none') {
      if (opener === leader) {
        lead.steps.push(S.action('open', `container:${c.id}`, { mode, cautious, label: `open ${c.kind}` }));
      } else {
        // Leader goes there, then signals the specialist, who does the job and signals back.
        lead.steps.push(S.move(c.f, ...nearTile(B, c), mode, { cautious }));
        lead.steps.push(S.signal(`go${seq}`));
        for (const m of others) {
          plan.lanes[m.id].steps.push(
            m === opener
              ? S.action('open', `container:${c.id}`, { mode, cautious, label: `open ${c.kind}` })
              : S.wait({ kind: 'signal', value: `back${seq}` }),
          );
          if (m === opener) plan.lanes[m.id].steps.push(S.signal(`back${seq}`));
        }
        lead.steps.push(S.wait({ kind: 'signal', value: `back${seq}` }));
        seq++;
        for (const m of others) follow(m, `go${seq}`);
      }
    }
    lead.steps.push(S.action('grab', `loot:${l.id}`, { mode, cautious, label }));
  }
  lead.steps.push(S.signal(`go${seq}`));
  lead.steps.push(S.exit(mode, { cautious }));
  for (const m of others) plan.lanes[m.id].steps.push(S.exit(mode, { cautious }));

  // If things go loud, everybody runs. A loud plan already is loud, and carries on regardless.
  for (const id of style === 'loud' ? [] : plan.crew) {
    const lane = plan.lanes[id];
    lane.branches.flee = [S.exit('run', { cautious: false })];
    lane.contingencies.push({ on: 'alarm', branch: 'flee' });
  }
  return { plan, members };
}

function waypointAt(B, route, k) {
  const marks =
    route.waypoints ?? (route.waypoints = new Map(routeWaypoints(B, route).map((w) => [w.node, w])));
  return marks.get(route[k]) ?? null;
}

function nearTile(B, c) {
  for (const [dx, dy] of DIRS8) {
    const x = c.x + dx;
    const y = c.y + dy;
    if (B.floors[c.f].tiles[y * B.W + x] === TILE.FLOOR) return [x, y];
  }
  return [c.x, c.y];
}

function pickEntries(B, grid, pf, threat, goal) {
  const rules = routeRules(threat);
  const scored = [];
  for (const e of B.entries) {
    const path = findPath(pf, grid, nodeOf(grid, e.f, e.x, e.y), goal, rules);
    if (!path) continue;
    const cost = path.reduce((sum, n) => sum + 1 + threat[n] * THREAT_WEIGHT, 0);
    const locks = doorsOnRoute(B, grid, path).filter((d) => d.lock.type !== 'none').length;
    scored.push({ entry: e, path, score: cost + locks * LOCK_COST });
  }
  scored.sort((a, b) => a.score - b.score);
  // Windows are numerous and alike: keep the best few so other routes get a look in.
  const out = [];
  let windows = 0;
  for (const s of scored) {
    if (s.entry.kind === 'window' && ++windows > MAX_WINDOW_ENTRIES) continue;
    out.push(s);
  }
  return out;
}

// How much loot to go for: one piece, then as many as one crew can carry.
function lootSets(B, style) {
  const all = targetLoot(B).filter((l) => l.size <= 4);
  if (!all.length) return [targetLoot(B)];
  const first = [all[0]];
  return style === 'loud' ? [all.slice(0, 3), first] : [first];
}

export function attempt(B, entry, path, grid, style, loots) {
  const containers = loots.map((l) => B.containers[l.containerId]).filter(Boolean);
  const roles = crewFor(entry, doorsOnRoute(B, grid, path), containers, style);
  const synth = synthesizePlan(B, entry, roles, loots, style, path, grid);
  if (!synth) return null;
  const world = createRun(B, synth.members, synth.plan, { variation: 'solver' });
  const outcome = runToEnd(world);
  return {
    entry: entry.id,
    entryKind: entry.kind,
    style,
    roles,
    plan: synth.plan,
    members: synth.members,
    outcome,
    failures: world.events.filter((e) => e.type === 'stepFailed' || e.type === 'spotted').slice(0, 4),
  };
}

// Solve a level: try each entry with the quiet style first, then the others.
export function solveLevel(B, { maxEntries = 6, stopWhenSolved = false } = {}) {
  const t0 = Date.now();
  const grid = createGrid(B);
  const pf = createPathfinder(grid);
  const threat = buildThreatMap(B);
  const loot = targetLoot(B);
  const stats = { runs: 0, ms: 0 };
  if (!loot.length) return { solutions: [], clean: [], approaches: 0, par: null, stats };
  const goal = standNode(grid, loot[0]);
  const entries = pickEntries(B, grid, pf, threat, goal).slice(0, maxEntries);
  const solutions = [];
  for (const { entry, path } of entries) {
    for (const style of ['quiet', 'ghost', 'fast']) {
      for (const loots of lootSets(B, style)) {
        const r = attempt(B, entry, path, grid, style, loots);
        stats.runs++;
        if (r && r.outcome.result === 'success') solutions.push(r);
      }
    }
    if (stopWhenSolved && approachCount(solutions) >= 2 && solutions.some((s) => s.outcome.clean)) break;
  }
  const clean = solutions.filter((s) => s.outcome.clean);
  stats.ms = Date.now() - t0;
  return { solutions, clean, approaches: approachCount(solutions), par: computePar(clean), stats };
}

// One plan per style through the best entries, for balance testing. Returns { style: [plans] }.
export function plansByStyle(B, styles = STYLES, maxEntries = 3) {
  const grid = createGrid(B);
  const pf = createPathfinder(grid);
  const threat = buildThreatMap(B);
  const loot = targetLoot(B);
  const goal = standNode(grid, loot[0]);
  const out = {};
  for (const style of styles) {
    out[style] = [];
    for (const { entry, path } of pickEntries(B, grid, pf, threat, goal).slice(0, maxEntries)) {
      const containers = [B.containers[loot[0].containerId]].filter(Boolean);
      const roles = crewFor(entry, doorsOnRoute(B, grid, path), containers, style);
      const synth = synthesizePlan(B, entry, roles, loot.slice(0, 1), style, path, grid);
      if (synth) out[style].push({ entryKind: entry.kind, roles, ...synth });
    }
  }
  return out;
}

function approachCount(solutions) {
  return new Set(solutions.map((s) => s.entryKind)).size;
}

export function computePar(clean) {
  if (!clean.length) return null;
  const fastest = clean.reduce((a, b) => (b.outcome.time < a.outcome.time ? b : a));
  const quietest = clean.reduce((a, b) => (b.outcome.stats.noiseTotal < a.outcome.stats.noiseTotal ? b : a));
  return {
    fastest: {
      time: fastest.outcome.time,
      entryKind: fastest.entryKind,
      style: fastest.style,
      roles: fastest.roles,
    },
    quietest: {
      noise: quietest.outcome.stats.noiseTotal,
      time: quietest.outcome.time,
      entryKind: quietest.entryKind,
      style: quietest.style,
      roles: quietest.roles,
    },
  };
}
