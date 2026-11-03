// Floor plan carving. A building is a rectangular footprint inside a street margin. Every
// storey shares the same corridor skeleton and stair core so stairs line up; the rooms
// either side of the corridor are partitioned independently per storey.
import { TILE, SURFACE, idx } from './tiles.js';

export const MARGIN = 4;
const MIN_ROOM = 4;
const MAX_ROOM = 9;
const SPLIT_DEPTH = 10;

export function createFloor(W, H, z, ground) {
  const n = W * H;
  const f = {
    z,
    tiles: new Uint8Array(n),
    room: new Int16Array(n).fill(-1),
    light: new Float32Array(n),
    surface: new Uint8Array(n),
  };
  f.tiles.fill(ground ? TILE.OUTSIDE : TILE.VOID);
  f.surface.fill(SURFACE.CONCRETE);
  return f;
}

// Split [a, b] into segments of MIN_ROOM..MAX_ROOM separated by single wall columns.
export function partition(rng, a, b, minW = MIN_ROOM, maxW = MAX_ROOM) {
  const out = [];
  let x = a;
  while (x <= b) {
    const left = b - x + 1;
    if (left < minW) {
      // Too small for a room: widen the previous segment to absorb it (wall included).
      if (out.length) out[out.length - 1][1] = b;
      break;
    }
    if (left <= maxW) {
      out.push([x, b]);
      break;
    }
    const w = rng.int(minW, Math.min(maxW, left - minW - 1));
    out.push([x, x + w - 1]);
    x += w + 1;
  }
  return out;
}

function carveRect(floor, W, x0, y0, x1, y1, tile, roomId) {
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = idx(W, x, y);
      floor.tiles[i] = tile;
      floor.room[i] = roomId;
    }
}

export function layoutBuilding(rng, { W, H, basements, uppers, lift, corridorStyle }) {
  const nFloors = basements + 1 + uppers;
  const ground = basements;
  const fx = MARGIN;
  const fy = MARGIN;
  const fw = W - 2 * MARGIN;
  const fh = H - 2 * MARGIN;
  const corrY = fy + Math.floor(fh / 2) - 1;
  const hasSpur = corridorStyle === 'tee';
  const corrX = fx + Math.floor(fw / 2) - 1;

  const floors = [];
  const rooms = [];
  const doors = [];
  const north = [fy + 1, corrY - 2];
  const south = [corrY + 3, fy + fh - 2];

  // Stair core: a fixed segment of the north band, same on every storey.
  const stairX = fx + 1 + rng.int(4, 8);
  const stairSeg = [stairX, stairX + 3];
  const liftSeg = lift ? [stairX + 5, stairX + 6] : null;
  const stairTiles = [
    [stairX + 1, corrY - 3],
    [stairX + 2, corrY - 3],
    [stairX + 1, corrY - 4],
    [stairX + 2, corrY - 4],
  ];
  const liftTiles = liftSeg
    ? [
        [liftSeg[0], corrY - 2],
        [liftSeg[1], corrY - 2],
        [liftSeg[0], corrY - 3],
        [liftSeg[1], corrY - 3],
      ]
    : [];

  for (let fi = 0; fi < nFloors; fi++) {
    const floor = createFloor(W, H, fi - ground, fi === ground);
    floors.push(floor);
    // Solid footprint, then carve.
    carveRect(floor, W, fx, fy, fx + fw - 1, fy + fh - 1, TILE.WALL, -1);

    const corridor = addRoom(rooms, fi, 'corridor', fx + 1, corrY, fw - 2, 2, { band: 'core' });
    carveRect(floor, W, fx + 1, corrY, fx + fw - 2, corrY + 1, TILE.FLOOR, corridor.id);
    if (hasSpur) carveRect(floor, W, corrX, north[0], corrX + 1, corrY - 1, TILE.FLOOR, corridor.id);

    const stairs = addRoom(rooms, fi, 'stairs', stairSeg[0], north[0], 4, north[1] - north[0] + 1, {
      band: 'north',
      front: true,
    });
    carveRect(floor, W, stairSeg[0], north[0], stairSeg[1], north[1], TILE.FLOOR, stairs.id);
    for (const [x, y] of stairTiles) floor.tiles[idx(W, x, y)] = TILE.STAIRS;
    doors.push(makeDoor(doors, fi, stairX + 3, corrY - 1, stairs.id, corridor.id));

    if (liftSeg) {
      const lr = addRoom(rooms, fi, 'lift', liftSeg[0], corrY - 3, 2, 2, { band: 'north', front: true });
      carveRect(floor, W, liftSeg[0], corrY - 3, liftSeg[1], corrY - 2, TILE.LIFT, lr.id);
      // Lift opens straight onto the corridor through a door.
      doors.push(makeDoor(doors, fi, liftSeg[0], corrY - 1, lr.id, corridor.id));
    }

    // North band ranges, skipping the stair core, lift and the corridor spur.
    const blocked = [[stairSeg[0] - 1, stairSeg[1] + 1]];
    if (liftSeg) blocked.push([liftSeg[0] - 1, liftSeg[1] + 1]);
    if (hasSpur) blocked.push([corrX - 1, corrX + 2]);
    const northRanges = freeRanges(fx + 1, fx + fw - 2, blocked);
    const southRanges = [[fx + 1, fx + fw - 2]];
    const centerX = fx + fw / 2;

    for (const [band, [y0, y1], ranges] of [
      ['north', north, northRanges],
      ['south', south, southRanges],
    ]) {
      for (const [a, b] of ranges) {
        if (b - a + 1 < MIN_ROOM) continue;
        for (const [x0, x1] of partition(rng, a, b)) {
          const depth = y1 - y0 + 1;
          const isLobbySlot = fi === ground && band === 'south' && x0 <= centerX && x1 >= centerX;
          const split = depth >= SPLIT_DEPTH && !isLobbySlot && rng.chance(0.55);
          if (!split) {
            const r = addRoom(rooms, fi, null, x0, y0, x1 - x0 + 1, depth, { band, front: true });
            carveRect(floor, W, x0, y0, x1, y1, TILE.FLOOR, r.id);
            doors.push(corridorDoor(rng, doors, fi, r, band, corrY, corridor.id));
            continue;
          }
          const frontDepth = Math.floor(depth / 2);
          let fy0, fy1, by0, by1, wallY;
          if (band === 'north') {
            fy1 = y1;
            fy0 = y1 - frontDepth + 1;
            wallY = fy0 - 1;
            by0 = y0;
            by1 = wallY - 1;
          } else {
            fy0 = y0;
            fy1 = y0 + frontDepth - 1;
            wallY = fy1 + 1;
            by0 = wallY + 1;
            by1 = y1;
          }
          const fr = addRoom(rooms, fi, null, x0, fy0, x1 - x0 + 1, fy1 - fy0 + 1, { band, front: true });
          carveRect(floor, W, x0, fy0, x1, fy1, TILE.FLOOR, fr.id);
          doors.push(corridorDoor(rng, doors, fi, fr, band, corrY, corridor.id));
          const br = addRoom(rooms, fi, null, x0, by0, x1 - x0 + 1, by1 - by0 + 1, {
            band,
            front: false,
            parent: fr.id,
          });
          carveRect(floor, W, x0, by0, x1, by1, TILE.FLOOR, br.id);
          doors.push(makeDoor(doors, fi, rng.int(x0 + 1, x1 - 1), wallY, fr.id, br.id));
        }
      }
    }
    addSideDoors(rng, floor, W, rooms, doors, fi);
  }

  return {
    floors,
    rooms,
    doors,
    ground,
    footprint: { x: fx, y: fy, w: fw, h: fh },
    corrY,
    corrX: hasSpur ? corrX : null,
    stairTiles,
    liftTiles,
  };
}

function freeRanges(a, b, blocked) {
  const sorted = blocked.slice().sort((p, q) => p[0] - q[0]);
  const out = [];
  let x = a;
  for (const [s, e] of sorted) {
    if (s > x) out.push([x, Math.min(b, s - 1)]);
    x = Math.max(x, e + 1);
  }
  if (x <= b) out.push([x, b]);
  return out;
}

export function addRoom(rooms, f, kind, x, y, w, h, extra = {}) {
  const r = { id: rooms.length, f, kind, x, y, w, h, band: null, front: false, parent: null, ...extra };
  rooms.push(r);
  return r;
}

export function makeDoor(doors, f, x, y, a, b, extra = {}) {
  return {
    id: doors.length,
    f,
    x,
    y,
    rooms: [a, b],
    lock: { type: 'none', level: 0 },
    open: false,
    normallyClosed: true,
    exterior: false,
    ...extra,
  };
}

function corridorDoor(rng, doors, f, room, band, corrY, corridorId) {
  const y = band === 'north' ? corrY - 1 : corrY + 2;
  const x = rng.int(room.x + 1, room.x + room.w - 2);
  return makeDoor(doors, f, x, y, room.id, corridorId);
}

// Occasional doors between horizontally adjacent rooms create loops, which give the
// player more than one way through a floor.
function addSideDoors(rng, floor, W, rooms, doors, f) {
  const onFloor = rooms.filter((r) => r.f === f && r.kind === null);
  for (const a of onFloor) {
    for (const b of onFloor) {
      if (a.id >= b.id || a.band !== b.band || a.x + a.w + 1 !== b.x) continue;
      const y0 = Math.max(a.y, b.y) + 1;
      const y1 = Math.min(a.y + a.h, b.y + b.h) - 2;
      if (y1 < y0 || !rng.chance(0.3)) continue;
      const x = a.x + a.w;
      const y = rng.int(y0, y1);
      if (floor.tiles[idx(W, x, y)] !== TILE.WALL) continue;
      doors.push(makeDoor(doors, f, x, y, a.id, b.id));
    }
  }
}

// Doors become door tiles once the layout is final.
export function stampDoors(floors, W, doors) {
  for (const d of doors) floors[d.f].tiles[idx(W, d.x, d.y)] = TILE.DOOR;
}

export function roomContains(r, x, y) {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

export function roomCenter(r) {
  return { x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) };
}

// The walkable floor tile in a room closest to its centre.
export function freeTileIn(B, r) {
  const c = roomCenter(r);
  const fl = B.floors[r.f];
  let best = null;
  let bestD = Infinity;
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) {
      const t = fl.tiles[y * B.W + x];
      if (t !== TILE.FLOOR && t !== TILE.STAIRS && t !== TILE.LIFT) continue;
      const d = Math.abs(x - c.x) + Math.abs(y - c.y);
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  return best;
}

// Which exterior sides a room touches.
export function exteriorSides(r, fp) {
  const s = [];
  if (r.y === fp.y + 1) s.push('north');
  if (r.y + r.h === fp.y + fp.h - 1) s.push('south');
  if (r.x === fp.x + 1) s.push('west');
  if (r.x + r.w === fp.x + fp.w - 1) s.push('east');
  return s;
}
