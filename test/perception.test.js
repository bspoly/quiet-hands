import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { TILE, OPAQUE } from '../src/buildings/tiles.js';
import { createGrid, setDoorOpen, addSmoke } from '../src/sim/grid.js';
import { lineOfSight, castRay, concealedByCover } from '../src/perception/los.js';
import { sightStrength, angleDiff, visionPolygon } from '../src/perception/vision.js';
import { createNoiseField, propagateNoise, noiseIntensity } from '../src/perception/hearing.js';
import { T } from '../src/data/tunables.js';
import { generateBuilding } from '../src/buildings/generator.js';

// Builds a one-floor grid from ASCII art. # wall, . floor, + closed door, c cover, w window.
function makeMap(rows, light = 1) {
  const H = rows.length;
  const W = rows[0].length;
  const tiles = new Uint8Array(W * H);
  const doors = [];
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const i = y * W + x;
      tiles[i] = {
        '#': TILE.WALL,
        '.': TILE.FLOOR,
        '+': TILE.DOOR,
        c: TILE.COVER,
        w: TILE.WINDOW,
        s: TILE.STAIRS,
      }[ch];
      if (ch === '+') doors.push({ id: doors.length, f: 0, x, y, open: false });
    });
  });
  const fl = {
    tiles,
    room: new Int16Array(W * H).fill(-1),
    light: new Float32Array(W * H).fill(light),
    surface: new Uint8Array(W * H),
  };
  return createGrid({ W, H, floors: [fl], doors });
}

const viewer = (x, y, dir, extra = {}) => ({
  x,
  y,
  dir,
  range: T.visionRange,
  focusFov: T.fovFocused,
  peripheralFov: T.fovPeripheral,
  torch: false,
  ...extra,
});

test('walls and closed doors block sight; open doors and windows do not', () => {
  const g = makeMap(['.....', '..#..', '.....']);
  const fl = g.floors[0];
  assert.equal(lineOfSight(fl, g.W, 0.5, 1.5, 4.5, 1.5), false);
  assert.equal(lineOfSight(fl, g.W, 0.5, 0.5, 4.5, 0.5), true);
  const d = makeMap(['..+..']);
  assert.equal(lineOfSight(d.floors[0], d.W, 0.5, 0.5, 4.5, 0.5), false);
  setDoorOpen(d, d.doors[0], true);
  assert.equal(lineOfSight(d.floors[0], d.W, 0.5, 0.5, 4.5, 0.5), true);
  const w = makeMap(['..w..']);
  assert.equal(lineOfSight(w.floors[0], w.W, 0.5, 0.5, 4.5, 0.5), true);
});

test('sight never slips through a diagonal wall corner', () => {
  const g = makeMap(['.#', '#.']);
  // Exactly through the shared corner.
  assert.equal(lineOfSight(g.floors[0], g.W, 0.5, 0.5, 1.5, 1.5), false);
  // One blocked neighbour is also enough at an exact corner.
  const h = makeMap(['.#', '..']);
  assert.equal(lineOfSight(h.floors[0], h.W, 0.5, 0.5, 1.5, 1.5), false);
});

test('property: line of sight is exactly symmetric', () => {
  const rows = ['..........', '..##...#..', '.......#..', '...#......', '...#..##..', '..........'];
  const g = makeMap(rows);
  const fl = g.floors[0];
  const px = fc.double({ min: 0, max: 9.999, noNaN: true });
  const py = fc.double({ min: 0, max: 5.999, noNaN: true });
  const centre = fc
    .tuple(fc.integer({ min: 0, max: 9 }), fc.integer({ min: 0, max: 5 }))
    .map(([x, y]) => [x + 0.5, y + 0.5]);
  const point = fc.oneof(fc.tuple(px, py), centre);
  fc.assert(
    fc.property(point, point, ([ax, ay], [bx, by]) => {
      assert.equal(lineOfSight(fl, g.W, ax, ay, bx, by), lineOfSight(fl, g.W, bx, by, ax, ay));
    }),
    { numRuns: 3000 },
  );
});

test('property: a line of sight never crosses a wall tile', () => {
  const g = makeMap(['..........', '....#.....', '....#.....', '....#.....', '....#.....', '....#.....']);
  const fl = g.floors[0];
  const px = fc.double({ min: 0, max: 3.9, noNaN: true });
  const py = fc.double({ min: 1, max: 5.99, noNaN: true });
  const qx = fc.double({ min: 5.1, max: 9.9, noNaN: true });
  fc.assert(
    fc.property(px, py, qx, py, (ax, ay, bx, by) => {
      const midY = ay + ((by - ay) * (4.5 - ax)) / (bx - ax);
      // The wall spans y 1..6 at x 4..5. If the line stays inside that span, it must be blocked.
      const y4 = ay + ((by - ay) * (4 - ax)) / (bx - ax);
      const y5 = ay + ((by - ay) * (5 - ax)) / (bx - ax);
      if (midY >= 1 && y4 >= 1 && y5 >= 1) assert.equal(lineOfSight(fl, g.W, ax, ay, bx, by), false);
    }),
    { numRuns: 2000 },
  );
});

test('cone edges: focus, periphery and behind', () => {
  const g = makeMap(['.........', '.........', '.........']);
  const fl = g.floors[0];
  const v = viewer(0.5, 1.5, 0);
  const ahead = sightStrength(fl, g.W, v, { x: 4.5, y: 1.5 }, T);
  assert.ok(ahead.seen && ahead.focused);
  const behind = sightStrength(fl, g.W, viewer(4.5, 1.5, 0), { x: 1.5, y: 1.5 }, T);
  assert.equal(behind.seen, false);
  const side = sightStrength(fl, g.W, viewer(4.5, 1.5, 0), { x: 5.5, y: 2.5 }, T);
  assert.ok(side.seen && !side.focused, 'in periphery');
  assert.ok(
    side.strength < sightStrength(fl, g.W, viewer(4.5, 1.5, Math.PI / 4), { x: 5.5, y: 2.5 }, T).strength,
  );
});

test('exact cone boundary angle is inclusive and just past it is out', () => {
  const g = makeMap(['.........................', '.........................', '.........................']);
  const fl = g.floors[0];
  const half = T.fovPeripheral / 2;
  const v = viewer(5.5, 1.5, 0, { range: 30 });
  const r = 1;
  const atEdge = { x: v.x + Math.cos(half - 1e-6) * r, y: v.y + Math.sin(half - 1e-6) * r };
  const past = { x: v.x + Math.cos(half + 1e-3) * r, y: v.y + Math.sin(half + 1e-3) * r };
  assert.equal(sightStrength(fl, g.W, v, atEdge, T).seen, true);
  assert.equal(sightStrength(fl, g.W, v, past, T).seen, false);
});

test('angleDiff wraps correctly', () => {
  assert.ok(Math.abs(angleDiff(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-9);
  assert.equal(angleDiff(1, 1), 0);
});

test('range: too far away is unseen; darkness shortens range and weakens detection', () => {
  const lit = makeMap(['.'.repeat(30)]);
  const dark = makeMap(['.'.repeat(30)], 0);
  const v = viewer(0.5, 0.5, 0);
  assert.equal(sightStrength(lit.floors[0], lit.W, v, { x: 20.5, y: 0.5 }, T).seen, false);
  assert.ok(sightStrength(lit.floors[0], lit.W, v, { x: 6.5, y: 0.5 }, T).seen);
  assert.equal(sightStrength(dark.floors[0], dark.W, v, { x: 6.5, y: 0.5 }, T).seen, false);
  const near = { x: 2.5, y: 0.5 };
  assert.ok(
    sightStrength(dark.floors[0], dark.W, v, near, T).strength <
      sightStrength(lit.floors[0], lit.W, v, near, T).strength,
  );
});

test('a torch lights a target in the focused cone at night', () => {
  const dark = makeMap(['.'.repeat(12)], 0);
  const t = { x: 4.5, y: 0.5 };
  const off = sightStrength(dark.floors[0], dark.W, viewer(0.5, 0.5, 0), t, T);
  const on = sightStrength(dark.floors[0], dark.W, viewer(0.5, 0.5, 0, { torch: true }), t, T);
  assert.ok(on.seen && on.strength > (off.seen ? off.strength : 0));
});

test('instant detection only at point blank', () => {
  const g = makeMap(['.'.repeat(12)]);
  const v = viewer(0.5, 0.5, 0);
  assert.equal(sightStrength(g.floors[0], g.W, v, { x: 1.2, y: 0.5 }, T).instant, true);
  assert.equal(sightStrength(g.floors[0], g.W, v, { x: 3.5, y: 0.5 }, T).instant, false);
});

test('cover hides a low target but not a standing one, and not from a viewer next to the cover', () => {
  const g = makeMap(['..........', '.....c....', '..........']);
  const fl = g.floors[0];
  const v = viewer(1.5, 1.5, 0);
  const t = { x: 6.5, y: 1.5 };
  assert.equal(sightStrength(fl, g.W, v, { ...t, low: true }, T).seen, false);
  assert.equal(sightStrength(fl, g.W, v, { ...t, low: false }, T).seen, true);
  assert.equal(concealedByCover(fl, g.W, 4.5, 1.5, 6.5, 1.5, T.coverRadius), false);
});

test('smoke blocks sight until it clears, and restores closed doors correctly', () => {
  const g = makeMap(['.....']);
  const fl = g.floors[0];
  addSmoke(g, 0, [2], 1);
  assert.equal(lineOfSight(fl, g.W, 0.5, 0.5, 4.5, 0.5), false);
  addSmoke(g, 0, [2], 1);
  addSmoke(g, 0, [2], -1);
  assert.equal(lineOfSight(fl, g.W, 0.5, 0.5, 4.5, 0.5), false, 'overlapping clouds count');
  addSmoke(g, 0, [2], -1);
  assert.equal(lineOfSight(fl, g.W, 0.5, 0.5, 4.5, 0.5), true);
  const d = makeMap(['..+..']);
  addSmoke(d, 0, [2], 1);
  addSmoke(d, 0, [2], -1);
  assert.equal(d.floors[0].opaque[2], 1, 'closed door stays opaque');
  assert.equal(OPAQUE[TILE.FLOOR], 0);
});

test('castRay and vision polygon stop at walls', () => {
  const g = makeMap(['.....#....']);
  const d = castRay(g.floors[0], g.W, g.H, 0.5, 0.5, 0, 20);
  assert.ok(Math.abs(d - 4.5) < 1e-6);
  const poly = visionPolygon(g.floors[0], g.W, g.H, 0.5, 0.5, 0, 0.01, 20, 2);
  assert.ok(poly[2] <= 5.01);
});

test('noise: open space reaches its radius and no further', () => {
  const g = makeMap(['.'.repeat(31)]);
  const f = createNoiseField(g);
  propagateNoise(f, g, 0, 15, 0, 6, T);
  assert.ok(noiseIntensity(f, g, 0, 20.5, 0.5) > 0);
  assert.equal(noiseIntensity(f, g, 0, 22.5, 0.5), 0);
});

test('noise: walls and closed doors muffle more than open floor, open doors do not', () => {
  const open = makeMap(['.'.repeat(11)]);
  const wall = makeMap(['.....#.....']);
  const door = makeMap(['.....+.....']);
  const hear = (g) => {
    const f = createNoiseField(g);
    propagateNoise(f, g, 0, 0, 0, 12, T);
    return noiseIntensity(f, g, 0, 8.5, 0.5);
  };
  assert.ok(hear(open) > hear(door));
  assert.ok(hear(door) > hear(wall));
  const before = hear(door);
  setDoorOpen(door, door.doors[0], true);
  assert.ok(hear(door) > before);
  assert.equal(Math.round(hear(door) * 1000), Math.round(hear(open) * 1000));
});

test('noise is blocked entirely if the wall cost uses up the radius', () => {
  const g = makeMap(['.....#.....']);
  const f = createNoiseField(g);
  propagateNoise(f, g, 0, 4, 0, T.wallMuffle - 1, T);
  assert.equal(noiseIntensity(f, g, 0, 6.5, 0.5), 0);
});

test('noise travels between storeys through stairs far better than through a slab', () => {
  const rows = ['s........'];
  const a = makeMap(rows);
  const b = makeMap(rows);
  const g = { W: a.W, H: a.H, doors: [], floors: [a.floors[0], b.floors[0]] };
  const f = createNoiseField(g);
  propagateNoise(f, g, 0, 0, 0, 12, T);
  const viaStairs = noiseIntensity(f, g, 1, 0.5, 0.5);
  propagateNoise(f, g, 0, 8, 0, 12, T);
  const viaSlab = noiseIntensity(f, g, 1, 8.5, 0.5);
  assert.ok(viaStairs > viaSlab);
});

test('property: noise never reaches further than its radius in a real building', () => {
  const B = generateBuilding({ seed: 'noise', type: 'bank' });
  const g = createGrid(B);
  const field = createNoiseField(g);
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: B.W - 1 }),
      fc.integer({ min: 0, max: B.H - 1 }),
      fc.double({ min: 0.5, max: 25, noNaN: true }),
      (x, y, radius) => {
        const f = B.ground;
        propagateNoise(field, g, f, x, y, radius, T);
        for (let j = 0; j < B.H; j++) {
          for (let i = 0; i < B.W; i++) {
            if (noiseIntensity(field, g, f, i + 0.5, j + 0.5) > 0) {
              assert.ok(Math.hypot(i - x, j - y) <= radius + 1e-6);
            }
          }
        }
      },
    ),
    { numRuns: 60 },
  );
});

test('performance: 500k line of sight checks and 2000 noise floods on a large map run fast', () => {
  const B = generateBuilding({ seed: 'perf', type: 'casino', difficulty: 3 });
  const g = createGrid(B);
  const fl = g.floors[B.ground];
  let t0 = performance.now();
  let hits = 0;
  for (let i = 0; i < 500000; i++) {
    const ax = (i * 7) % B.W;
    const ay = (i * 13) % B.H;
    const bx = (i * 31) % B.W;
    const by = (i * 17) % B.H;
    if (lineOfSight(fl, g.W, ax + 0.5, ay + 0.5, bx + 0.5, by + 0.5)) hits++;
  }
  const losMs = performance.now() - t0;
  assert.ok(hits > 0);
  assert.ok(losMs < 2500, `LOS took ${losMs.toFixed(0)} ms`);
  const field = createNoiseField(g);
  t0 = performance.now();
  for (let i = 0; i < 2000; i++) propagateNoise(field, g, B.ground, (i * 7) % B.W, (i * 11) % B.H, 8, T);
  const noiseMs = performance.now() - t0;
  assert.ok(noiseMs < 2500, `noise took ${noiseMs.toFixed(0)} ms`);
});
