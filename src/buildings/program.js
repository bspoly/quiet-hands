// Assigns room kinds to the carved rooms following the building type's program.
import { exteriorSides } from './layout.js';

const DEEP_KINDS = new Set([
  'vault',
  'prototype',
  'panic',
  'count',
  'deposit',
  'server',
  'study',
  'ambassador',
  'comms',
]);
const BIG_KINDS = new Set(['gaming', 'exhibit', 'warehouse', 'lobby', 'hall', 'gallery']);

function area(r) {
  return r.w * r.h;
}

// Score how well a room suits a kind. Higher is better; -Infinity forbids it.
function suitability(kind, r, fp, ground) {
  const sides = exteriorSides(r, fp);
  switch (kind) {
    case 'lobby':
    case 'hall':
      if (r.f !== ground || !sides.includes('south')) return -Infinity;
      return 100 - Math.abs(r.x + r.w / 2 - (fp.x + fp.w / 2));
    case 'dock':
    case 'garage':
      if (r.f !== ground || !sides.includes('north')) return -Infinity;
      return 50 + area(r) / 10;
    case 'security':
      return r.front ? 40 + (sides.length === 0 ? 10 : 0) : 10;
    case 'utility':
      return sides.length ? 30 : 5;
    default:
      break;
  }
  if (DEEP_KINDS.has(kind)) return (r.front ? 0 : 40) + (sides.length === 0 ? 15 : 0) + area(r) / 20;
  if (BIG_KINDS.has(kind)) return area(r);
  return 1;
}

export function assignRooms(rng, rooms, program, fp, ground, nFloors) {
  for (let fi = 0; fi < nFloors; fi++) {
    const storey = fi === ground ? 'ground' : fi < ground ? 'basement' : 'upper';
    const prog = program[storey] || { required: [], fill: ['office'] };
    const free = rooms.filter((r) => r.f === fi && r.kind === null);
    const required = prog.required.slice();
    // The top storey gets the upper program's required rooms; middle storeys only fill.
    if (storey === 'upper' && fi !== nFloors - 1) required.length = 0;
    for (const kind of required) {
      let best = null;
      let bestScore = -Infinity;
      for (const r of free) {
        if (r.kind !== null) continue;
        const s = suitability(kind, r, fp, ground) + rng.next();
        if (s > bestScore) {
          bestScore = s;
          best = r;
        }
      }
      if (best && bestScore > -Infinity) best.kind = kind;
    }
    const fill = prog.fill.length ? prog.fill : ['storage'];
    for (const r of free) {
      if (r.kind !== null) continue;
      // Back rooms tend to be storage-like; front rooms take the fill program.
      r.kind = !r.front && rng.chance(0.35) ? rng.pick(['storage', 'archive', 'utility']) : rng.pick(fill);
    }
  }
}

// Make sure every required kind exists somewhere; returns the missing ones.
export function missingKinds(rooms, program, ground, nFloors) {
  const missing = [];
  const kinds = new Set(rooms.map((r) => r.kind));
  for (const storey of ['ground', 'upper', 'basement']) {
    const prog = program[storey];
    if (!prog) continue;
    if (storey === 'basement' && ground === 0) continue;
    if (storey === 'upper' && nFloors - 1 === ground) continue;
    for (const k of prog.required) if (!kinds.has(k)) missing.push(k);
  }
  return missing;
}
