// Runtime grid: the building's static tiles plus derived arrays that change during a run
// (doors opening, smoke, windows cut). Perception and pathfinding read only from here.
import { TILE, OPAQUE, idx } from '../buildings/tiles.js';

export function createGrid(B) {
  const W = B.W;
  const n = W * B.H;
  const floors = B.floors.map((fl) => ({
    tiles: fl.tiles,
    surface: fl.surface,
    light: Float32Array.from(fl.light),
    baseLight: fl.light,
    opaque: new Uint8Array(n),
    smoke: new Uint8Array(n),
    doorAt: new Int16Array(n).fill(-1),
    room: fl.room,
  }));
  const grid = { W, H: B.H, floors, doors: B.doors };
  for (const fl of floors) {
    for (let i = 0; i < n; i++) fl.opaque[i] = OPAQUE[fl.tiles[i]];
  }
  for (const d of B.doors) {
    const fl = floors[d.f];
    const i = idx(W, d.x, d.y);
    fl.doorAt[i] = d.id;
    fl.opaque[i] = d.open ? 0 : 1;
  }
  return grid;
}

export function setDoorOpen(grid, door, open) {
  door.open = open;
  const fl = grid.floors[door.f];
  const i = idx(grid.W, door.x, door.y);
  fl.opaque[i] = open || fl.smoke[i] ? (fl.smoke[i] ? 1 : 0) : 1;
}

// Smoke blocks sight wherever it is, on top of the static tile. Counted so overlapping
// clouds clear correctly.
export function addSmoke(grid, f, tiles, delta) {
  const fl = grid.floors[f];
  for (const i of tiles) {
    fl.smoke[i] = Math.max(0, fl.smoke[i] + delta);
    const d = fl.doorAt[i] >= 0 ? grid.doors[fl.doorAt[i]] : null;
    const closedDoor = d ? !d.open : false;
    fl.opaque[i] = fl.smoke[i] > 0 || closedDoor || OPAQUE[fl.tiles[i]] ? 1 : 0;
  }
}

export function inBounds(grid, x, y) {
  return x >= 0 && y >= 0 && x < grid.W && y < grid.H;
}

export function tileAt(grid, f, x, y) {
  return grid.floors[f].tiles[idx(grid.W, x, y)];
}

export function isCover(t) {
  return t === TILE.COVER;
}
