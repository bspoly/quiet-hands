import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { generateBuilding } from '../src/buildings/generator.js';
import { validateBuilding } from '../src/buildings/validate.js';
import { BUILDING_TYPE_IDS } from '../src/data/buildingTypes.js';
import { MODIFIER_IDS } from '../src/data/modifiers.js';
import { reachableRooms, fullCaps, noCaps, lockMethod } from '../src/buildings/graph.js';
import { TILE, idx, WALKABLE } from '../src/buildings/tiles.js';

const digest = (B) => {
  let h = 0;
  for (const fl of B.floors) for (const v of fl.tiles) h = (Math.imul(h, 31) + v) | 0;
  return [
    h,
    B.rooms.length,
    B.doors.length,
    B.guards.length,
    B.cameras.length,
    B.loot.map((l) => l.value).join(),
  ].join('|');
};

for (const type of BUILDING_TYPE_IDS) {
  test(`${type}: generates valid buildings across seeds and difficulties`, () => {
    for (let difficulty = 0; difficulty < 4; difficulty++) {
      for (let s = 0; s < 6; s++) {
        const B = generateBuilding({ seed: `t${s}`, type, difficulty });
        assert.deepEqual(validateBuilding(B), []);
        assert.ok(
          B.loot.some((l) => l.target),
          'has target loot',
        );
        assert.ok(B.guards.length >= 1, 'has guards');
      }
    }
  });
}

test('generation is deterministic per seed', () => {
  for (const type of BUILDING_TYPE_IDS) {
    assert.equal(
      digest(generateBuilding({ seed: 'same', type })),
      digest(generateBuilding({ seed: 'same', type })),
    );
  }
  assert.notEqual(digest(generateBuilding({ seed: 'a' })), digest(generateBuilding({ seed: 'b' })));
});

test('property: random seed, type and modifiers always validate', () => {
  fc.assert(
    fc.property(
      fc.string({ minLength: 1, maxLength: 12 }),
      fc.constantFrom(...BUILDING_TYPE_IDS),
      fc.integer({ min: 0, max: 3 }),
      fc.subarray(MODIFIER_IDS),
      (seed, type, difficulty, modifiers) => {
        const B = generateBuilding({ seed, type, difficulty, modifiers });
        assert.deepEqual(validateBuilding(B), []);
      },
    ),
    { numRuns: 60 },
  );
});

test('stairs line up across floors', () => {
  const B = generateBuilding({ seed: 'stairs', type: 'bank' });
  assert.ok(B.floors.length >= 3);
  for (const [x, y] of B.stairTiles) {
    for (const fl of B.floors) assert.equal(fl.tiles[idx(B.W, x, y)], TILE.STAIRS);
  }
});

test('multi-storey types really have several floors, with a basement where promised', () => {
  const bank = generateBuilding({ seed: 'x', type: 'bank' });
  assert.ok(bank.ground === 1, 'bank has a basement below ground');
  assert.ok(bank.rooms.some((r) => r.kind === 'vault' && r.f === 0));
});

test('door logic: a locked door needs the right capability', () => {
  assert.equal(lockMethod({ type: 'none' }, noCaps()), 'open');
  assert.equal(lockMethod({ type: 'pin', level: 3 }, noCaps()), null);
  assert.equal(lockMethod({ type: 'pin', level: 3 }, { ...noCaps(), pick: 3 }), 'pick');
  assert.equal(lockMethod({ type: 'pin', level: 3 }, { ...noCaps(), pick: 2 }), null);
  assert.equal(
    lockMethod({ type: 'pin', level: 3, keyId: 'ring' }, { ...noCaps(), keys: new Set(['ring']) }),
    'key',
  );
  assert.equal(lockMethod({ type: 'keycard', level: 2 }, { ...noCaps(), keycard: 2 }), 'keycard');
  assert.equal(lockMethod({ type: 'keycard', level: 2 }, { ...noCaps(), hack: 3 }), 'hack');
  assert.equal(lockMethod({ type: 'biometric', level: 4 }, { ...noCaps(), pick: 5, keycard: 3 }), null);
  assert.equal(lockMethod({ type: 'biometric', level: 4 }, { ...noCaps(), hack: 4 }), 'hack');
  assert.equal(lockMethod({ type: 'biometric', level: 4 }, { ...noCaps(), thermite: true }), 'thermite');
});

test('with no capabilities a crew cannot reach the target room', () => {
  const B = generateBuilding({ seed: 'locks', type: 'bank', difficulty: 2 });
  const target = B.rooms.find((r) => r.target);
  assert.ok(!reachableRooms(B, noCaps()).has(target.id));
  assert.ok(reachableRooms(B, fullCaps()).has(target.id));
});

test('keys are never behind the doors they open', () => {
  for (let s = 0; s < 20; s++) {
    const B = generateBuilding({ seed: `k${s}`, type: 'lab', difficulty: 2 });
    for (const k of B.keys) {
      const caps = { ...fullCaps(), keys: new Set(), keycard: 0, hack: 0, thermite: false, drill: false };
      assert.ok(reachableRooms(B, caps, { closed: new Set(k.opens) }).has(k.room), `${k.id} seed ${s}`);
    }
  }
});

test('containers and guards start on sensible tiles', () => {
  const B = generateBuilding({ seed: 'dress', type: 'museum' });
  for (const g of B.guards) assert.ok(WALKABLE[B.floors[g.f].tiles[idx(B.W, g.x, g.y)]]);
  for (const k of B.keys) assert.ok(WALKABLE[B.floors[k.f].tiles[idx(B.W, k.x, k.y)]]);
  for (const c of B.containers) assert.ok(B.rooms[c.room].kind);
});

test('modifiers change the problem, not only the numbers', () => {
  const seed = 'mods';
  const reno = generateBuilding({ seed, type: 'bank', modifiers: ['renovation'] });
  assert.ok(
    reno.windows.some((w) => w.state === 'open'),
    'renovation opens a window',
  );
  assert.ok(reno.staleBlueprints);
  const outage = generateBuilding({ seed, type: 'bank', modifiers: ['powerOutage'] });
  assert.ok(outage.schedule.outage.at > 0);
  const holiday = generateBuilding({ seed, type: 'casino', modifiers: ['holiday'] });
  assert.equal(holiday.civilians.length, 0);
  const vip = generateBuilding({ seed, type: 'embassy', modifiers: ['vipVisit'] });
  assert.ok(vip.guards.some((g) => g.escort));
});
