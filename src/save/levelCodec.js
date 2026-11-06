// Custom levels as shareable text. A building is mostly plain JSON; the floors' typed arrays
// are run-length encoded. decodeLevel never trusts its input: it checks every field and then
// runs the same structural validator the generator uses.
import { validateBuilding } from '../buildings/validate.js';
import { TILE } from '../buildings/tiles.js';

const CODEC_VERSION = 1;
const MAX_SIDE = 200;
const MAX_FLOORS = 12;
const TILE_MAX = Object.keys(TILE).length - 1;
const LISTS = [
  'rooms',
  'doors',
  'windows',
  'vents',
  'entries',
  'loot',
  'containers',
  'guards',
  'cameras',
  'sensors',
  'panels',
  'civilians',
  'keys',
];

function rle(arr) {
  const out = [];
  let i = 0;
  while (i < arr.length) {
    let j = i + 1;
    while (j < arr.length && arr[j] === arr[i]) j++;
    out.push(arr[i], j - i);
    i = j;
  }
  return out;
}

function unrle(pairs, n, Type) {
  const out = new Type(n);
  if (!Array.isArray(pairs)) throw new Error('bad floor data');
  let at = 0;
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    const v = pairs[i];
    const c = pairs[i + 1];
    if (!Number.isFinite(v) || !Number.isInteger(c) || c < 0 || at + c > n) throw new Error('bad floor data');
    out.fill(v, at, at + c);
    at += c;
  }
  if (at !== n) throw new Error('floor data has the wrong size');
  return out;
}

export function encodeLevel(B, meta = {}) {
  const doc = {
    v: CODEC_VERSION,
    meta,
    W: B.W,
    H: B.H,
    ground: B.ground,
    type: B.type,
    difficulty: B.difficulty,
    modifiers: B.modifiers,
    seed: B.seed,
    footprint: B.footprint,
    corrY: B.corrY,
    stairTiles: B.stairTiles,
    liftTiles: B.liftTiles,
    schedule: B.schedule,
    securityRoom: B.securityRoom,
    exitZone: B.exitZone,
    grounds: B.grounds,
    placedTarget: B.placedTarget,
  };
  for (const k of LISTS) doc[k] = B[k];
  doc.floors = B.floors.map((f) => ({
    z: f.z,
    tiles: rle(f.tiles),
    room: rle(f.room),
    light: rle(Array.from(f.light, (v) => Math.round(v * 100))),
    surface: rle(f.surface),
  }));
  return JSON.stringify(doc);
}

export function decodeLevel(text) {
  let d;
  try {
    d = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'That is not a level code.' };
  }
  try {
    if (!d || d.v !== CODEC_VERSION) throw new Error('unknown level version');
    if (
      !Number.isInteger(d.W) ||
      !Number.isInteger(d.H) ||
      d.W < 8 ||
      d.H < 8 ||
      d.W > MAX_SIDE ||
      d.H > MAX_SIDE
    )
      throw new Error('impossible size');
    if (!Array.isArray(d.floors) || d.floors.length < 1 || d.floors.length > MAX_FLOORS)
      throw new Error('bad floors');
    if (!Number.isInteger(d.ground) || d.ground < 0 || d.ground >= d.floors.length)
      throw new Error('bad ground floor');
    for (const k of LISTS) if (!Array.isArray(d[k])) throw new Error(`missing ${k}`);
    const n = d.W * d.H;
    const floors = d.floors.map((f) => {
      const tiles = unrle(f.tiles, n, Uint8Array);
      for (const t of tiles) if (t > TILE_MAX) throw new Error('bad tile');
      const light = Float32Array.from(unrle(f.light, n, Uint8Array), (v) => Math.min(1, v / 100));
      return {
        z: f.z | 0,
        tiles,
        room: unrle(f.room, n, Int16Array),
        light,
        surface: unrle(f.surface, n, Uint8Array),
      };
    });
    const B = { ...d, floors, missing: [] };
    delete B.v;
    checkBounds(B);
    const errors = validateBuilding(B);
    if (errors.length) throw new Error(errors[0]);
    return { ok: true, B, meta: d.meta ?? {} };
  } catch (e) {
    return { ok: false, reason: `Level code rejected: ${e.message}` };
  }
}

// Everything placed must be on the map, so nothing later indexes out of range.
function checkBounds(B) {
  const inMap = (o) =>
    Number.isInteger(o.f) &&
    o.f >= 0 &&
    o.f < B.floors.length &&
    Number.isInteger(o.x) &&
    Number.isInteger(o.y) &&
    o.x >= 0 &&
    o.y >= 0 &&
    o.x < B.W &&
    o.y < B.H;
  for (const k of ['doors', 'windows', 'containers', 'loot', 'cameras', 'panels', 'guards', 'civilians']) {
    for (const o of B[k]) if (!inMap(o)) throw new Error(`${k} out of bounds`);
  }
  for (const g of B.guards) {
    if (!Array.isArray(g.route) || !g.route.length || !g.route.every(inMap))
      throw new Error('bad guard route');
  }
  if (!B.exitZone || !inMap(B.exitZone)) throw new Error('bad exit zone');
  for (const e of B.entries) {
    if (!inMap(e) || !e.out || !Number.isInteger(e.out.x) || !Number.isInteger(e.out.y))
      throw new Error('bad entry');
  }
}
