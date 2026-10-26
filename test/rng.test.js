import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, hashString, dailySeed } from '../src/sim/rng.js';
import { TUNABLES, T, makeTunables } from '../src/data/tunables.js';

test('rng is deterministic per seed', () => {
  const a = createRng('seed-1');
  const b = createRng('seed-1');
  for (let i = 0; i < 100; i++) assert.equal(a.next(), b.next());
});

test('different seeds diverge', () => {
  const a = createRng('seed-1');
  const b = createRng('seed-2');
  let same = 0;
  for (let i = 0; i < 50; i++) if (a.next() === b.next()) same++;
  assert.ok(same < 2);
});

test('forked streams are independent of parent draws', () => {
  const a = createRng('x');
  const b = createRng('x');
  b.next();
  b.next();
  assert.equal(a.fork('guards').next(), b.fork('guards').next());
});

test('int stays inside bounds and values are in [0,1)', () => {
  const r = createRng(7);
  for (let i = 0; i < 2000; i++) {
    const v = r.int(-3, 5);
    assert.ok(v >= -3 && v <= 5 && Number.isInteger(v));
    const f = r.next();
    assert.ok(f >= 0 && f < 1);
  }
});

test('hashString is stable', () => {
  assert.equal(hashString('quiet'), hashString('quiet'));
  assert.notEqual(hashString('quiet'), hashString('hands'));
});

test('daily seed uses the UTC date', () => {
  assert.equal(dailySeed(new Date(Date.UTC(2026, 9, 26, 23, 0))), 'daily-20261026');
});

test('every tunable default lies inside its range and has an effect', () => {
  for (const [k, t] of Object.entries(TUNABLES)) {
    assert.ok(t.min <= t.value && t.value <= t.max, k);
    assert.ok(t.effect.length > 10, k);
    assert.equal(T[k], t.value);
  }
});

test('makeTunables clamps overrides and ignores junk', () => {
  const tun = makeTunables({ visionRange: 999, nope: 3, detectTime: NaN });
  assert.equal(tun.visionRange, TUNABLES.visionRange.max);
  assert.equal(tun.detectTime, T.detectTime);
  assert.equal(tun.nope, undefined);
});
