// Cautious movement: a crew member checks the next tile against what they can see of guards
// and cameras, including where they will be in a second or two, and waits or backs off. This
// is observation, not foresight: it works off a guard's current path and a camera's visible
// sweep, which is exactly why observation plans survive timing noise and fixed-time plans do not.
import { sightStrength } from '../perception/vision.js';
import { cameraDirAt, cameraLive } from '../security/cameras.js';
import { laserOn } from '../security/sensors.js';
import { decodeNode } from '../sim/pathfind.js';
import { WALKABLE, TILE } from '../buildings/tiles.js';
import { isLocked } from './actions.js';

const LOOKAHEAD = [0, 1, 2, 3.5, 5];
// Long enough to cross one laser tile at a sneak.
const LASER_LOOKAHEAD = [0, 0.5, 1, 1.5, 2];
const TOLERANCE = 0.035;
const COLLISION_RANGE = 1.7;
const OBSERVE_RANGE = 16;
const scratch = {};
const probe = { x: 0, y: 0, low: false, moveFactor: 1 };
const ghost = { x: 0, y: 0, dir: 0, range: 0, focusFov: 0, peripheralFov: 0, torch: false };

// Where a guard will be after dt seconds, following their current path.
function predictGuard(world, g, dt) {
  ghost.x = g.x;
  ghost.y = g.y;
  ghost.dir = g.dir;
  ghost.range = g.view.range;
  ghost.focusFov = g.view.focusFov;
  ghost.peripheralFov = g.view.peripheralFov;
  ghost.torch = g.view.torch;
  if (dt === 0 || !g.path || g.pathIdx >= g.path.length) return ghost;
  let left = dt * world.tun.guardWalkSpeed * g.def.speed;
  let px = g.x;
  let py = g.y;
  for (let i = g.pathIdx; i < g.path.length && left > 0; i++) {
    const n = decodeNode(world.grid, g.path[i], scratch);
    if (n.f !== g.f) break;
    const tx = n.x + 0.5;
    const ty = n.y + 0.5;
    const d = Math.hypot(tx - px, ty - py);
    const stepLen = Math.min(d, left);
    if (d > 1e-6) {
      ghost.dir = Math.atan2(ty - py, tx - px);
      px += ((tx - px) / d) * stepLen;
      py += ((ty - py) / d) * stepLen;
    }
    left -= stepLen;
  }
  ghost.x = px;
  ghost.y = py;
  return ghost;
}

const camView = { x: 0, y: 0, dir: 0, range: 0, focusFov: 0, peripheralFov: 0, torch: false };

// Would standing on (f, x, y) be seen, now or within LOOKAHEAD seconds?
export function tileExposed(world, c, f, x, y) {
  const { grid, tun } = world;
  const fl = grid.floors[f];
  probe.x = x + 0.5;
  probe.y = y + 0.5;
  probe.low = c.low;
  probe.moveFactor = c.moveFactor;
  for (const g of world.guards) {
    if (g.disabled || g.f !== f) continue;
    if (Math.abs(g.x - c.x) > OBSERVE_RANGE || Math.abs(g.y - c.y) > OBSERVE_RANGE) continue;
    const heard = Math.hypot(g.x - c.x, g.y - c.y) <= tun.crewHearGuard;
    for (const dt of LOOKAHEAD) {
      const v = predictGuard(world, g, dt);
      // Footsteps carry through doors: someone about to walk through this spot is a threat
      // even if there is no line of sight to them yet.
      if (heard && Math.hypot(v.x - probe.x, v.y - probe.y) <= COLLISION_RANGE) return true;
      const s = sightStrength(fl, grid.W, v, probe, tun);
      if (s.seen && (s.instant || s.strength > TOLERANCE)) return true;
    }
  }
  for (const cam of world.cameras) {
    if (cam.f !== f || !cameraLive(world, cam)) continue;
    if (Math.abs(cam.x - c.x) > OBSERVE_RANGE || Math.abs(cam.y - c.y) > OBSERVE_RANGE) continue;
    camView.x = cam.x;
    camView.y = cam.y;
    camView.range = cam.view.range;
    camView.focusFov = cam.view.focusFov;
    camView.peripheralFov = cam.view.peripheralFov;
    for (const dt of LOOKAHEAD) {
      camView.dir = cameraDirAt(cam, world.t + dt);
      const s = sightStrength(fl, grid.W, camView, probe, tun);
      if (s.seen && s.strength > TOLERANCE) return true;
    }
  }
  return false;
}

export function onLaserCell(world, f, tile) {
  for (const s of world.sensors)
    if (s.kind === 'laser' && s.armed && s.f === f && s.cellSet.has(tile)) return true;
  return false;
}

// A live laser cell, or one about to fire. Lasers cycle, so unlike a guard this is always
// worth waiting out: no crew member ever commits through one.
export function laserBlocks(world, f, x, y) {
  if (world.powerOut || world.alarmPanelOff) return false;
  const tile = y * world.grid.W + x;
  for (const s of world.sensors) {
    if (s.kind !== 'laser' || !s.armed || s.f !== f || !s.cellSet.has(tile)) continue;
    for (const dt of LASER_LOOKAHEAD) if (laserOn(s, world.t + dt)) return true;
  }
  return false;
}

// The closest tile, within a short walk, that is out of sight. Returns a node or -1.
export function nearestHiddenTile(world, c, maxSteps = 6) {
  const { grid } = world;
  const { W, H } = grid;
  const fl = grid.floors[c.f];
  const sx = Math.floor(c.x);
  const sy = Math.floor(c.y);
  const seen = new Set([sy * W + sx]);
  let frontier = [[sx, sy]];
  for (let step = 0; step < maxSteps; step++) {
    const next = [];
    for (const [x, y] of frontier) {
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const i = ny * W + nx;
        if (seen.has(i)) continue;
        // A door the crew can already walk through is a way out of sight: search on through
        // it, though nobody hides standing in the doorway.
        const door = fl.tiles[i] === TILE.DOOR ? grid.doors[fl.doorAt[i]] : null;
        if (door ? !(door.open || door.destroyed || !isLocked(door)) : !WALKABLE[fl.tiles[i]]) continue;
        seen.add(i);
        if (door) {
          next.push([nx, ny]);
          continue;
        }
        const node = c.f * W * H + i;
        if (world.avoidCost && world.avoidCost(node) > 0) continue;
        if (!tileExposed(world, c, c.f, nx, ny) && !onLaserCell(world, c.f, i)) return node;
        next.push([nx, ny]);
      }
    }
    frontier = next;
  }
  return -1;
}

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
