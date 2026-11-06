// Exterior features: entrance doors, windows, vents, the roof hatch and the sewer grate.
// Each produces an Entry the crew can start from. Entries link a street tile outside to a
// tile inside the building, with the capabilities needed to use them.
import { TILE, idx } from './tiles.js';
import { makeDoor, exteriorSides } from './layout.js';
import { ROOM_KINDS } from '../data/rooms.js';

const SIDE_OUT = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };

// Wall tile on a room's exterior side at offset t (0..len-1), plus the street tile beyond.
function sideTile(r, side, fp, t) {
  switch (side) {
    case 'north':
      return { x: r.x + t, y: fp.y };
    case 'south':
      return { x: r.x + t, y: fp.y + fp.h - 1 };
    case 'west':
      return { x: fp.x, y: r.y + t };
    default:
      return { x: fp.x + fp.w - 1, y: r.y + t };
  }
}

function sideLen(r, side) {
  return side === 'north' || side === 'south' ? r.w : r.h;
}

function outsideOf(x, y, side) {
  const [dx, dy] = SIDE_OUT[side];
  return { x: x + dx, y: y + dy };
}

export function addExterior(rng, L, opts) {
  const { floors, rooms, doors, ground, footprint: fp } = L;
  const W = opts.W;
  const entries = [];
  const windows = [];
  const vents = [];
  const groundRooms = rooms.filter((r) => r.f === ground);
  const corridorG = groundRooms.find((r) => r.kind === 'corridor');

  const addEntry = (e) => {
    e.id = entries.length;
    entries.push(e);
    return e;
  };

  // Front door into the lobby (or hall), or the corridor end if the program has neither.
  const lobby = groundRooms.find((r) => r.kind === 'lobby' || r.kind === 'hall' || r.kind === 'gaming');
  if (lobby && exteriorSides(lobby, fp).includes('south')) {
    const t = Math.floor(lobby.w / 2);
    const p = sideTile(lobby, 'south', fp, t);
    const d = makeDoor(doors, ground, p.x, p.y, lobby.id, -1, { exterior: true, role: 'front' });
    doors.push(d);
    addEntry({
      kind: 'front',
      f: ground,
      x: p.x,
      y: p.y - 1,
      out: outsideOf(p.x, p.y, 'south'),
      doorId: d.id,
      requires: [],
    });
  } else {
    const y = L.corrY;
    const d = makeDoor(doors, ground, fp.x, y, corridorG.id, -1, { exterior: true, role: 'front' });
    doors.push(d);
    addEntry({
      kind: 'front',
      f: ground,
      x: fp.x + 1,
      y,
      out: { x: fp.x - 1, y },
      doorId: d.id,
      requires: [],
    });
  }

  // Loading dock: the corridor spur if there is one, otherwise a north room.
  const dock = groundRooms.find((r) => r.kind === 'dock' || r.kind === 'garage');
  if (L.corrX !== null) {
    const d = makeDoor(doors, ground, L.corrX, fp.y, corridorG.id, -1, {
      exterior: true,
      role: 'loading',
      wide: true,
    });
    doors.push(d);
    addEntry({
      kind: 'loading',
      f: ground,
      x: L.corrX,
      y: fp.y + 1,
      out: { x: L.corrX, y: fp.y - 1 },
      doorId: d.id,
      requires: [],
    });
  } else if (dock && exteriorSides(dock, fp).includes('north')) {
    const p = sideTile(dock, 'north', fp, Math.floor(dock.w / 2));
    const d = makeDoor(doors, ground, p.x, p.y, dock.id, -1, { exterior: true, role: 'loading', wide: true });
    doors.push(d);
    addEntry({
      kind: 'loading',
      f: ground,
      x: p.x,
      y: p.y + 1,
      out: outsideOf(p.x, p.y, 'north'),
      doorId: d.id,
      requires: [],
    });
  }

  // Staff door at one end of the main corridor.
  {
    const east = rng.chance(0.5);
    const x = east ? fp.x + fp.w - 1 : fp.x;
    const y = L.corrY + 1;
    if (floors[ground].tiles[idx(W, x, y)] === TILE.WALL) {
      const d = makeDoor(doors, ground, x, y, corridorG.id, -1, { exterior: true, role: 'staff' });
      doors.push(d);
      addEntry({
        kind: 'staff',
        f: ground,
        x: east ? x - 1 : x + 1,
        y,
        out: { x: east ? x + 1 : x - 1, y },
        doorId: d.id,
        requires: [],
      });
    }
  }

  // Windows on exterior walls, every storey above the basement.
  for (const r of rooms) {
    if (r.f < ground || r.kind === 'stairs' || r.kind === 'lift' || r.kind === 'corridor') continue;
    // Secure rooms have no windows, so the score is never one pane of glass from the street.
    if ((ROOM_KINDS[r.kind]?.security ?? 0) >= 3) continue;
    if (r.kind === opts.targetRoom) continue;
    for (const side of exteriorSides(r, fp)) {
      const len = sideLen(r, side);
      const count = len >= 7 ? 2 : 1;
      const used = new Set();
      for (let k = 0; k < count; k++) {
        const t = rng.int(1, len - 2);
        if (used.has(t) || used.has(t - 1) || used.has(t + 1)) continue;
        used.add(t);
        const p = sideTile(r, side, fp, t);
        const fl = floors[r.f];
        if (fl.tiles[idx(W, p.x, p.y)] !== TILE.WALL) continue;
        fl.tiles[idx(W, p.x, p.y)] = TILE.WINDOW;
        const out = outsideOf(p.x, p.y, side);
        const inside = outsideOf(p.x, p.y, opposite(side));
        const barred = r.f === ground && opts.barGround;
        const w = {
          id: windows.length,
          f: r.f,
          x: p.x,
          y: p.y,
          room: r.id,
          side,
          barred,
          state: 'closed',
          out,
          inside,
        };
        windows.push(w);
        if (!barred) {
          const req = r.f === ground ? ['cut'] : ['cut', 'climb'];
          addEntry({ kind: 'window', f: r.f, x: inside.x, y: inside.y, out, windowId: w.id, requires: req });
        }
      }
    }
  }

  // Interior vents: a wall tile between a low-security room and a higher one, away from doors.
  for (const r of rooms) {
    if (r.kind !== 'utility' && r.kind !== 'storage') continue;
    for (const o of rooms) {
      if (o.f !== r.f || o.id === r.id || o.kind === 'corridor' || o.kind === 'stairs' || o.kind === 'lift')
        continue;
      const v = sharedWallTile(floors[r.f], W, r, o, doors, rng);
      if (!v) continue;
      floors[r.f].tiles[idx(W, v.x, v.y)] = TILE.VENT;
      vents.push({ id: vents.length, f: r.f, x: v.x, y: v.y, rooms: [r.id, o.id] });
      break;
    }
  }

  // Exterior vent into a ground-floor utility or storage room.
  const util = groundRooms.find(
    (r) => (r.kind === 'utility' || r.kind === 'storage') && exteriorSides(r, fp).length,
  );
  if (util) {
    const side = exteriorSides(util, fp)[0];
    const len = sideLen(util, side);
    for (let tries = 0; tries < 6; tries++) {
      const p = sideTile(util, side, fp, rng.int(1, len - 2));
      if (floors[ground].tiles[idx(W, p.x, p.y)] !== TILE.WALL) continue;
      floors[ground].tiles[idx(W, p.x, p.y)] = TILE.VENT;
      vents.push({ id: vents.length, f: ground, x: p.x, y: p.y, rooms: [util.id, -1], exterior: true });
      const inside = outsideOf(p.x, p.y, opposite(side));
      addEntry({
        kind: 'vent',
        f: ground,
        x: inside.x,
        y: inside.y,
        out: outsideOf(p.x, p.y, side),
        ventTile: p,
        requires: ['crawl'],
      });
      break;
    }
  }

  // Roof hatch into the top storey's corridor.
  const top = floors.length - 1;
  const corridorTop = rooms.find((r) => r.f === top && r.kind === 'corridor');
  if (corridorTop && top >= ground) {
    const hx = corridorTop.x + rng.int(Math.floor(corridorTop.w * 0.6), corridorTop.w - 3);
    const hy = L.corrY;
    addEntry({
      kind: 'roof',
      f: top,
      x: hx,
      y: hy,
      out: { x: fp.x + fp.w, y: hy },
      requires: top === ground ? ['climb'] : ['climb'],
      hatch: { x: hx, y: hy, lock: { type: 'pin', level: 2 } },
    });
  }

  // Sewer grate into a basement storage or utility room.
  if (ground > 0) {
    const low = rooms.find((r) => r.f === 0 && (r.kind === 'utility' || r.kind === 'storage'));
    if (low) {
      const gx = low.x + Math.floor(low.w / 2);
      const gy = low.y + Math.floor(low.h / 2);
      addEntry({
        kind: 'sewer',
        f: 0,
        x: gx,
        y: gy,
        out: { x: fp.x - 2, y: fp.y + fp.h + 1 },
        requires: ['crawl'],
      });
    }
  }

  return { entries, windows, vents };
}

function opposite(side) {
  return { north: 'south', south: 'north', east: 'west', west: 'east' }[side];
}

// A wall tile with floor of room a on one side and room b on the other, not next to a door.
function sharedWallTile(floor, W, a, b, doors, rng) {
  const cands = [];
  const inRoom = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  // Vertical shared wall.
  if (a.x + a.w + 1 === b.x || b.x + b.w + 1 === a.x) {
    const x = a.x + a.w + 1 === b.x ? a.x + a.w : b.x + b.w;
    for (let y = Math.max(a.y, b.y) + 1; y < Math.min(a.y + a.h, b.y + b.h) - 1; y++) {
      if (inRoom(a, x - 1, y) || inRoom(a, x + 1, y)) cands.push({ x, y });
    }
  }
  if (a.y + a.h + 1 === b.y || b.y + b.h + 1 === a.y) {
    const y = a.y + a.h + 1 === b.y ? a.y + a.h : b.y + b.h;
    for (let x = Math.max(a.x, b.x) + 1; x < Math.min(a.x + a.w, b.x + b.w) - 1; x++) cands.push({ x, y });
  }
  const ok = cands.filter(
    ({ x, y }) =>
      floor.tiles[idx(W, x, y)] === TILE.WALL &&
      !doors.some((d) => d.f === a.f && Math.abs(d.x - x) + Math.abs(d.y - y) <= 1),
  );
  return ok.length ? rng.pick(ok) : null;
}
