// A* across floors. Nodes are integers f*W*H + y*W + x. 8-way movement with no corner
// cutting. What can be crossed is decided by a rules object:
//   canDoor(door) -> bool     whether this agent may pass a door tile
//   vents: bool               crew can crawl through vent tiles
//   links: Map(node -> [{ to, cost }])   entry links such as a rope or a cut window
//   avoid(node) -> extra cost   optional, for threat-weighted routes
import { TILE, WALKABLE } from '../buildings/tiles.js';
import { MinHeap } from './heap.js';

const SQRT2 = Math.SQRT2;
const STAIR_COST = 3;
const LIFT_COST = 8;
const VENT_COST = 2.2;

export function createPathfinder(grid) {
  const n = grid.W * grid.H * grid.floors.length;
  return {
    g: new Float32Array(n),
    stamp: new Uint32Array(n),
    prev: new Int32Array(n),
    gen: 0,
    heap: new MinHeap(2048),
    n,
  };
}

export function nodeOf(grid, f, x, y) {
  return f * grid.W * grid.H + Math.floor(y) * grid.W + Math.floor(x);
}

export function decodeNode(grid, node, out = {}) {
  const layer = grid.W * grid.H;
  out.f = Math.floor(node / layer);
  const i = node - out.f * layer;
  out.x = i % grid.W;
  out.y = (i - out.x) / grid.W;
  return out;
}

function passable(grid, fl, i, rules) {
  const t = fl.tiles[i];
  if (WALKABLE[t]) return true;
  if (t === TILE.DOOR) {
    const d = grid.doors[fl.doorAt[i]];
    return !!d && rules.canDoor(d);
  }
  return t === TILE.VENT && !!rules.vents && !(rules.closedVent && rules.closedVent(fl, i));
}

// Returns the path as an array of nodes excluding the start, or null if unreachable.
export function findPath(pf, grid, from, to, rules, { maxExpansions = 60000 } = {}) {
  const { W, H } = grid;
  const layer = W * H;
  const { g, stamp, prev, heap } = pf;
  const gen = ++pf.gen;
  heap.clear();
  const toF = Math.floor(to / layer);
  const ti = to - toF * layer;
  const tx = ti % W;
  const ty = (ti - tx) / W;
  const toFloor = grid.floors[toF];
  // Goals on doors and solid tiles are allowed if the agent can pass them or they are the target of an action.
  if (from === to) return [];
  if (!passable(grid, toFloor, ti, rules)) return null;

  const h = (f, x, y) => {
    const dx = Math.abs(x - tx);
    const dy = Math.abs(y - ty);
    const octile = Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
    return octile + Math.abs(f - toF) * STAIR_COST;
  };

  g[from] = 0;
  stamp[from] = gen;
  prev[from] = -1;
  const fFrom = Math.floor(from / layer);
  const iFrom = from - fFrom * layer;
  heap.push(from, h(fFrom, iFrom % W, Math.floor(iFrom / W)));
  let expansions = 0;

  const relax = (node, cost, f, x, y, cur) => {
    if (stamp[node] === gen && g[node] <= cost) return;
    stamp[node] = gen;
    g[node] = cost;
    prev[node] = cur;
    heap.push(node, cost + h(f, x, y));
  };

  while (heap.size) {
    const cur = heap.pop();
    if (cur === to) {
      const out = [];
      for (let n = cur; n !== from; n = prev[n]) out.push(n);
      return out.reverse();
    }
    if (++expansions > maxExpansions) return null;
    const f = Math.floor(cur / layer);
    const i = cur - f * layer;
    const x = i % W;
    const y = (i - x) / W;
    const fl = grid.floors[f];
    const base = g[cur];

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (!passable(grid, fl, j, rules)) continue;
        const t = fl.tiles[j];
        const cur_t = fl.tiles[i];
        const diagonal = dx !== 0 && dy !== 0;
        if (diagonal) {
          // No corner cutting, and doors and vents are only entered straight on.
          if (t === TILE.DOOR || t === TILE.VENT || cur_t === TILE.DOOR || cur_t === TILE.VENT) continue;
          if (!passable(grid, fl, y * W + nx, rules) || !passable(grid, fl, ny * W + x, rules)) continue;
          const a = fl.tiles[y * W + nx];
          const b = fl.tiles[ny * W + x];
          if (a === TILE.DOOR || b === TILE.DOOR || a === TILE.VENT || b === TILE.VENT) continue;
        }
        let step = diagonal ? SQRT2 : 1;
        if (t === TILE.VENT) step *= VENT_COST;
        const node = f * layer + j;
        const extra = rules.avoid ? rules.avoid(node) : 0;
        relax(node, base + step + extra, f, nx, ny, cur);
      }
    }
    const t0 = fl.tiles[i];
    if (t0 === TILE.STAIRS) {
      for (const df of [f - 1, f + 1]) {
        if (df < 0 || df >= grid.floors.length || grid.floors[df].tiles[i] !== TILE.STAIRS) continue;
        relax(df * layer + i, base + STAIR_COST, df, x, y, cur);
      }
    } else if (t0 === TILE.LIFT && !rules.noLift) {
      for (let df = 0; df < grid.floors.length; df++) {
        if (df === f || grid.floors[df].tiles[i] !== TILE.LIFT) continue;
        relax(df * layer + i, base + LIFT_COST, df, x, y, cur);
      }
    }
    if (rules.links) {
      const links = rules.links.get(cur);
      if (links) {
        for (const l of links) {
          const lf = Math.floor(l.to / layer);
          const li = l.to - lf * layer;
          relax(l.to, base + l.cost, lf, li % W, Math.floor(li / W), cur);
        }
      }
    }
  }
  return null;
}

// The nearest node to (x, y) on floor f the rules allow, for goals that land on furniture.
export function nearestPassable(grid, f, x, y, rules, maxRadius = 6) {
  const { W, H } = grid;
  const fl = grid.floors[f];
  let best = -1;
  let bestD = Infinity;
  for (let r = 0; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const i = ny * W + nx;
        if (!passable(grid, fl, i, rules)) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = f * W * H + i;
        }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}
