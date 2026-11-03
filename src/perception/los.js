// Line of sight on the tile grid. Walks the supercover line between two points. Traversal
// always starts from the lexicographically smaller endpoint, so the answer is exactly
// symmetric. A line through a tile corner tests both neighbours and either one blocks, so
// sight can never slip between two diagonal walls.
import { TILE } from '../buildings/tiles.js';

const CORNER_EPS = 1e-9;

// Calls visit(tileIndex) for each tile strictly between the endpoints' tiles, and for both
// neighbours at an exact corner. Stops and returns false if visit returns false.
export function walkLine(W, ax, ay, bx, by, visit) {
  if (ax > bx || (ax === bx && ay > by)) {
    [ax, ay, bx, by] = [bx, by, ax, ay];
  }
  let cx = Math.floor(ax);
  let cy = Math.floor(ay);
  const ex = Math.floor(bx);
  const ey = Math.floor(by);
  const dx = bx - ax;
  const dy = by - ay;
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const dtX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const dtY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tX = dx !== 0 ? ((stepX > 0 ? cx + 1 : cx) - ax) / dx : Infinity;
  let tY = dy !== 0 ? ((stepY > 0 ? cy + 1 : cy) - ay) / dy : Infinity;
  let guard = Math.abs(ex - cx) + Math.abs(ey - cy) + 2;

  while ((cx !== ex || cy !== ey) && guard-- > 0) {
    if (Math.abs(tX - tY) < CORNER_EPS) {
      if (cx + stepX !== ex || cy !== ey) {
        if (!visit(cy * W + cx + stepX)) return false;
      }
      if (cx !== ex || cy + stepY !== ey) {
        if (!visit((cy + stepY) * W + cx)) return false;
      }
      cx += stepX;
      cy += stepY;
      tX += dtX;
      tY += dtY;
    } else if (tX < tY) {
      cx += stepX;
      tX += dtX;
    } else {
      cy += stepY;
      tY += dtY;
    }
    if (cx === ex && cy === ey) break;
    if (!visit(cy * W + cx)) return false;
  }
  return true;
}

export function lineOfSight(fl, W, ax, ay, bx, by) {
  const opaque = fl.opaque;
  return walkLine(W, ax, ay, bx, by, (i) => opaque[i] === 0);
}

// Is a low target hidden by cover? Cover near the target and not near the viewer hides them.
export function concealedByCover(fl, W, vx, vy, tx, ty, radius) {
  const r2 = radius * radius;
  const tiles = fl.tiles;
  let hidden = false;
  walkLine(W, vx, vy, tx, ty, (i) => {
    if (tiles[i] !== TILE.COVER) return true;
    const x = (i % W) + 0.5;
    const y = Math.floor(i / W) + 0.5;
    const nearTarget = (x - tx) ** 2 + (y - ty) ** 2 <= r2;
    const nearViewer = (x - vx) ** 2 + (y - vy) ** 2 <= r2;
    if (nearTarget && !nearViewer) {
      hidden = true;
      return false;
    }
    return true;
  });
  return hidden;
}

// Distance a ray travels before hitting something opaque, capped at maxDist.
export function castRay(fl, W, H, x, y, angle, maxDist) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let cx = Math.floor(x);
  let cy = Math.floor(y);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const dtX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const dtY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tX = dx !== 0 ? ((stepX > 0 ? cx + 1 : cx) - x) / dx : Infinity;
  let tY = dy !== 0 ? ((stepY > 0 ? cy + 1 : cy) - y) / dy : Infinity;
  const opaque = fl.opaque;
  for (;;) {
    let t;
    if (tX < tY) {
      t = tX;
      cx += stepX;
      tX += dtX;
    } else {
      t = tY;
      cy += stepY;
      tY += dtY;
    }
    if (t >= maxDist) return maxDist;
    if (cx < 0 || cy < 0 || cx >= W || cy >= H) return t;
    if (opaque[cy * W + cx]) return t;
  }
}
