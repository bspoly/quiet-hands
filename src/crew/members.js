// Generates crew members: role stats with personal variation, a quirk or two, a past that
// matters in the sim, and a price.
import { ROLES, QUIRK_IDS, QUIRKS, HISTORIES, ROLE_IDS } from '../data/roles.js';
import { TOOLS } from '../data/tools.js';
import { FIRST_NAMES, NICKNAMES } from '../data/names.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function makeLoadout(toolIds) {
  const out = {};
  for (const id of toolIds) {
    const uses = TOOLS[id]?.uses;
    if (uses === undefined) continue;
    out[id] = (out[id] ?? 0) + (uses === Infinity ? 999 : uses);
  }
  return out;
}

export function generateMember(rng, role, id) {
  const def = ROLES[role] ?? ROLES[rng.pick(ROLE_IDS)];
  const stats = {};
  for (const [k, v] of Object.entries(def.base))
    stats[k] = clamp(v + (rng.chance(0.3) ? rng.pick([-1, 1]) : 0), 1, 5);
  const history = rng.pick(HISTORIES);
  let loyalty = rng.int(55, 85);
  for (const [k, v] of Object.entries(history.effect)) {
    if (k === 'loyalty') loyalty += v;
    else stats[k] = clamp(stats[k] + v, 1, 5);
  }
  const quirks = rng.shuffle(QUIRK_IDS.slice()).slice(0, rng.int(1, 2));
  const floor = quirks.reduce((m, q) => Math.max(m, QUIRKS[q].loyaltyFloor ?? 0), 0);
  loyalty = Math.max(loyalty, floor);
  const skill = Object.values(stats).reduce((a, b) => a + b, 0);
  const name = `${rng.pick(FIRST_NAMES)} "${rng.pick(NICKNAMES)}"`;
  return {
    id,
    name,
    role,
    stats,
    quirks,
    history: history.text,
    cost: Math.round((def.cost * (skill / 22)) / 100) * 100,
    cut: def.cut,
    loyalty: clamp(loyalty, 0, 100),
    trust: 50,
    stress: 0,
    injury: 0,
    fatigue: 0,
    jobs: 0,
    loadout: makeLoadout(def.loadout),
  };
}

// The stock crew: one of each named role with middling numbers, used by the solver and bots
// so that their results describe the level rather than a lucky member roll.
export function standardMember(role, id = role) {
  const def = ROLES[role];
  return {
    id,
    name: def.label,
    role,
    stats: { ...def.base },
    quirks: [],
    history: '',
    cost: def.cost,
    cut: def.cut,
    loyalty: 70,
    trust: 50,
    stress: 0,
    injury: 0,
    fatigue: 0,
    jobs: 0,
    loadout: makeLoadout(def.loadout),
  };
}

export function memberScale(member, field, kind) {
  let scale = 1;
  for (const q of member.quirks ?? []) {
    const d = QUIRKS[q];
    if (!d) continue;
    if (field === 'work') scale *= d.workScale?.[kind] ?? 1;
    else if (field in d) scale *= d[field];
  }
  return scale;
}
