// Casing: gathering intel with uncertainty. Each source reveals part of the layout and the
// security, and costs days, money or heat. Intel can be stale or wrong: the player plans
// against what they believe, and the building does what it actually does.
import { createRng } from '../sim/rng.js';

export const INTEL_SOURCES = {
  street: {
    label: 'Walk the street',
    desc: 'See the outside of the building: doors, windows, grates, and any rooms visible from the pavement.',
    days: 1,
    money: 0,
    heat: 1,
  },
  windows: {
    label: 'Case the windows at night',
    desc: 'Watch from across the road. Reveals rooms with windows and the guards who pass them. What you see may not be the whole routine.',
    days: 1,
    money: 0,
    heat: 2,
  },
  blueprints: {
    label: 'Buy the blueprints',
    desc: 'The full layout of every floor, doors and vents included. Nothing about security, and they may be out of date.',
    days: 0,
    money: 2500,
    heat: 0,
  },
  bribe: {
    label: 'Bribe a member of staff',
    desc: 'One floor, its locks and its loot, straight from someone who works there. People misremember.',
    days: 1,
    money: 3000,
    heat: 2,
  },
  feeds: {
    label: 'Hack the camera feeds',
    desc: 'Every camera, and every patrol they can see. Needs a hacker on the crew.',
    days: 1,
    money: 0,
    heat: 3,
    needsRole: 'hacker',
  },
  inside: {
    label: 'Lean on an insider',
    desc: 'Shift changes, breaks, scheduled works, and the sensors around the score.',
    days: 1,
    money: 6000,
    heat: 3,
  },
  surveillance: {
    label: 'Run proper surveillance',
    desc: 'Two days watching one floor. Every patrol on that floor, timed. Costs time you may not have.',
    days: 2,
    money: 1000,
    heat: 2,
  },
};

export const INTEL_IDS = Object.keys(INTEL_SOURCES);

// Chance per item that what a source tells you is wrong.
const WRONG_CHANCE = {
  bribe: 0.25,
  windows: 0.2,
  blueprints: 0,
  feeds: 0.05,
  surveillance: 0.05,
  inside: 0.1,
  street: 0,
};

export function createIntel() {
  return {
    rooms: [],
    guards: {},
    cameras: [],
    sensors: [],
    locks: {},
    loot: [],
    schedule: false,
    exterior: false,
    used: {},
    wrongLocks: {},
    staleGuards: [],
    staleLayout: false,
    notes: [],
  };
}

// Everything known: used by sandbox and daily modes, and by tests.
export function fullIntel(B) {
  const intel = createIntel();
  intel.rooms = B.rooms.map((r) => r.id);
  for (const g of B.guards) intel.guards[g.id] = 2;
  intel.cameras = B.cameras.map((c) => c.id);
  intel.sensors = B.sensors.map((s) => s.id);
  for (const d of B.doors) intel.locks[d.id] = true;
  intel.loot = B.loot.map((l) => l.id);
  intel.schedule = true;
  intel.exterior = true;
  return intel;
}

const addAll = (list, items) => {
  for (const i of items) if (!list.includes(i)) list.push(i);
};

function guardsInRooms(B, roomIds) {
  const set = new Set(roomIds);
  return B.guards.filter((g) => g.route.some((w) => set.has(w.room)));
}

// Apply one intel source. Returns { ok, notes } or { ok: false, reason }.
export function gatherIntel(B, intel, sourceId, { seed = 'intel', crewRoles = [], floor = null } = {}) {
  const src = INTEL_SOURCES[sourceId];
  if (!src) return { ok: false, reason: 'Unknown source.' };
  if (src.needsRole && !crewRoles.includes(src.needsRole))
    return { ok: false, reason: `Needs a ${src.needsRole} on the crew.` };
  const count = (intel.used[sourceId] = (intel.used[sourceId] ?? 0) + 1);
  const rng = createRng(`${seed}/${sourceId}/${count}`);
  const wrong = () => rng.chance(WRONG_CHANCE[sourceId] ?? 0);
  const notes = [];
  const targetFloor = floor ?? B.ground;

  switch (sourceId) {
    case 'street': {
      intel.exterior = true;
      const seen = B.windows.filter((w) => w.f === B.ground && !w.barred).map((w) => w.room);
      const outer = B.doors.filter((d) => d.exterior);
      addAll(intel.rooms, seen);
      addAll(
        intel.rooms,
        outer.flatMap((d) => d.rooms.filter((r) => r >= 0)),
      );
      for (const d of outer) intel.locks[d.id] = true;
      notes.push(`Counted ${outer.length} ways in on foot and ${B.windows.length} windows.`);
      break;
    }
    case 'windows': {
      intel.exterior = true;
      const seen = [...new Set(B.windows.map((w) => w.room))];
      addAll(intel.rooms, seen);
      for (const g of guardsInRooms(B, seen)) {
        if (wrong()) {
          if (!intel.staleGuards.includes(g.id)) intel.staleGuards.push(g.id);
          notes.push(`The routine of guard ${g.id + 1} looked regular, but you only watched one night.`);
        }
        intel.guards[g.id] = Math.max(intel.guards[g.id] ?? 0, 1);
      }
      notes.push(`Watched ${seen.length} rooms through the glass.`);
      break;
    }
    case 'blueprints': {
      addAll(
        intel.rooms,
        B.rooms.map((r) => r.id),
      );
      if (B.staleBlueprints) {
        intel.staleLayout = true;
        notes.push('The blueprints predate the renovation. Some of this will be wrong.');
      } else notes.push('Full layout in hand. No security on these.');
      break;
    }
    case 'bribe': {
      const rooms = B.rooms.filter((r) => r.f === targetFloor).map((r) => r.id);
      addAll(intel.rooms, rooms);
      const set = new Set(rooms);
      for (const d of B.doors) {
        if (d.rooms.some((r) => set.has(r))) {
          intel.locks[d.id] = true;
          if (d.lock.type === 'pin' && wrong()) {
            intel.wrongLocks[d.id] = Math.max(1, d.lock.level - 1);
            notes.push('Your contact swears one of those locks is easier than it may be.');
          }
        }
      }
      addAll(
        intel.loot,
        B.loot.filter((l) => l.f === targetFloor).map((l) => l.id),
      );
      notes.push(`Floor ${B.floors[targetFloor].z} described in detail.`);
      break;
    }
    case 'feeds': {
      addAll(
        intel.cameras,
        B.cameras.map((c) => c.id),
      );
      const roomsSeen = [...new Set(B.cameras.map((c) => c.room))];
      addAll(intel.rooms, roomsSeen);
      for (const g of guardsInRooms(B, roomsSeen)) intel.guards[g.id] = Math.max(intel.guards[g.id] ?? 0, 2);
      notes.push(`Tapped ${B.cameras.length} cameras.`);
      break;
    }
    case 'inside': {
      intel.schedule = true;
      const target = B.rooms.find((r) => r.target);
      if (target) addAll(intel.rooms, [target.id]);
      addAll(
        intel.sensors,
        B.sensors.map((s) => s.id),
      );
      addAll(
        intel.loot,
        B.loot.filter((l) => l.target).map((l) => l.id),
      );
      const monitor = B.guards.find((g) => g.monitor);
      if (monitor) intel.guards[monitor.id] = 2;
      notes.push('You have the shift pattern, and the sensors around the score.');
      break;
    }
    case 'surveillance': {
      const rooms = B.rooms.filter((r) => r.f === targetFloor).map((r) => r.id);
      addAll(intel.rooms, rooms);
      for (const g of B.guards) if (g.route.some((w) => w.f === targetFloor)) intel.guards[g.id] = 2;
      notes.push(`Every patrol on floor ${B.floors[targetFloor].z} timed.`);
      break;
    }
    default:
      break;
  }
  intel.notes.push(...notes);
  return { ok: true, notes };
}

export function intelCoverage(B, intel) {
  // A category the target does not have says nothing about how well you know it.
  const parts = [
    [intel.rooms.length, B.rooms.length],
    [Object.values(intel.guards).filter((v) => v >= 2).length, B.guards.length],
    [intel.cameras.length, B.cameras.length],
    [intel.sensors.length, B.sensors.length],
  ]
    .filter(([, total]) => total > 0)
    .map(([known, total]) => known / total);
  return parts.reduce((a, b) => a + b, 0) / parts.length;
}

// How often the stress test assumes the plan's picture of the guards is wrong. Unknown
// guards count against you, so casing pays off in the numbers.
export function intelErrorRate(B, intel, base) {
  const unknown = 1 - Object.values(intel.guards).filter((v) => v >= 2).length / Math.max(1, B.guards.length);
  return Math.min(
    0.9,
    base + unknown * 0.5 + (intel.staleGuards.length / Math.max(1, B.guards.length)) * 0.5,
  );
}
