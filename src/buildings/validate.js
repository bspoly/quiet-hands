// Structural validation of a generated building: every invariant that does not need the
// solver. Returns a list of problems; empty means the building is sound.
import { TILE, idx, DIRS4, WALKABLE } from './tiles.js';
import { reachableRooms, fullCaps, buildRoomGraph } from './graph.js';

// Tile-level flood fill from the exit zone, treating doors, vents and entries as passable.
export function reachableTiles(B) {
  const W = B.W;
  const n = B.H * W;
  const seen = B.floors.map(() => new Uint8Array(n));
  const stack = [];
  const push = (f, x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= B.H) return;
    const i = idx(W, x, y);
    if (seen[f][i]) return;
    const t = B.floors[f].tiles[i];
    if (!WALKABLE[t] && t !== TILE.DOOR && t !== TILE.VENT) return;
    seen[f][i] = 1;
    stack.push([f, x, y]);
  };
  const z = B.exitZone;
  push(z.f, z.x, z.y);
  const linked = new Map();
  for (const e of B.entries) {
    const key = `${B.ground}:${e.out.x},${e.out.y}`;
    if (!linked.has(key)) linked.set(key, []);
    linked.get(key).push(e);
  }
  while (stack.length) {
    const [f, x, y] = stack.pop();
    for (const [dx, dy] of DIRS4) push(f, x + dx, y + dy);
    const t = B.floors[f].tiles[idx(W, x, y)];
    if (t === TILE.STAIRS || t === TILE.LIFT) {
      for (const df of t === TILE.STAIRS ? [f - 1, f + 1] : B.floors.map((_, k) => k)) {
        if (df < 0 || df >= B.floors.length || df === f) continue;
        if (B.floors[df].tiles[idx(W, x, y)] === t) push(df, x, y);
      }
    }
    for (const e of linked.get(`${f}:${x},${y}`) || []) push(e.f, e.x, e.y);
  }
  return seen;
}

export function validateBuilding(B) {
  const errors = [];
  if (B.missing && B.missing.length) errors.push(`missing rooms: ${B.missing.join(',')}`);
  if (!B.placedTarget || !B.loot.some((l) => l.target)) errors.push('no target loot placed');
  if (B.securityRoom < 0) errors.push('no security room');
  if (!B.entries.length) errors.push('no entries');

  const edges = buildRoomGraph(B);
  const reach = reachableRooms(B, fullCaps(), { edges });
  for (const r of B.rooms) if (!reach.has(r.id)) errors.push(`room ${r.id} (${r.kind}) unreachable`);

  const seen = reachableTiles(B);
  B.floors.forEach((fl, f) => {
    for (let i = 0; i < fl.tiles.length; i++) {
      const t = fl.tiles[i];
      if (fl.room[i] >= 0 && WALKABLE[t] && !seen[f][i]) {
        errors.push(`tile ${f}:${i % B.W},${Math.floor(i / B.W)} sealed`);
        return;
      }
    }
  });

  for (const k of B.keys || []) {
    const caps = { ...fullCaps(), keys: new Set(), keycard: 0, hack: 0, thermite: false, drill: false };
    if (!reachableRooms(B, caps, { closed: new Set(k.opens), edges }).has(k.room)) errors.push(`key ${k.id} behind its own door`);
  }
  for (const l of B.loot) {
    if (!reach.has(l.room)) errors.push(`loot ${l.id} unreachable`);
  }
  for (const g of B.guards || []) {
    for (const w of g.route) {
      const t = B.floors[w.f].tiles[idx(B.W, w.x, w.y)];
      if (!WALKABLE[t]) errors.push(`guard ${g.id} waypoint in ${t}`);
    }
  }
  return errors;
}
