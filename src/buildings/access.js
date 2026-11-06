// Locks and keys. Lock strength follows the security of the rooms a door protects. Keys
// are placed only where they can be reached without the doors they open.
import { ROOM_KINDS } from '../data/rooms.js';
import { reachableRooms, fullCaps, buildRoomGraph } from './graph.js';
import { roomCenter, freeTileIn } from './layout.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function roomSecurity(B, id) {
  if (id < 0) return 0;
  const k = B.rooms[id].kind;
  if (k === 'corridor' || k === 'stairs' || k === 'lift') return 0;
  return ROOM_KINDS[k]?.security ?? 1;
}

export function assignLocks(rng, B, lockBonus) {
  for (const d of B.doors) {
    if (d.exterior) {
      if (d.role === 'front') d.lock = { type: 'pin', level: clamp(2 + lockBonus, 1, 5) };
      else if (d.role === 'loading') d.lock = { type: 'keycard', level: clamp(1 + lockBonus, 1, 3) };
      else d.lock = { type: 'keycard', level: clamp(2 + lockBonus, 1, 3) };
      continue;
    }
    const sec = Math.max(roomSecurity(B, d.rooms[0]), roomSecurity(B, d.rooms[1]));
    const publicSpace = d.rooms.some((r) => r >= 0 && ROOM_KINDS[B.rooms[r].kind]?.public);
    if (sec === 0) d.lock = { type: 'none', level: 0 };
    else if (sec === 1)
      d.lock = rng.chance(0.45)
        ? { type: 'pin', level: clamp(1 + lockBonus, 1, 5) }
        : { type: 'none', level: 0 };
    else if (sec === 2) d.lock = { type: 'pin', level: clamp(rng.int(2, 3) + lockBonus, 1, 5) };
    else if (sec === 3)
      d.lock = rng.chance(0.65)
        ? { type: 'keycard', level: clamp(2 + Math.max(0, lockBonus), 1, 3) }
        : { type: 'pin', level: clamp(4 + lockBonus, 1, 5) };
    else d.lock = { type: 'biometric', level: 4 };
    if (publicSpace && sec <= 1) {
      d.open = true;
      d.normallyClosed = false;
    }
  }
}

// One janitor keyring opens low-level pin doors; one office keycard opens keycard level 2.
export function placeKeys(rng, B) {
  const keys = [];
  const edges = buildRoomGraph(B);
  const ringDoors = B.doors.filter((d) => d.lock.type === 'pin' && d.lock.level <= 2 && !d.exterior);
  if (ringDoors.length) {
    const key = { id: 'ring', label: 'Janitor keyring', kind: 'key', opens: ringDoors.map((d) => d.id) };
    for (const d of ringDoors) d.lock.keyId = key.id;
    if (placeKey(rng, B, key, edges, ['utility', 'storage', 'staff'])) keys.push(key);
    else for (const d of ringDoors) delete d.lock.keyId;
  }
  const cardDoors = B.doors.filter((d) => d.lock.type === 'keycard' && d.lock.level <= 2);
  if (cardDoors.length) {
    const key = {
      id: 'card2',
      label: 'Staff keycard',
      kind: 'keycard',
      level: 2,
      opens: cardDoors.map((d) => d.id),
    };
    if (placeKey(rng, B, key, edges, ['manager', 'office', 'staff', 'study'])) keys.push(key);
  }
  return keys;
}

function placeKey(rng, B, key, edges, preferKinds) {
  // Reachable without any door the key opens, with every other capability available.
  const caps = { ...fullCaps(), keys: new Set(), keycard: 0, hack: 0, thermite: false, drill: false };
  const closed = new Set(key.opens);
  const reach = reachableRooms(B, caps, { closed, edges });
  const cands = B.rooms.filter((r) => reach.has(r.id) && preferKinds.includes(r.kind));
  const pool = cands.length
    ? cands
    : B.rooms.filter(
        (r) => reach.has(r.id) && r.kind !== 'corridor' && r.kind !== 'stairs' && r.kind !== 'lift',
      );
  if (!pool.length) return false;
  const r = rng.pick(pool);
  const c = freeTileIn(B, r) || roomCenter(r);
  Object.assign(key, { f: r.f, x: c.x, y: c.y, room: r.id });
  return true;
}
