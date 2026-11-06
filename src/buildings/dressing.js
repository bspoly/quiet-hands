// Dressing: furniture, cover, lighting and floor surfaces. Every blocking piece is checked
// so that it cannot seal part of a room or block a door.
import { TILE, SURFACE, idx, DIRS4 } from './tiles.js';
import { ROOM_KINDS } from '../data/rooms.js';

const PASSABLE = new Set([TILE.FLOOR, TILE.STAIRS, TILE.LIFT]);

// Tiles of a room next to a door, vent, window or stairs must stay clear.
function reservedTiles(B, r) {
  const reserved = new Set();
  const W = B.W;
  const fl = B.floors[r.f];
  for (let y = r.y - 1; y <= r.y + r.h; y++) {
    for (let x = r.x - 1; x <= r.x + r.w; x++) {
      const t = fl.tiles[idx(W, x, y)];
      if (t === TILE.DOOR || t === TILE.VENT || t === TILE.WINDOW || t === TILE.STAIRS || t === TILE.LIFT) {
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) reserved.add(idx(W, x + dx, y + dy));
      }
    }
  }
  for (const e of B.entries || []) {
    if (e.f === r.f) reserved.add(idx(W, e.x, e.y));
  }
  return reserved;
}

// All passable tiles of the room form one region, and that region still touches each exit.
function roomStaysConnected(B, r) {
  const W = B.W;
  const fl = B.floors[r.f];
  let start = -1;
  let total = 0;
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) {
      if (PASSABLE.has(fl.tiles[idx(W, x, y)])) {
        total++;
        if (start < 0) start = idx(W, x, y);
      }
    }
  if (start < 0) return false;
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const i = stack.pop();
    const x = i % W;
    const y = (i - x) / W;
    for (const [dx, dy] of DIRS4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < r.x || ny < r.y || nx >= r.x + r.w || ny >= r.y + r.h) continue;
      const n = idx(W, nx, ny);
      if (seen.has(n) || !PASSABLE.has(fl.tiles[n])) continue;
      seen.add(n);
      stack.push(n);
    }
  }
  return seen.size === total;
}

// Try to turn these tiles into a blocking piece; reverts if it would break the room.
export function tryPlace(B, r, cells, tile, reserved = reservedTiles(B, r)) {
  const W = B.W;
  const fl = B.floors[r.f];
  for (const [x, y] of cells) {
    if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return false;
    const i = idx(W, x, y);
    if (fl.tiles[i] !== TILE.FLOOR || reserved.has(i)) return false;
  }
  for (const [x, y] of cells) fl.tiles[idx(W, x, y)] = tile;
  if (roomStaysConnected(B, r)) return true;
  for (const [x, y] of cells) fl.tiles[idx(W, x, y)] = TILE.FLOOR;
  return false;
}

function rect(x, y, w, h) {
  const out = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push([x + i, y + j]);
  return out;
}

const STYLES = {
  none: () => {},
  lobby(rng, place, r) {
    place(rect(r.x + 1, r.y + 1, 2, 1), TILE.COVER);
    place(rect(r.x + r.w - 3, r.y + 1, 2, 1), TILE.COVER);
    place(rect(r.x + Math.floor(r.w / 2) - 1, r.y + Math.floor(r.h / 2), 2, 1), TILE.COVER);
  },
  desks(rng, place, r) {
    for (let y = r.y + 1; y < r.y + r.h - 1; y += 3)
      for (let x = r.x + 1; x < r.x + r.w - 1; x += 4)
        if (rng.chance(0.75)) place(rect(x, y, 2, 1), TILE.COVER);
  },
  table(rng, place, r) {
    place(rect(r.x + Math.floor(r.w / 2) - 1, r.y + Math.floor(r.h / 2) - 1, 2, 2), TILE.COVER);
  },
  tables(rng, place, r) {
    for (let y = r.y + 1; y < r.y + r.h - 2; y += 4)
      for (let x = r.x + 1; x < r.x + r.w - 2; x += 4) place(rect(x, y, 2, 2), TILE.COVER);
  },
  shelves(rng, place, r) {
    for (let x = r.x + 1; x < r.x + r.w - 1; x += 3)
      place(rect(x, r.y + 1, 1, Math.max(1, r.h - 3)), TILE.FURNITURE);
  },
  crates(rng, place, r) {
    const n = Math.floor((r.w * r.h) / 10);
    for (let k = 0; k < n; k++)
      place(rect(rng.int(r.x, r.x + r.w - 2), rng.int(r.y, r.y + r.h - 2), 2, 1 + rng.int(0, 1)), TILE.COVER);
  },
  racksBig(rng, place, r) {
    for (let x = r.x + 1; x < r.x + r.w - 1; x += 4)
      place(rect(x, r.y + 1, 2, Math.max(1, r.h - 3)), TILE.FURNITURE);
  },
  machines(rng, place, r) {
    for (let k = 0; k < 2; k++)
      place(rect(rng.int(r.x, r.x + r.w - 2), rng.int(r.y, r.y + r.h - 2), 2, 2), TILE.FURNITURE);
  },
  racks(rng, place, r) {
    for (let y = r.y + 1; y < r.y + r.h - 1; y += 3)
      place(rect(r.x + 1, y, Math.max(1, r.w - 3), 1), TILE.FURNITURE);
  },
  monitors(rng, place, r) {
    place(rect(r.x + 1, r.y, Math.max(1, r.w - 2), 1), TILE.COVER);
  },
  counter(rng, place, r) {
    place(rect(r.x + 1, r.y + Math.floor(r.h / 2), Math.max(1, r.w - 3), 1), TILE.COVER);
  },
  vault: () => {},
  lockers(rng, place, r) {
    place(rect(r.x, r.y, r.w, 1), TILE.FURNITURE);
    place(rect(r.x + 1, r.y + r.h - 1, Math.max(1, r.w - 2), 1), TILE.FURNITURE);
  },
  gallery(rng, place, r) {
    place(rect(r.x + Math.floor(r.w / 2) - 1, r.y + Math.floor(r.h / 2), 2, 1), TILE.COVER);
  },
  exhibit(rng, place, r) {
    place(rect(r.x + 1, r.y + 1, 1, 1), TILE.COVER);
    place(rect(r.x + r.w - 2, r.y + r.h - 2, 1, 1), TILE.COVER);
  },
  lounge(rng, place, r) {
    place(rect(r.x + 1, r.y + 1, 3, 1), TILE.COVER);
    place(rect(r.x + 1, r.y + r.h - 2, 3, 1), TILE.COVER);
  },
  bedroom(rng, place, r) {
    place(rect(r.x + 1, r.y + 1, 2, 3), TILE.COVER);
  },
  benches(rng, place, r) {
    for (let y = r.y + 1; y < r.y + r.h - 1; y += 3)
      place(rect(r.x + 1, y, Math.max(1, r.w - 3), 1), TILE.COVER);
  },
  seats(rng, place, r) {
    for (let x = r.x + 1; x < r.x + r.w - 1; x += 2) {
      place(rect(x, r.y, 1, 1), TILE.COVER);
      place(rect(x, r.y + r.h - 1, 1, 1), TILE.COVER);
    }
  },
};

export function furnish(rng, B) {
  for (const r of B.rooms) {
    if (r.kind === 'corridor' || r.kind === 'stairs' || r.kind === 'lift') continue;
    const style = STYLES[ROOM_KINDS[r.kind]?.furnish] || STYLES.none;
    const reserved = reservedTiles(B, r);
    style(rng, (cells, tile) => tryPlace(B, r, cells, tile, reserved), r);
  }
}

// Base lighting and floor surfaces. lightScale comes from modifiers.
export function lightAndSurface(B, { lightScale = 1, grounds = false } = {}) {
  const W = B.W;
  const H = B.H;
  for (const fl of B.floors) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = idx(W, x, y);
        const t = fl.tiles[i];
        if (t === TILE.OUTSIDE) {
          fl.light[i] = grounds ? 0.25 : 0.45;
          fl.surface[i] = grounds ? SURFACE.GRASS : SURFACE.CONCRETE;
          continue;
        }
        const rid = fl.room[i];
        if (rid >= 0) {
          const kind = ROOM_KINDS[B.rooms[rid].kind];
          fl.light[i] = kind.light * lightScale;
          fl.surface[i] = kind.surface;
        } else if (t === TILE.DOOR) {
          fl.light[i] = 0.4 * lightScale;
          fl.surface[i] = SURFACE.WOOD;
        } else if (t === TILE.VENT) {
          fl.light[i] = 0;
          fl.surface[i] = SURFACE.METAL;
        }
      }
    }
    // Street light spills in through windows.
    for (const w of B.windows) {
      if (B.floors[w.f] !== fl) continue;
      const i = idx(W, w.inside.x, w.inside.y);
      fl.light[i] = Math.min(1, fl.light[i] + 0.2);
    }
  }
}
