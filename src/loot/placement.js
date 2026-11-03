// Places containers and loot items. The main score goes in the template's target room; the
// secondary loot gives a crew reasons to detour, at a price.
import { LOOT_KINDS } from '../data/loot.js';
import { TILE, idx, DIRS4 } from '../buildings/tiles.js';
import { tryPlace } from '../buildings/dressing.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function containerLock(rng, kind, lockBonus) {
  switch (kind) {
    case 'safe':
      return { type: 'safe', level: clamp(rng.int(2, 3) + lockBonus, 1, 5) };
    case 'vaultSafe':
      return { type: 'safe', level: clamp(rng.int(3, 4) + lockBonus, 1, 5) };
    case 'drawer':
      return { type: 'pin', level: 1 };
    case 'case':
      return { type: 'case', level: 1 };
    case 'server':
      return { type: 'hack', level: clamp(2 + lockBonus, 1, 5) };
    default:
      return { type: 'none', level: 0 };
  }
}

// Containers sit against a wall. Solid ones take the tile; paintings hang on the wall and
// beds hold a person, so neither blocks the floor tile.
const TILE_FOR = {
  safe: TILE.FURNITURE,
  vaultSafe: TILE.FURNITURE,
  server: TILE.FURNITURE,
  case: TILE.COVER,
  drawer: TILE.COVER,
  crate: TILE.COVER,
};

function wallTiles(B, r) {
  const W = B.W;
  const fl = B.floors[r.f];
  const out = [];
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (fl.tiles[idx(W, x, y)] !== TILE.FLOOR) continue;
      const nearWall = DIRS4.some(([dx, dy]) => fl.tiles[idx(W, x + dx, y + dy)] === TILE.WALL);
      if (nearWall) out.push([x, y]);
    }
  }
  return out;
}

function placeContainer(rng, B, r, kind, lockBonus, containers, used) {
  const spots = rng.shuffle(wallTiles(B, r)).filter(([x, y]) => !used.has(idx(B.W, x, y)));
  for (const [x, y] of spots) {
    const solid = TILE_FOR[kind];
    if (solid && !tryPlace(B, r, [[x, y]], solid)) continue;
    used.add(idx(B.W, x, y));
    const c = {
      id: containers.length,
      kind,
      f: r.f,
      x,
      y,
      room: r.id,
      lock: containerLock(rng, kind, lockBonus),
      open: false,
      // Exhibit cases and high-security wall mounts are wired to the alarm.
      alarmed: (kind === 'case' || kind === 'wall') && r.kind === 'exhibit',
    };
    containers.push(c);
    return c;
  }
  return null;
}

export function placeLoot(rng, B, template, lockBonus) {
  const containers = [];
  const loot = [];
  const used = new Set();
  const addLoot = (lootKind, container, room, target) => {
    const def = LOOT_KINDS[lootKind];
    loot.push({
      id: loot.length,
      kind: lootKind,
      label: def.label,
      value: Math.round(rng.range(def.value[0], def.value[1]) / 100) * 100,
      weight: def.weight,
      size: def.size,
      f: room.f,
      x: container.x,
      y: container.y,
      containerId: container.id,
      room: room.id,
      observable: def.observable,
      target,
      taken: false,
    });
  };

  const fill = (spec, target) => {
    const kinds = Array.isArray(spec.loot) ? spec.loot : [spec.loot];
    const roomsOfKind = B.rooms.filter((r) => r.kind === spec.room);
    if (!roomsOfKind.length) return 0;
    let placed = 0;
    const want = rng.int(spec.count[0], spec.count[1]);
    // The score is concentrated in one room; secondary loot may spread out.
    const pool = target ? [roomsOfKind.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a))] : roomsOfKind;
    if (target) pool[0].target = true;
    for (let i = 0; i < want; i++) {
      const r = target ? pool[0] : rng.pick(pool);
      const c = placeContainer(rng, B, r, spec.container, lockBonus, containers, used);
      if (!c) continue;
      addLoot(rng.pick(kinds), c, r, target);
      placed++;
    }
    return placed;
  };

  const placedTarget = fill(template.target, true);
  for (const s of template.secondary) fill(s, false);
  return { loot, containers, placedTarget };
}
