// A threat map: how often each tile is watched while the building runs with nobody breaking
// in. Routes through low-threat tiles leave the executor's caution far less work to do.
import { World } from '../sim/world.js';
import { sightStrength } from '../perception/vision.js';

const SAMPLE_EVERY = 2;
const SAMPLE_SECONDS = 150;

function stamp(world, map, viewer, f) {
  const { grid, tun } = world;
  const fl = grid.floors[f];
  const layer = grid.W * grid.H;
  const r = Math.ceil(viewer.range);
  const probe = { x: 0, y: 0, low: true, moveFactor: tun.sneakVisibility };
  const x0 = Math.max(0, Math.floor(viewer.x - r));
  const x1 = Math.min(grid.W - 1, Math.floor(viewer.x + r));
  const y0 = Math.max(0, Math.floor(viewer.y - r));
  const y1 = Math.min(grid.H - 1, Math.floor(viewer.y + r));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      probe.x = x + 0.5;
      probe.y = y + 0.5;
      if (sightStrength(fl, grid.W, viewer, probe, tun).seen) map[f * layer + y * grid.W + x] += 1;
    }
  }
}

export function buildThreatMap(B) {
  const world = new World(B, { variation: 'threat' });
  const n = B.W * B.H * B.floors.length;
  const map = new Float32Array(n);
  const samples = Math.floor(SAMPLE_SECONDS / SAMPLE_EVERY);
  const ticks = Math.round(SAMPLE_EVERY / world.dt);
  for (let s = 0; s < samples; s++) {
    for (let t = 0; t < ticks; t++) world.step();
    for (const g of world.guards) {
      if (g.disabled) continue;
      g.view.x = g.x;
      g.view.y = g.y;
      g.view.dir = g.dir;
      stamp(world, map, g.view, g.f);
    }
    for (const cam of world.cameras) {
      cam.view.dir = cam.dirNow;
      stamp(world, map, cam.view, cam.f);
    }
  }
  for (let i = 0; i < n; i++) map[i] /= samples;
  return map;
}
