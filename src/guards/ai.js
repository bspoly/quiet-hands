// Guard behaviour. Every state has a timer or reachable goal, and every movement goal has a
// repath and give-up fallback, so a guard can never freeze or loop forever.
import { STATE, RANK, guardRules, canGuardOpen } from './guard.js';
import { perceiveCrew, perceiveClues } from './perceive.js';
import { hasPath, clearPath, followPath, turnToward, pathTo, agentNode } from '../sim/agent.js';
import { nodeOf, nearestPassable, decodeNode } from '../sim/pathfind.js';
import { WALKABLE } from '../buildings/tiles.js';
import { setDoorOpen } from '../sim/grid.js';

const RUN_STATES = new Set([STATE.ALERT, STATE.PURSUING]);
const REPATH_PURSUIT = 0.5;
const LOOK_TIME = 2.2;
const DOOR_CLOSE_DIST = 1.4;
const HOTSPOT_DECAY = 0.5;
const CATCH_FADE = 0.1;
const scratch = {};

export function enter(world, g, state) {
  if (g.state === state) return;
  world.log('stateChange', { actor: g.id, from: g.state, to: state, f: g.f, x: g.x, y: g.y });
  g.state = state;
  g.stateT = 0;
  g.lookT = 0;
  g.repathT = 0;
  clearPath(g);
  g.goalNode = -1;
}

function canOpenFor(g) {
  return (g.canOpen ??= (door) => canGuardOpen(g, door));
}

function addHotspot(g, f, x, y, weight = 1) {
  for (const h of g.mem.hotspots) {
    if (h.f === f && Math.hypot(h.x - x, h.y - y) < 3) {
      h.weight += weight;
      return;
    }
  }
  g.mem.hotspots.push({ f, x: Math.floor(x), y: Math.floor(y), weight, visited: -Infinity });
}

function stimNode(world, g, stim) {
  const rules = guardRules(g);
  return nearestPassable(world.grid, stim.f, Math.floor(stim.x), Math.floor(stim.y), rules, 4);
}

// Set off towards a node, falling back to giving up the goal if it cannot be reached.
function goTo(world, g, node) {
  if (node < 0) return false;
  g.goalNode = node;
  return pathTo(world, g, node, guardRules(g));
}

function speedOf(world, g) {
  const base = RUN_STATES.has(g.state) ? world.tun.guardRunSpeed : world.tun.guardWalkSpeed;
  return base * g.def.speed;
}

function move(world, g, dt) {
  return followPath(world, g, speedOf(world, g), dt, canOpenFor(g), onTile);
}

function onTile(a) {
  a.stepped = true;
}

function closeDoorBehind(world, g) {
  const { grid } = world;
  const fl = grid.floors[g.f];
  const i = Math.floor(g.y) * grid.W + Math.floor(g.x);
  const did = fl.doorAt[i];
  if (did >= 0) {
    g.lastDoor = grid.doors[did];
    return;
  }
  const d = g.lastDoor;
  if (!d) return;
  if (d.f !== g.f || Math.hypot(d.x + 0.5 - g.x, d.y + 0.5 - g.y) >= DOOR_CLOSE_DIST) {
    if (d.open && d.normallyClosed && d.openedBy === 'guard' && !world.someoneInDoorway(d)) {
      setDoorOpen(grid, d, false);
    }
    g.lastDoor = null;
  }
}

function faceTowards(g, tx, ty, world, dt) {
  turnToward(g, Math.atan2(ty - g.y, tx - g.x), world.tun.turnRate, dt);
}

function scan(g, world, dt) {
  // Look around, not perfectly regular, so no two pauses sweep the same.
  g.scanPhase = (g.scanPhase ?? g.rng.range(0, 6)) + dt * 0.9;
  const center = g.lookCenter ?? g.dir;
  g.lookCenter = center;
  turnToward(g, center + Math.sin(g.scanPhase) * world.tun.scanArc, world.tun.turnRate * 0.5, dt);
}

function faceHeading(g, world, dt) {
  g.lookCenter = null;
  if (g.heading !== undefined) turnToward(g, g.heading, world.tun.turnRate, dt);
}

// Choose how a calm guard responds to what they have sensed. Only ever escalates.
function evaluate(world, g) {
  const { tun } = world;
  if (RANK[g.state] >= 5) return;
  let top = 0;
  let topIdx = -1;
  for (let i = 0; i < g.awareness.length; i++) {
    if (g.awareness[i] > top) {
      top = g.awareness[i];
      topIdx = i;
    }
  }
  if (top >= 1) {
    spot(world, g, topIdx);
    return;
  }
  if (topIdx >= 0) {
    const c = world.crew[topIdx];
    const seen = g.mem.sawTarget.get(c.id);
    if (top >= tun.suspiciousAt && RANK[g.state] < 2 && seen) {
      g.stim = { kind: 'sighting', f: seen.f, x: seen.x, y: seen.y, t: world.t, target: c.id };
      investigate(world, g);
      return;
    }
    if (top >= tun.curiousAt && RANK[g.state] < 1 && seen) {
      g.stim = { kind: 'sighting', f: seen.f, x: seen.x, y: seen.y, t: world.t, target: c.id };
      g.resume = g.state;
      enter(world, g, STATE.CURIOUS);
      return;
    }
  }
  if (g.stim && g.stim.kind === 'noise') {
    if (g.suspicion >= tun.hearSuspicious && RANK[g.state] < 2) {
      investigate(world, g);
    } else if (g.suspicion >= tun.hearCurious && RANK[g.state] < 1) {
      g.resume = g.state;
      enter(world, g, STATE.CURIOUS);
    }
  }
}

// Walk over and look. Repeatedly being drawn to one spot is what makes a guard stop trusting
// it: the same trick works less and less, and eventually raises the alert.
function investigate(world, g) {
  const stim = g.stim;
  // The monitor stays at the desk and sends someone else, so noise cannot clear the cameras.
  if (g.monitor && stim && stim.kind === 'noise') {
    world.dispatchTo(stim, 'noise');
    g.stim = null;
    g.suspicion = 0;
    return;
  }
  if (stim && stim.kind === 'noise') {
    const spots = g.mem.noiseSpots;
    let spot = spots.find((s) => s.f === stim.f && Math.hypot(s.x - stim.x, s.y - stim.y) < 4);
    if (!spot) {
      spot = { f: stim.f, x: stim.x, y: stim.y, count: 0 };
      spots.push(spot);
    }
    spot.count++;
    addHotspot(g, stim.f, stim.x, stim.y, 0.5);
    if (spot.count >= world.tun.repeatNoiseEscalate) {
      world.raiseLevel(2, 'repeat-noise', g.id, stim);
      enter(world, g, STATE.ALERT);
      return;
    }
  }
  world.raiseLevel(1, 'investigating', g.id, stim);
  enter(world, g, STATE.SUSPICIOUS);
}

function spot(world, g, crewIdx) {
  const c = world.crew[crewIdx];
  g.target = crewIdx;
  addHotspot(g, c.f, c.x, c.y, 1);
  g.stim = { kind: 'spotted', f: c.f, x: c.x, y: c.y, t: world.t, target: c.id };
  enter(world, g, STATE.PURSUING);
  world.raiseLevel(2, 'spotted', g.id, g.stim);
  world.callBackup(g, g.stim);
  if (g.alarmAt === null) g.alarmAt = world.t + world.tun.alarmDelay * (world.isJammed(g) ? 2 : 1);
}

// Reaction to a clue. Called from world.guardNoticedClue.
export function reactToClue(world, g, clue) {
  g.mem.clues.add(clue.id);
  addHotspot(g, clue.f, clue.x, clue.y, clue.severity);
  world.log('clue', {
    actor: g.id,
    kind: clue.kind,
    f: clue.f,
    x: clue.x,
    y: clue.y,
    severity: clue.severity,
  });
  if (RANK[g.state] >= 5) return;
  g.stim = { kind: 'clue', clue: clue.kind, clueId: clue.id, f: clue.f, x: clue.x, y: clue.y, t: world.t };
  if (clue.severity >= 2) {
    world.raiseLevel(2, clue.kind, g.id, g.stim);
    world.callBackup(g, g.stim);
    enter(world, g, STATE.ALERT);
  } else if (RANK[g.state] < 2) {
    world.raiseLevel(1, clue.kind, g.id, g.stim);
    enter(world, g, STATE.SUSPICIOUS);
  }
}

// An order from the dispatcher or a colleague to go and look at something.
export function sendTo(world, g, stim, urgent) {
  if (g.disabled || g.post || RANK[g.state] >= 4) return false;
  g.stim = stim;
  enter(world, g, urgent ? STATE.ALERT : STATE.SUSPICIOUS);
  return true;
}

function nextWaypoint(world, g) {
  const hot = g.mem.hotspots.find((h) => h.weight >= world.tun.hotspotDetour && world.t - h.visited > 45);
  if (hot) {
    hot.visited = world.t;
    hot.weight *= HOTSPOT_DECAY;
    const node = nearestPassable(world.grid, hot.f, hot.x, hot.y, guardRules(g), 3);
    if (node >= 0 && goTo(world, g, node)) {
      g.pauseNext = world.tun.curiousTime;
      return;
    }
  }
  g.routeIdx = (g.routeIdx + 1) % g.route.length;
  const w = g.route[g.routeIdx];
  // Variation so that no two circuits are exactly the same.
  const jitter = 1 + g.rng.range(-world.tun.patrolJitter, world.tun.patrolJitter);
  g.pauseNext = w.pause * jitter * g.pauseScale;
  goTo(world, g, nodeOf(world.grid, w.f, w.x, w.y));
}

function updatePatrol(world, g, dt) {
  if (shouldBreak(world, g)) {
    enter(world, g, STATE.BREAK);
    return;
  }
  if (g.pauseLeft > 0) {
    g.pauseLeft -= dt;
    if (hasPath(g))
      move(world, g, dt); // Stepping aside from a colleague.
    else scan(g, world, dt);
    return;
  }
  if (!hasPath(g)) {
    nextWaypoint(world, g);
    if (!hasPath(g)) {
      // The waypoint is unreachable right now (a dog at a shut door, say): skip it, after a beat.
      g.pauseLeft = 1;
      return;
    }
  }
  faceHeading(g, world, dt);
  const r = move(world, g, dt);
  if (r === 'arrived' || r === 'none') g.pauseLeft = g.pauseNext ?? 2;
  else if (r === 'blocked') {
    clearPath(g);
    g.pauseLeft = 1;
  }
}

function shouldBreak(world, g) {
  if (g.post || g.escort || g.def.cannotOpenDoors) return false;
  if (!g.shiftDone && world.t >= world.B.schedule.shiftAt) return true;
  return !g.breakDone && world.t >= g.breakAt;
}

// Breaks and shift handovers. The guard walks to the rest room, waits, then resumes. A shift
// change also reverses their route, so what you learned before it stops being true.
function updateBreak(world, g, dt) {
  const isShift = !g.shiftDone && world.t >= world.B.schedule.shiftAt;
  if (g.stateT === 0 || g.breakNode === undefined) {
    g.breakNode = world.breakRoomNode(g);
    g.breakLeft = isShift ? world.tun.shiftHandover : world.tun.breakDuration;
    g.isShift = isShift;
    if (g.breakNode >= 0) goTo(world, g, g.breakNode);
  }
  g.stateT += dt;
  if (hasPath(g)) {
    faceHeading(g, world, dt);
    if (move(world, g, dt) === 'blocked') clearPath(g);
    if (g.stateT > 90) clearPath(g);
    return;
  }
  g.breakLeft -= dt;
  scan(g, world, dt);
  if (g.breakLeft <= 0) {
    if (g.isShift) {
      g.shiftDone = true;
      g.route.reverse();
      g.routeIdx = 0;
    } else g.breakDone = true;
    g.breakNode = undefined;
    enter(world, g, STATE.RETURNING);
  }
}

function updateCurious(world, g, dt) {
  g.stateT += dt;
  if (g.stim) faceTowards(g, g.stim.x, g.stim.y, world, dt);
  if (g.stateT >= world.tun.curiousTime) {
    g.stim = null;
    enter(world, g, STATE.RETURNING);
  }
}

// Shared by SUSPICIOUS and ALERT: go to the stimulus, then decide.
function updateGoToStim(world, g, dt, then) {
  g.stateT += dt;
  if (!g.stim) {
    enter(world, g, STATE.RETURNING);
    return;
  }
  if (!hasPath(g) && g.goalNode < 0) {
    const node = stimNode(world, g, g.stim);
    if (!goTo(world, g, node)) {
      // Cannot get there (behind a door they cannot open): search here instead.
      enter(world, g, then);
      return;
    }
  }
  faceHeading(g, world, dt);
  const r = move(world, g, dt);
  if (r === 'arrived' || r === 'none' || r === 'blocked') {
    arrived(world, g);
    if (g.state !== STATE.DISABLED && !g.freeing) enter(world, g, then);
  }
  if (g.stateT > 120) enter(world, g, STATE.RETURNING);
}

// On arrival, a guard finding a colleague down stops to help them.
function arrived(world, g) {
  const stim = g.stim;
  if (!stim) return;
  const down = world.guards.find(
    (o) => o.disabled && !o.unknown && o.f === g.f && Math.hypot(o.x - g.x, o.y - g.y) <= 2.5 && !o.freedBy,
  );
  if (down) {
    down.freedBy = g.id;
    g.freeing = { guard: down.id, left: world.tun.freeColleagueTime };
    clearPath(g);
  }
}

function updateFreeing(world, g, dt) {
  g.freeing.left -= dt;
  const o = world.guards[g.freeing.guard];
  faceTowards(g, o.x, o.y, world, dt);
  if (g.freeing.left <= 0) {
    world.reviveGuard(o, g);
    g.freeing = null;
    world.raiseLevel(2, 'body', g.id, { f: g.f, x: g.x, y: g.y });
    enter(world, g, STATE.SEARCHING);
  }
}

function updateSearching(world, g, dt) {
  g.stateT += dt;
  const limit = world.tun.searchTime * (world.alert.level >= 3 ? 2 : 1);
  if (g.stateT >= limit) {
    g.stim = null;
    g.suspicion = Math.min(g.suspicion, world.tun.hearCurious - 1);
    g.target = -1;
    enter(world, g, STATE.RETURNING);
    return;
  }
  if (hasPath(g)) {
    faceHeading(g, world, dt);
    const r = move(world, g, dt);
    if (r === 'blocked') clearPath(g);
    return;
  }
  if (g.lookT > 0) {
    g.lookT -= dt;
    scan(g, world, dt);
    return;
  }
  // Pick a nearby spot to check. Random but seeded, with a bias around the stimulus.
  const c = g.stim ?? g;
  const r = world.tun.searchRadius;
  for (let tries = 0; tries < 8; tries++) {
    const x = Math.floor((c.x ?? g.x) + g.rng.range(-r, r));
    const y = Math.floor((c.y ?? g.y) + g.rng.range(-r, r));
    if (x < 0 || y < 0 || x >= world.grid.W || y >= world.grid.H) continue;
    const f = c.f ?? g.f;
    if (!WALKABLE[world.grid.floors[f].tiles[y * world.grid.W + x]]) continue;
    if (goTo(world, g, nodeOf(world.grid, f, x, y))) break;
  }
  g.lookT = LOOK_TIME;
}

function updatePursuing(world, g, dt) {
  g.stateT += dt;
  const c = world.crew[g.target];
  if (!c || !c.active) {
    g.target = -1;
    enter(world, g, STATE.SEARCHING);
    return;
  }
  const seen = g.mem.sawTarget.get(c.id);
  const lost = !seen || world.t - seen.t > world.tun.loseTime;
  if (lost) {
    g.stim = seen ? { kind: 'lastSeen', f: seen.f, x: seen.x, y: seen.y, t: world.t } : null;
    g.awareness[g.target] = Math.min(g.awareness[g.target], world.tun.suspiciousAt);
    g.target = -1;
    enter(world, g, STATE.SEARCHING);
    return;
  }
  // Chase where they were last seen. Guards do not read minds.
  g.repathT -= dt;
  if (g.repathT <= 0 || !hasPath(g)) {
    g.repathT = REPATH_PURSUIT;
    const node = nearestPassable(
      world.grid,
      seen.f,
      Math.floor(seen.x),
      Math.floor(seen.y),
      guardRules(g),
      2,
    );
    if (node >= 0) pathTo(world, g, node, guardRules(g));
  }
  faceHeading(g, world, dt);
  const r = move(world, g, dt);
  if (r === 'blocked') clearPath(g);
  // Laying hands on someone takes a moment, so being spotted is never the same instant as being caught.
  if (c.f === g.f && !c.transit && Math.hypot(c.x - g.x, c.y - g.y) <= world.tun.catchRange) {
    g.catchT = (g.catchT ?? 0) + dt;
    if (g.catchT >= world.tun.catchTime) {
      g.catchT = 0;
      world.catchCrew(g, c);
    }
  } else {
    // Near misses add up, and fade slowly. If each one reset this, a door or a doubling-back
    // would keep a runner free for as long as they liked.
    g.catchT = Math.max(0, (g.catchT ?? 0) - dt * CATCH_FADE);
  }
}

function updateReturning(world, g, dt) {
  g.stateT += dt;
  if (g.goalNode < 0) {
    const w = nearestWaypoint(world, g);
    if (!goTo(world, g, nodeOf(world.grid, w.f, w.x, w.y))) {
      g.stateT = 0;
      finishReturn(world, g);
      return;
    }
  }
  faceHeading(g, world, dt);
  const r = move(world, g, dt);
  if (r === 'arrived' || r === 'none' || r === 'blocked' || g.stateT > 180) finishReturn(world, g);
}

function nearestWaypoint(world, g) {
  let best = g.route[g.routeIdx];
  let bestD = Infinity;
  g.route.forEach((w, i) => {
    const d = (w.f === g.f ? 0 : 40) + Math.hypot(w.x - g.x, w.y - g.y);
    if (d < bestD) {
      bestD = d;
      best = w;
      g.routeIdx = i;
    }
  });
  return best;
}

function finishReturn(world, g) {
  g.pauseLeft = 1;
  enter(world, g, g.post ? STATE.POST : STATE.PATROL);
}

function updateDisabled(world, g) {
  const d = g.disabled;
  if (d.until !== null && world.t >= d.until) world.reviveGuard(g, null);
}

function checkStuck(world, g, dt) {
  const s = g.stuck;
  if (!hasPath(g) || g.transit || g.doorWait > 0) {
    s.t = 0;
    s.x = g.x;
    s.y = g.y;
    return;
  }
  if (Math.hypot(g.x - s.x, g.y - s.y) > 0.05) {
    s.t = 0;
    s.x = g.x;
    s.y = g.y;
    return;
  }
  s.t += dt;
  if (s.t >= world.tun.stuckTime) {
    s.t = 0;
    world.log('stuck', { actor: g.id, state: g.state });
    clearPath(g);
    g.goalNode = -1;
  }
}

export function updateGuard(world, g, dt) {
  if (g.disabled) {
    updateDisabled(world, g);
    return;
  }
  if (g.freeing) {
    updateFreeing(world, g, dt);
    return;
  }
  perceiveCrew(world, g, dt);
  perceiveClues(world, g, dt);
  evaluate(world, g);
  g.suspicion = Math.max(0, g.suspicion - world.tun.suspicionDecay * dt);
  if (g.alarmAt !== null && world.t >= g.alarmAt) {
    g.alarmAt = null;
    world.raiseAlarm(g.id, 'guard', g.stim);
  }

  switch (g.state) {
    case STATE.PATROL:
      updatePatrol(world, g, dt);
      break;
    case STATE.POST:
      if (hasPath(g)) move(world, g, dt);
      else scan(g, world, dt);
      break;
    case STATE.BREAK:
      updateBreak(world, g, dt);
      break;
    case STATE.CURIOUS:
      updateCurious(world, g, dt);
      break;
    case STATE.SUSPICIOUS:
      updateGoToStim(world, g, dt, STATE.SEARCHING);
      break;
    case STATE.ALERT:
      updateGoToStim(world, g, dt, STATE.SEARCHING);
      break;
    case STATE.SEARCHING:
      updateSearching(world, g, dt);
      break;
    case STATE.PURSUING:
      updatePursuing(world, g, dt);
      break;
    case STATE.RETURNING:
      updateReturning(world, g, dt);
      break;
    default:
      break;
  }
  closeDoorBehind(world, g);
  checkStuck(world, g, dt);
  if (!hasPath(g) && !g.transit) separate(world, g);
}

// Stationary guards step apart rather than standing on top of each other.
function separate(world, g) {
  for (const o of world.guards) {
    if (o === g || o.f !== g.f || o.disabled || o.id > g.id) continue;
    if (Math.hypot(o.x - g.x, o.y - g.y) < 0.6) {
      const node = nearestFree(world, g);
      if (node >= 0) pathTo(world, g, node, guardRules(g));
      return;
    }
  }
}

function nearestFree(world, g) {
  const { grid } = world;
  const here = agentNode(world, g);
  decodeNode(grid, here, scratch);
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const nx = scratch.x + dx;
    const ny = scratch.y + dy;
    if (nx < 0 || ny < 0 || nx >= grid.W || ny >= grid.H) continue;
    if (!WALKABLE[grid.floors[g.f].tiles[ny * grid.W + nx]]) continue;
    const taken = world.guards.some(
      (o) => o !== g && o.f === g.f && Math.hypot(o.x - nx - 0.5, o.y - ny - 0.5) < 0.6,
    );
    if (!taken) return nodeOf(grid, g.f, nx, ny);
  }
  return -1;
}
