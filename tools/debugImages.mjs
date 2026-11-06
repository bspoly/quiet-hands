// Renders a debug PNG per seed with no dependencies: all floors side by side, with rooms,
// doors, vents, windows, containers, guards, routes and cameras marked.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { generateBuilding } from '../src/buildings/generator.js';
import { BUILDING_TYPE_IDS } from '../src/data/buildingTypes.js';
import { TILE, idx } from '../src/buildings/tiles.js';

const SCALE = 7;
const COLORS = {
  [TILE.OUTSIDE]: [22, 40, 60],
  [TILE.FLOOR]: [38, 74, 110],
  [TILE.WALL]: [214, 232, 246],
  [TILE.DOOR]: [250, 190, 70],
  [TILE.WINDOW]: [120, 220, 240],
  [TILE.STAIRS]: [150, 110, 220],
  [TILE.VENT]: [90, 200, 110],
  [TILE.COVER]: [70, 110, 150],
  [TILE.LIFT]: [190, 120, 220],
  [TILE.VOID]: [10, 16, 26],
  [TILE.ROOF]: [55, 60, 70],
  [TILE.FURNITURE]: [100, 130, 165],
};

function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

export function encodePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function renderBuilding(B) {
  const gap = 2;
  const totalW = (B.W + gap) * B.floors.length - gap;
  const w = totalW * SCALE;
  const h = B.H * SCALE;
  const rgb = Buffer.alloc(w * h * 3);
  const set = (px, py, c) => {
    if (px < 0 || py < 0 || px >= w || py >= h) return;
    const i = (py * w + px) * 3;
    rgb[i] = c[0];
    rgb[i + 1] = c[1];
    rgb[i + 2] = c[2];
  };
  const originX = (f) => f * (B.W + gap) * SCALE;
  const tile = (f, x, y, c, inset = 0) => {
    for (let j = inset; j < SCALE - inset; j++)
      for (let i = inset; i < SCALE - inset; i++) set(originX(f) + x * SCALE + i, y * SCALE + j, c);
  };
  const line = (f, x0, y0, x1, y1, c) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * SCALE;
    for (let s = 0; s <= steps; s += 1) {
      const t = steps ? s / steps : 0;
      set(
        originX(f) + Math.round((x0 + (x1 - x0) * t + 0.5) * SCALE),
        Math.round((y0 + (y1 - y0) * t + 0.5) * SCALE),
        c,
      );
    }
  };
  B.floors.forEach((fl, f) => {
    for (let y = 0; y < B.H; y++)
      for (let x = 0; x < B.W; x++) tile(f, x, y, COLORS[fl.tiles[idx(B.W, x, y)]]);
  });
  for (const g of B.guards) {
    for (let i = 0; i < g.route.length; i++) {
      const a = g.route[i];
      const b = g.route[(i + 1) % g.route.length];
      if (a.f === b.f) line(a.f, a.x, a.y, b.x, b.y, [120, 60, 60]);
    }
  }
  for (const r of B.rooms) if (r.target) line(r.f, r.x, r.y, r.x + r.w - 1, r.y, [255, 230, 90]);
  for (const c of B.containers) tile(c.f, c.x, c.y, [255, 215, 0], 1);
  for (const s of B.sensors) for (const [x, y] of s.cells || [[s.x, s.y]]) tile(s.f, x, y, [255, 80, 200], 2);
  for (const c of B.cameras) {
    tile(c.f, c.x, c.y, [255, 255, 255], 2);
    line(c.f, c.x, c.y, c.x + Math.cos(c.dir) * 3, c.y + Math.sin(c.dir) * 3, [255, 255, 255]);
  }
  for (const p of B.panels) tile(p.f, p.x, p.y, [60, 255, 180], 2);
  for (const g of B.guards) tile(g.f, g.x, g.y, g.type === 'dog' ? [255, 140, 40] : [255, 60, 60], 1);
  for (const c of B.civilians) tile(c.f, c.x, c.y, [90, 255, 90], 1);
  for (const e of B.entries) tile(e.f, e.x, e.y, [60, 160, 255], 2);
  const z = B.exitZone;
  for (let y = z.y; y < z.y + z.h; y++)
    for (let x = z.x; x < z.x + z.w; x++) tile(z.f, x, y, [40, 255, 255], 1);
  return encodePng(w, h, rgb);
}

if (process.argv[1].endsWith('debugImages.mjs')) {
  const dir = new URL('../debug-out/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  const seeds = process.argv[2] ? [process.argv[2]] : ['alpha', 'bravo'];
  for (const type of BUILDING_TYPE_IDS) {
    for (const seed of seeds) {
      const B = generateBuilding({ seed, type, difficulty: 1 });
      writeFileSync(new URL(`${type}-${seed}.png`, dir), renderBuilding(B));
    }
  }
  console.log(`Wrote ${BUILDING_TYPE_IDS.length * seeds.length} images to debug-out/`);
}
