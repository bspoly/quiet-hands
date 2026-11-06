// Room-level connectivity graph. Used by the generator to validate layouts and key
// placement, by tests, and by the solver to pick approaches. Edges carry the capability
// test needed to cross them.

export const OUTSIDE = -1;

// Capability object: what a crew (or a guard) can get through.
export function fullCaps() {
  return {
    pick: 5,
    keycard: 3,
    hack: 5,
    thermite: true,
    drill: true,
    cut: true,
    climb: true,
    crawl: true,
    keys: new Set(['*']),
  };
}

export function noCaps() {
  return {
    pick: 0,
    keycard: 0,
    hack: 0,
    thermite: false,
    drill: false,
    cut: false,
    climb: false,
    crawl: false,
    keys: new Set(),
  };
}

function hasKey(caps, keyId) {
  return keyId != null && (caps.keys.has('*') || caps.keys.has(keyId));
}

// Can these capabilities open this lock? Returns the method used, or null.
export function lockMethod(lock, caps) {
  if (!lock || lock.type === 'none') return 'open';
  const keyId = lock.keyId;
  switch (lock.type) {
    case 'pin':
      if (hasKey(caps, keyId)) return 'key';
      if (caps.pick >= lock.level) return 'pick';
      if (caps.drill) return 'drill';
      if (caps.thermite) return 'thermite';
      return null;
    case 'keycard':
      if (caps.keycard >= lock.level) return 'keycard';
      if (caps.hack >= lock.level + 1) return 'hack';
      if (caps.thermite) return 'thermite';
      return null;
    case 'biometric':
      if (caps.hack >= 4) return 'hack';
      if (caps.thermite) return 'thermite';
      return null;
    default:
      return null;
  }
}

export function buildRoomGraph(B) {
  const edges = [];
  const add = (a, b, kind, test, ref) => edges.push({ a, b, kind, test, ref });
  for (const d of B.doors) {
    const [a, b] = d.rooms;
    add(a, b === -1 ? OUTSIDE : b, 'door', (caps) => !!lockMethod(d.lock, caps), d.id);
  }
  // Stairwells and lifts link rooms of the same kind on adjacent (stairs) or all (lift) floors.
  const byKind = (k) => B.rooms.filter((r) => r.kind === k);
  const stairs = byKind('stairs');
  for (const s of stairs)
    for (const t of stairs) if (t.f === s.f + 1) add(s.id, t.id, 'stairs', () => true, null);
  const lifts = byKind('lift');
  for (const s of lifts) for (const t of lifts) if (t.f > s.f) add(s.id, t.id, 'lift', () => true, null);
  for (const v of B.vents)
    add(v.rooms[0], v.rooms[1] === -1 ? OUTSIDE : v.rooms[1], 'vent', (c) => c.crawl, v.id);
  for (const e of B.entries) {
    if (e.kind === 'window') {
      const w = B.windows[e.windowId];
      add(OUTSIDE, w.room, 'window', (c) => e.requires.every((r) => c[r]) || w.state === 'open', w.id);
    } else if (e.kind === 'roof' || e.kind === 'sewer') {
      const room = roomAt(B, e.f, e.x, e.y);
      const lock = e.hatch ? e.hatch.lock : null;
      add(OUTSIDE, room, e.kind, (c) => e.requires.every((r) => c[r]) && !!lockMethod(lock, c), e.id);
    }
  }
  return edges;
}

function roomAt(B, f, x, y) {
  return B.floors[f].room[y * B.W + x];
}

// Rooms reachable from outside with the given capabilities. Doors in `closed` are treated
// as impassable regardless of capabilities.
export function reachableRooms(
  B,
  caps,
  { closed = new Set(), edges = buildRoomGraph(B), guard = false } = {},
) {
  const adj = new Map();
  const push = (a, e) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push(e);
  };
  for (const e of edges) {
    if (guard && (e.kind === 'vent' || e.kind === 'window' || e.kind === 'roof' || e.kind === 'sewer'))
      continue;
    push(e.a, e);
    push(e.b, e);
  }
  const seen = new Set([OUTSIDE]);
  const queue = [OUTSIDE];
  while (queue.length) {
    const r = queue.shift();
    for (const e of adj.get(r) || []) {
      if (e.kind === 'door' && closed.has(e.ref)) continue;
      if (!e.test(caps)) continue;
      const o = e.a === r ? e.b : e.a;
      if (!seen.has(o)) {
        seen.add(o);
        queue.push(o);
      }
    }
  }
  return seen;
}
