// Noise propagation: a bounded Dijkstra flood. Each step costs at least its Euclidean length,
// so a noise can never reach further than its radius, and walls, doors and floors muffle by
// adding cost depending only on the tile entered.
import { TILE } from '../buildings/tiles.js';
import { MinHeap } from '../sim/heap.js';

const DIAG = 1.4143; // Just above sqrt(2), keeping cost >= Euclidean distance.

export function createNoiseField(grid) {
  const n = grid.W * grid.H * grid.floors.length;
  return {
    cost: new Float32Array(n),
    stamp: new Uint32Array(n),
    gen: 0,
    heap: new MinHeap(512),
    radius: 0,
    W: grid.W,
    H: grid.H,
  };
}

function enterCost(fl, i, doors, tun) {
  switch (fl.tiles[i]) {
    case TILE.WALL:
    case TILE.VENT:
    case TILE.VOID:
    case TILE.FURNITURE:
      return tun.wallMuffle;
    case TILE.WINDOW:
      return tun.windowMuffle;
    case TILE.DOOR: {
      const d = doors[fl.doorAt[i]];
      return d && d.open ? 1 : tun.doorMuffle;
    }
    default:
      return 1;
  }
}

// Fills the field with path costs from (f, x, y) up to radius.
export function propagateNoise(field, grid, f, x, y, radius, tun) {
  const { W, H } = grid;
  const layer = W * H;
  const { cost, stamp, heap } = field;
  const gen = ++field.gen;
  field.radius = radius;
  heap.clear();
  const start = f * layer + y * W + x;
  cost[start] = 0;
  stamp[start] = gen;
  heap.push(start, 0);

  const relax = (node, c) => {
    if (c > radius) return;
    if (stamp[node] === gen && cost[node] <= c) return;
    stamp[node] = gen;
    cost[node] = c;
    heap.push(node, c);
  };

  while (heap.size) {
    const node = heap.pop();
    const c = heap.lastKey;
    if (c > cost[node]) continue;
    const nf = Math.floor(node / layer);
    const i = node - nf * layer;
    const nx = i % W;
    const ny = (i - nx) / W;
    const fl = grid.floors[nf];

    if (nx + 1 < W) relax(node + 1, c + enterCost(fl, i + 1, grid.doors, tun));
    if (nx > 0) relax(node - 1, c + enterCost(fl, i - 1, grid.doors, tun));
    if (ny + 1 < H) relax(node + W, c + enterCost(fl, i + W, grid.doors, tun));
    if (ny > 0) relax(node - W, c + enterCost(fl, i - W, grid.doors, tun));
    // Diagonals only through open space, so noise never squeezes past a wall corner.
    for (const [dx, dy] of DIAGONALS) {
      const mx = nx + dx;
      const my = ny + dy;
      if (mx < 0 || my < 0 || mx >= W || my >= H) continue;
      if (enterCost(fl, ny * W + mx, grid.doors, tun) > 1 || enterCost(fl, my * W + nx, grid.doors, tun) > 1)
        continue;
      const j = my * W + mx;
      relax(nf * layer + j, c + DIAG * enterCost(fl, j, grid.doors, tun));
    }
    // Between storeys. Stairwells carry sound; slabs muffle it heavily.
    for (const df of [nf - 1, nf + 1]) {
      if (df < 0 || df >= grid.floors.length) continue;
      const open = fl.tiles[i] === TILE.STAIRS && grid.floors[df].tiles[i] === TILE.STAIRS;
      relax(df * layer + i, c + (open ? tun.floorMuffle : tun.ceilingMuffle));
    }
  }
}

const DIAGONALS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// Intensity 0..1 of the last propagated noise at a position, 0 if it did not reach.
export function noiseIntensity(field, grid, f, x, y) {
  const node = f * grid.W * grid.H + Math.floor(y) * grid.W + Math.floor(x);
  if (field.stamp[node] !== field.gen || field.radius <= 0) return 0;
  return Math.max(0, 1 - field.cost[node] / field.radius);
}
