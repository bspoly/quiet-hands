// Seeded RNG. sfc32 seeded through a string hash. Every random draw in the sim comes from
// one of these streams, and subsystems fork named child streams so they stay independent.

export function hashString(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

function seedState(seed) {
  const s = String(seed);
  return [hashString(s + ':a'), hashString(s + ':b'), hashString(s + ':c'), hashString(s + ':d')];
}

export function createRng(seed) {
  const st = seedState(seed);
  const rng = {
    seed: String(seed),
    state: st,
    next() {
      let [a, b, c, d] = st;
      a >>>= 0;
      b >>>= 0;
      c >>>= 0;
      d >>>= 0;
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      st[0] = a;
      st[1] = b;
      st[2] = c;
      st[3] = d;
      return (t >>> 0) / 4294967296;
    },
    range(lo, hi) {
      return lo + (hi - lo) * rng.next();
    },
    int(lo, hi) {
      return lo + Math.floor(rng.next() * (hi - lo + 1));
    },
    chance(p) {
      return rng.next() < p;
    },
    pick(arr) {
      return arr[Math.floor(rng.next() * arr.length)];
    },
    weighted(items, weightOf) {
      let total = 0;
      for (const it of items) total += weightOf(it);
      let r = rng.next() * total;
      for (const it of items) {
        r -= weightOf(it);
        if (r <= 0) return it;
      }
      return items[items.length - 1];
    },
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    },
    fork(label) {
      return createRng(rng.seed + '/' + label);
    },
  };
  // Warm up so similar seeds diverge immediately.
  for (let i = 0; i < 12; i++) rng.next();
  return rng;
}

// Daily seed: the same for everyone on the same UTC date.
export function dailySeed(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `daily-${y}${m}${d}`;
}
