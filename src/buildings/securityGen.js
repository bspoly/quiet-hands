// Places guards, cameras, sensors, alarm panels and civilians. Density comes from the
// difficulty tier and modifiers. The solver later checks that a clean approach still
// exists, and thins this security out if it does not.
import { TILE, idx, DIRS4 } from './tiles.js';
import { freeTileIn } from './layout.js';
import { CIVILIAN_TYPES } from '../data/guardTypes.js';

const NON_ROUTE = new Set(['stairs', 'lift', 'corridor']);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function walkableCount(B) {
  let n = 0;
  for (const fl of B.floors) {
    for (let i = 0; i < fl.tiles.length; i++) if (fl.room[i] >= 0 && fl.tiles[i] === TILE.FLOOR) n++;
  }
  return n;
}

// Rooms a guard can walk into on routine patrol: nothing behind a biometric lock.
function patrolRooms(B, f) {
  const biometric = new Set();
  for (const d of B.doors) if (d.lock.type === 'biometric') d.rooms.forEach((r) => biometric.add(r));
  return B.rooms.filter(
    (r) =>
      r.f === f &&
      !NON_ROUTE.has(r.kind) &&
      !biometric.has(r.id) &&
      r.kind !== 'security' &&
      freeTileIn(B, r),
  );
}

function roomWaypoint(rng, B, r) {
  const t = freeTileIn(B, r);
  return { f: r.f, x: t.x, y: t.y, pause: rng.range(3, 8), room: r.id };
}

function corridorWaypoints(rng, B, f) {
  const c = B.rooms.find((r) => r.f === f && r.kind === 'corridor');
  if (!c) return [];
  return [
    { f, x: c.x + 1, y: c.y, pause: rng.range(1.5, 4), room: c.id },
    { f, x: c.x + c.w - 2, y: c.y + 1, pause: rng.range(1.5, 4), room: c.id },
  ];
}

// A circuit along the north rooms and back along the south rooms reads as a real beat and
// leaves gaps a player can learn.
export function makeRoute(rng, B, f, stops) {
  const pool = rng.shuffle(patrolRooms(B, f)).slice(0, stops);
  const north = pool.filter((r) => r.band !== 'south').sort((a, b) => a.x - b.x);
  const south = pool.filter((r) => r.band === 'south').sort((a, b) => b.x - a.x);
  const ends = corridorWaypoints(rng, B, f);
  const route = [];
  if (ends[0]) route.push(ends[0]);
  for (const r of north) route.push(roomWaypoint(rng, B, r));
  if (ends[1]) route.push(ends[1]);
  for (const r of south) route.push(roomWaypoint(rng, B, r));
  return route;
}

function wallFloorTile(rng, B, r) {
  const fl = B.floors[r.f];
  const cands = [];
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (fl.tiles[idx(B.W, x, y)] !== TILE.FLOOR) continue;
      if (DIRS4.some(([dx, dy]) => fl.tiles[idx(B.W, x + dx, y + dy)] === TILE.WALL)) cands.push({ x, y });
    }
  }
  return cands.length ? rng.pick(cands) : freeTileIn(B, r);
}

export function placeGuards(rng, B, template, diff, fx, guardDensity) {
  const guards = [];
  const area = walkableCount(B);
  const want = Math.round(
    (area / 400) * template.guards.perArea * diff.guardScale * fx.guardScale * guardDensity,
  );
  const add = (spec) => {
    const first = spec.route[0];
    guards.push({ id: guards.length, f: first.f, x: first.x, y: first.y, breakAt: null, ...spec });
  };

  // The security room is always watched. This guard is the camera monitor and dispatcher.
  const secRoom = B.rooms[B.securityRoom];
  if (secRoom) {
    const t = freeTileIn(B, secRoom);
    add({
      type: 'private',
      post: true,
      monitor: true,
      route: [{ f: secRoom.f, x: t.x, y: t.y, pause: 9999, room: secRoom.id }],
    });
  }

  const floors = B.floors.map((_, i) => i).filter((f) => patrolRooms(B, f).length > 0);
  const total = clamp(want, 1, 80);
  for (let k = 0; k < total; k++) {
    const f = floors[k % floors.length];
    const type = rng.pick(template.guards.types);
    const route = makeRoute(rng, B, f, rng.int(2, 5));
    if (route.length < 2) continue;
    add({ type, post: false, route, breakAt: rng.range(120, 800) });
  }

  if (template.dogs && diff.id >= 1) {
    const fp = B.footprint;
    const g = B.ground;
    const route = [
      [fp.x - 2, fp.y - 2],
      [fp.x + fp.w + 1, fp.y - 2],
      [fp.x + fp.w + 1, fp.y + fp.h + 1],
      [fp.x - 2, fp.y + fp.h + 1],
    ].map(([x, y]) => ({ f: g, x, y, pause: rng.range(1, 3), room: -1 }));
    add({ type: 'dog', post: false, route });
  }
  return guards;
}

export function placeCameras(rng, B, diff, extraTarget = 0) {
  const cams = [];
  const add = (f, x, y, dir, sweep, room) =>
    cams.push({
      id: cams.length,
      f,
      x,
      y,
      dir,
      sweep,
      period: rng.range(8, 14),
      phase: rng.range(0, Math.PI * 2),
      state: 'on',
      room,
    });

  const corridors = B.rooms.filter((r) => r.kind === 'corridor');
  for (const c of corridors) {
    const slots = rng.shuffle([
      [c.x, c.y, 0],
      [c.x + c.w - 1, c.y + 1, Math.PI],
      [c.x + Math.floor(c.w / 2), c.y, Math.PI / 2],
    ]);
    const n = clamp(Math.round(rng.int(1, 2) * diff.cameraScale), 0, slots.length);
    for (let i = 0; i < n; i++) add(c.f, slots[i][0], slots[i][1], slots[i][2], rng.range(0.3, 0.9), c.id);
  }
  for (const r of B.rooms) {
    if (NON_ROUTE.has(r.kind) || r.kind === 'security') continue;
    const wantCam =
      r.target || r.kind === 'lobby'
        ? diff.id >= 1
        : (r.kind === 'server' || r.kind === 'deposit') && rng.chance(0.5 * diff.cameraScale);
    if (!wantCam) continue;
    const count = r.target ? 1 + extraTarget : 1;
    const corners = rng.shuffle([
      [r.x, r.y],
      [r.x + r.w - 1, r.y],
      [r.x, r.y + r.h - 1],
      [r.x + r.w - 1, r.y + r.h - 1],
    ]);
    let placed = 0;
    for (const [x, y] of corners) {
      if (placed >= count) break;
      if (B.floors[r.f].tiles[idx(B.W, x, y)] !== TILE.FLOOR) continue;
      const dir = Math.atan2(r.y + r.h / 2 - y - 0.5, r.x + r.w / 2 - x - 0.5);
      add(r.f, x, y, dir, rng.chance(0.5) ? rng.range(0.4, 1) : 0, r.id);
      placed++;
    }
  }
  return cams;
}

export function placeSensors(rng, B, diff) {
  const sensors = [];
  const target = B.rooms.find((r) => r.target);
  if (!target || diff.sensors <= 0) return sensors;
  const fl = B.floors[target.f];
  const free = [];
  const nearContainer = (x, y) =>
    B.containers.some((c) => c.f === target.f && Math.abs(c.x - x) + Math.abs(c.y - y) <= 1);
  for (let y = target.y; y < target.y + target.h; y++)
    for (let x = target.x; x < target.x + target.w; x++) {
      if (fl.tiles[idx(B.W, x, y)] === TILE.FLOOR && !nearContainer(x, y)) free.push([x, y]);
    }
  const silent = () => diff.id >= 2 && rng.chance(0.5);
  const kinds = rng.shuffle(['motion', 'plate', 'laser']).slice(0, diff.sensors);
  for (const kind of kinds) {
    const base = { id: sensors.length, f: target.f, room: target.id, armed: true, silent: silent() };
    if (kind === 'motion') {
      sensors.push({
        ...base,
        kind,
        x: target.x + Math.floor(target.w / 2),
        y: target.y + Math.floor(target.h / 2),
        radius: 3,
      });
    } else if (kind === 'plate') {
      const cells = rng.shuffle(free.slice()).slice(0, Math.min(3, Math.floor(free.length / 5)));
      if (cells.length) sensors.push({ ...base, kind, cells });
    } else if (target.h >= 4) {
      // A cycling laser row: pass by timing, or disable it at the panel.
      const y = target.y + Math.floor(target.h / 2);
      const cells = [];
      for (let x = target.x; x < target.x + target.w; x++)
        if (fl.tiles[idx(B.W, x, y)] === TILE.FLOOR) cells.push([x, y]);
      if (cells.length)
        sensors.push({
          ...base,
          kind,
          cells,
          on: rng.range(3, 5),
          off: rng.range(2.5, 4),
          phase: rng.range(0, 5),
        });
    }
  }
  sensors.forEach((s, i) => (s.id = i));
  return sensors;
}

export function placePanels(rng, B) {
  const panels = [];
  const add = (kind, r, level) => {
    const t = wallFloorTile(rng, B, r);
    if (t) panels.push({ id: panels.length, kind, f: r.f, x: t.x, y: t.y, room: r.id, level, used: false });
  };
  const sec = B.rooms[B.securityRoom];
  if (sec) {
    add('cameraHub', sec, 1);
    add('alarm', sec, 2);
  }
  // A second alarm panel outside the security room keeps quiet, non-confrontational
  // approaches open.
  const remote = rng.shuffle(
    B.rooms.filter((r) => ['server', 'comms', 'utility', 'carEngine'].includes(r.kind)),
  );
  if (remote[0]) add('alarm', remote[0], 3);
  const breaker = B.rooms.find((r) => r.kind === 'utility' || r.kind === 'carEngine');
  if (breaker) add('breaker', breaker, 1);
  return panels;
}

export function placeCivilians(rng, B, template, fx) {
  const civs = [];
  if (fx.noCivilians || !template.civilians.kinds.length) return civs;
  const [lo, hi] = template.civilians.count;
  const count = rng.int(lo, hi);
  for (let i = 0; i < count; i++) {
    const type = rng.pick(template.civilians.kinds);
    const def = CIVILIAN_TYPES[type];
    const home = civilianHome(rng, B, def, type);
    if (!home) continue;
    const t = freeTileIn(B, home);
    if (!t) continue;
    const wander = def.wanders
      ? rng
          .shuffle(
            B.rooms.filter(
              (r) => r.f === home.f && !NON_ROUTE.has(r.kind) && freeTileIn(B, r) && openable(B, r),
            ),
          )
          .slice(0, 3)
      : [];
    civs.push({
      id: civs.length,
      type,
      f: home.f,
      x: t.x,
      y: t.y,
      home: home.id,
      wander: wander.map((r) => r.id),
    });
  }
  return civs;
}

function openable(B, r) {
  return !B.doors.some((d) => d.rooms.includes(r.id) && d.lock.type === 'biometric');
}

function civilianHome(rng, B, def, type) {
  const prefer = {
    gambler: ['gaming', 'lounge'],
    dealer: ['gaming'],
    passenger: ['carPassenger', 'carDining'],
    conductor: ['carPassenger', 'carDining'],
    janitor: ['utility', 'storage', 'staff'],
    scientist: ['lab', 'office'],
    curator: ['restoration', 'gallery'],
    butler: ['kitchen', 'living'],
    diplomat: ['office', 'guest'],
  }[type] || ['office'];
  const rooms = B.rooms.filter((r) => prefer.includes(r.kind) && openable(B, r));
  return rooms.length ? rng.pick(rooms) : null;
}
