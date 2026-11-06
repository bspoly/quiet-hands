// Shared fuzz pieces: arbitrary hostile plans, and the invariants every run must keep.
import fc from 'fast-check';
import { ACTIONS, STEP_KINDS, TRIGGER_KINDS, CONTINGENCY_EVENTS } from '../../src/planning/plan.js';
import { WALKABLE, TILE } from '../../src/buildings/tiles.js';

const junk = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.string({ maxLength: 8 }),
  fc.integer({ min: -1e6, max: 1e6 }),
  fc.double(),
  fc.boolean(),
  fc.constant({}),
  fc.constant([]),
);

const target = fc.oneof(
  fc.record({
    f: fc.integer({ min: -2, max: 6 }),
    x: fc.integer({ min: -5, max: 90 }),
    y: fc.integer({ min: -5, max: 60 }),
  }),
  fc.record({
    ref: fc.oneof(
      fc
        .constantFrom(
          'door',
          'guard',
          'camera',
          'loot',
          'panel',
          'container',
          'window',
          'key',
          'civ',
          'entry',
          'nope',
        )
        .chain((k) => fc.integer({ min: -2, max: 70 }).map((i) => `${k}:${i}`)),
      fc.string({ maxLength: 12 }),
    ),
  }),
  junk,
);

const trigger = fc.oneof(
  fc.record({
    kind: fc.constantFrom(...TRIGGER_KINDS, 'bogus'),
    value: fc.oneof(fc.integer({ min: -100, max: 2000 }), fc.string({ maxLength: 6 }), fc.double()),
    guard: fc.integer({ min: -2, max: 70 }),
    camera: fc.integer({ min: -2, max: 40 }),
    room: fc.integer({ min: -2, max: 90 }),
  }),
  junk,
);

export const stepArb = fc.record(
  {
    id: fc.oneof(fc.string({ maxLength: 6 }), junk),
    kind: fc.oneof(fc.constantFrom(...STEP_KINDS), fc.string({ maxLength: 5 })),
    action: fc.oneof(fc.constantFrom(...ACTIONS), fc.string({ maxLength: 5 })),
    target,
    mode: fc.oneof(fc.constantFrom('sneak', 'walk', 'run'), junk),
    cautious: fc.oneof(fc.boolean(), junk),
    autoOpen: fc.oneof(fc.boolean(), junk),
    trigger,
    seconds: fc.oneof(fc.double({ min: -100, max: 2000 }), junk),
    timeout: fc.oneof(fc.double({ min: -100, max: 2000 }), junk),
    signal: fc.oneof(fc.constantFrom('a', 'b'), junk),
    member: fc.oneof(fc.constantFrom('safecracker', 'hacker', 'nobody'), junk),
    entry: fc.oneof(fc.integer({ min: -3, max: 60 }), junk),
    onFail: fc.oneof(fc.constantFrom('abort', 'flee', 'nope'), junk),
  },
  { requiredKeys: ['kind'] },
);

export const laneArb = fc.record(
  {
    steps: fc.array(stepArb, { maxLength: 12 }),
    branches: fc.oneof(fc.record({ flee: fc.array(stepArb, { maxLength: 4 }) }), junk),
    contingencies: fc.oneof(
      fc.array(
        fc.record({
          on: fc.constantFrom(...CONTINGENCY_EVENTS, 'x'),
          branch: fc.constantFrom('flee', 'nope'),
        }),
        { maxLength: 3 },
      ),
      junk,
    ),
  },
  { requiredKeys: [] },
);

// The simulation invariants from CLAUDE.md. Returns a list of problems.
export function checkInvariants(world) {
  const out = [];
  const W = world.grid.W;
  const finite = (...v) => v.every(Number.isFinite);
  for (const g of world.guards) {
    if (!finite(g.x, g.y, g.dir, g.suspicion)) out.push(`guard ${g.id} not finite`);
    if (g.suspicion < 0 || g.suspicion > 100) out.push(`guard ${g.id} suspicion ${g.suspicion}`);
    const t = world.grid.floors[g.f]?.tiles[Math.floor(g.y) * W + Math.floor(g.x)];
    if (!g.transit && !g.hidden && !WALKABLE[t] && t !== TILE.DOOR)
      out.push(`guard ${g.id} inside tile ${t}`);
  }
  for (const c of world.crew) {
    if (!finite(c.x, c.y, c.stress)) out.push(`crew ${c.id} not finite`);
    if (c.stress < 0 || c.stress > 100) out.push(`crew ${c.id} stress ${c.stress}`);
    if (!world.grid.floors[c.f]) out.push(`crew ${c.id} on floor ${c.f}`);
    const t = world.grid.floors[c.f]?.tiles[Math.floor(c.y) * W + Math.floor(c.x)];
    if (!c.transit && t === TILE.WALL) out.push(`crew ${c.id} inside a wall`);
    for (const v of Object.values(c.tools)) if (v < 0) out.push(`crew ${c.id} negative tool count`);
  }
  const a = world.alert;
  if (a.level < 0 || a.level > 5) out.push(`alert level ${a.level}`);
  for (const clue of world.clues) if (!finite(clue.x, clue.y)) out.push('clue not finite');
  for (const g of world.guards) {
    if (g.body && !world.clues.includes(g.body))
      out.push(`guard ${g.id} has a body clue that is gone from the list`);
  }
  return out;
}
