// Vision cones. Detection strength depends on angle (focus or periphery), distance, light
// and posture. Only a target inside the point-blank range is detected instantly.
import { lineOfSight, concealedByCover, castRay } from './los.js';

export function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

const lerp = (a, b, t) => a + (b - a) * t;

// viewer: { x, y, dir, range, focusFov, peripheralFov, torch }
// target: { x, y, low, moveFactor }. Returns the strength of the sighting, 0 if unseen.
export function sightStrength(fl, W, viewer, target, tun) {
  const dx = target.x - viewer.x;
  const dy = target.y - viewer.y;
  const dist = Math.hypot(dx, dy);
  const out = { seen: false, strength: 0, focused: false, instant: false, dist };

  const off = dist < 1e-6 ? 0 : angleDiff(Math.atan2(dy, dx), viewer.dir);
  const inFocus = off <= viewer.focusFov / 2;
  if (!inFocus && off > viewer.peripheralFov / 2) return out;

  const tileLight = fl.light[Math.floor(target.y) * W + Math.floor(target.x)] ?? 0;
  const torchLit = viewer.torch && inFocus && dist <= tun.torchRange;
  const light = torchLit ? Math.max(tileLight, tun.torchLight) : tileLight;
  const range = viewer.range * lerp(tun.darkRangeScale, 1, light);
  if (dist > range) return out;

  if (!lineOfSight(fl, W, viewer.x, viewer.y, target.x, target.y)) return out;
  if (target.low && concealedByCover(fl, W, viewer.x, viewer.y, target.x, target.y, tun.coverRadius))
    return out;

  out.seen = true;
  out.focused = inFocus;
  out.instant = dist <= tun.pointBlank;
  const angleFactor = inFocus ? 1 : tun.peripheralFactor;
  const distFactor = lerp(1, tun.farFactor, dist / range);
  const lightFactor = lerp(tun.darkLight, 1, light);
  out.strength = angleFactor * distFactor * lightFactor * (target.moveFactor ?? 1);
  return out;
}

// The polygon a viewer can see, for rendering and ghost previews. Rays are clipped by anything opaque.
export function visionPolygon(fl, W, H, x, y, dir, fov, range, rays = 24) {
  const pts = new Float32Array((rays + 2) * 2);
  pts[0] = x;
  pts[1] = y;
  for (let i = 0; i <= rays; i++) {
    const a = dir - fov / 2 + (fov * i) / rays;
    const d = castRay(fl, W, H, x, y, a, range);
    pts[2 + i * 2] = x + Math.cos(a) * d;
    pts[3 + i * 2] = y + Math.sin(a) * d;
  }
  return pts;
}
