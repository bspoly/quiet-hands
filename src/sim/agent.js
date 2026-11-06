// Shared movement for guards, crew and civilians: walking a node path, opening doors on the
// way, changing floors, and turning at a limited rate so a guard's cone swings rather than
// snaps. Positions are tile-centre floats, so a tile (x, y) has its centre at x+0.5, y+0.5.
import { nodeOf, decodeNode, findPath } from './pathfind.js';
import { setDoorOpen } from './grid.js';
import { TILE } from '../buildings/tiles.js';

const STAIR_TIME = 1.5;
const LIFT_TIME = 4;
const DOOR_OPEN_TIME = 0.4;
const ARRIVE_EPS = 1e-3;
const TAU = Math.PI * 2;
const LINE_SAMPLES = [0.2, 0.4, 0.6, 0.8];

export function agentNode(world, a) {
  return nodeOf(world.grid, a.f, a.x, a.y);
}

// Agents walk straight from where they stand to the next tile's centre. Coming off a re-path
// mid-tile, that line can clip the corner of a third tile, which may be a wall or a closed door.
// If it would, step back to the middle of this tile first, so movement stays on the tile graph.
function clipsThirdTile(world, a, node) {
  const n = decodeNode(world.grid, node, scratch);
  if (n.f !== a.f) return false;
  const ox = Math.floor(a.x);
  const oy = Math.floor(a.y);
  for (const t of LINE_SAMPLES) {
    const tx = Math.floor(a.x + (n.x + 0.5 - a.x) * t);
    const ty = Math.floor(a.y + (n.y + 0.5 - a.y) * t);
    if ((tx !== ox || ty !== oy) && (tx !== n.x || ty !== n.y)) return true;
  }
  return false;
}

export function setPath(world, a, path) {
  if (path.length && clipsThirdTile(world, a, path[0])) path = [agentNode(world, a), ...path];
  a.path = path;
  a.pathIdx = 0;
  a.doorWait = 0;
}

export function clearPath(a) {
  a.path = null;
  a.pathIdx = 0;
  a.doorWait = 0;
}

export function hasPath(a) {
  return !!a.path && a.pathIdx < a.path.length;
}

// Plan a path to a node. Returns true if the agent is now on a path (or already there).
export function pathTo(world, a, target, rules) {
  const path = findPath(world.pf, world.grid, agentNode(world, a), target, rules);
  if (!path) return false;
  setPath(world, a, path);
  return true;
}

export function turnToward(a, targetDir, rate, dt) {
  let d = (targetDir - a.dir) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  const maxStep = rate * dt;
  a.dir += Math.abs(d) <= maxStep ? d : Math.sign(d) * maxStep;
  if (a.dir > Math.PI) a.dir -= TAU;
  if (a.dir < -Math.PI) a.dir += TAU;
}

const scratch = {};

// Advance along the path by speed * dt. Returns 'none' with no path, 'arrived' when the path
// has just finished, 'moving' otherwise, and 'blocked' if a door refused the agent.
export function followPath(world, a, speed, dt, canOpen, onTile) {
  if (a.transit) {
    a.transit.left -= dt;
    if (a.transit.left > 0) return 'moving';
    a.f = a.transit.f;
    a.x = a.transit.x;
    a.y = a.transit.y;
    a.transit = null;
    if (onTile) onTile(a);
    if (!hasPath(a)) return 'arrived';
  }
  if (!hasPath(a)) return 'none';

  let budget = speed * dt;
  const grid = world.grid;
  while (budget > 1e-6 && hasPath(a)) {
    const n = decodeNode(grid, a.path[a.pathIdx], scratch);
    const tx = n.x + 0.5;
    const ty = n.y + 0.5;
    const dx = tx - a.x;
    const dy = ty - a.y;
    const dist = Math.hypot(dx, dy);
    const sameFloor = n.f === a.f;

    if (!sameFloor || dist > 1.6) {
      // Stairs, lift or an entry link: a timed transit.
      const here = grid.floors[a.f].tiles[Math.floor(a.y) * grid.W + Math.floor(a.x)];
      let time = STAIR_TIME;
      if (here === TILE.LIFT) time = LIFT_TIME;
      else if (here !== TILE.STAIRS) time = a.linkTime ?? 4;
      a.transit = { f: n.f, x: tx, y: ty, left: time, total: time };
      a.pathIdx++;
      return 'moving';
    }

    const fl = grid.floors[a.f];
    const ti = n.y * grid.W + n.x;
    if (fl.tiles[ti] === TILE.DOOR) {
      const door = grid.doors[fl.doorAt[ti]];
      if (door && !door.open) {
        if (!canOpen(door)) return 'blocked';
        a.doorWait = (a.doorWait || 0) + dt;
        if (a.doorWait < DOOR_OPEN_TIME * (a.doorScale ?? 1)) return 'moving';
        a.doorWait = 0;
        setDoorOpen(grid, door, true);
        door.openedBy = a.kind;
        door.openedAt = world.t;
        world.onDoorOpened(door, a);
      }
    }

    if (dist > ARRIVE_EPS) a.heading = Math.atan2(dy, dx);
    if (dist <= budget) {
      budget -= dist;
      a.x = tx;
      a.y = ty;
      a.pathIdx++;
      if (onTile) onTile(a);
    } else {
      a.x += (dx / dist) * budget;
      a.y += (dy / dist) * budget;
      budget = 0;
    }
  }
  return hasPath(a) ? 'moving' : 'arrived';
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
