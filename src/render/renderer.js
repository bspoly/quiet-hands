// The blueprint renderer. A static layer per floor is cached to an offscreen canvas; light
// and fog are drawn from one-pixel-per-tile canvases scaled up with smoothing, which gives
// soft edges cheaply. Everything else is drawn per frame and culled to the viewport.
import { TILE, idx } from '../buildings/tiles.js';
import { ROOM_KINDS } from '../data/rooms.js';
import { PALETTES, coneColor } from './palette.js';
import { visionPolygon } from '../perception/vision.js';
import { lineOfSight } from '../perception/los.js';
import { cameraDirAt } from '../security/cameras.js';
import { laserOn } from '../security/sensors.js';

const TILE_PX = 22;
const LOD_FAR = 14;
const NOISE_LIFE = 1.1;
const CREW_VIEW = 11;
const FOG_TICKS = 4;
const FOG_UNKNOWN = 0.93;
const FOG_REMEMBERED = 0.28;

function offscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.palette = PALETTES.standard;
    this.cam = { x: 0, y: 0, zoom: 22 };
    this.floor = 0;
    this.B = null;
    this.layers = new Map();
    this.opts = { showCones: true, showNoise: true, showAllGuards: false, reducedMotion: false };
    this.noises = [];
    this.lastEventIdx = 0;
    this.time = 0;
  }

  setPalette(name) {
    this.palette = PALETTES[name] ?? PALETTES.standard;
    this.layers.clear();
  }

  setBuilding(B) {
    this.B = B;
    this.layers.clear();
    this.floor = B.ground;
    this.lightCanvas = offscreen(B.W, B.H);
    this.fogCanvas = offscreen(B.W, B.H);
    this.seen = B.floors.map(() => new Uint8Array(B.W * B.H));
    this.fogKey = null;
    this.lastEventIdx = 0;
    this.noises = [];
  }

  invalidate() {
    this.layers.clear();
    this.fogKey = null;
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.dpr = dpr;
  }

  // Fit the building into the canvas.
  frame() {
    if (!this.B) return;
    this.resize();
    const { W, H } = this.B;
    const cw = this.canvas.width / this.dpr;
    const ch = this.canvas.height / this.dpr;
    this.cam.zoom = Math.max(4, Math.min(cw / W, ch / H));
    this.cam.x = W / 2;
    this.cam.y = H / 2;
  }

  screenToTile(sx, sy) {
    const r = this.canvas.getBoundingClientRect();
    const px = sx - r.left - r.width / 2;
    const py = sy - r.top - r.height / 2;
    return { x: this.cam.x + px / this.cam.zoom, y: this.cam.y + py / this.cam.zoom };
  }

  zoomAt(sx, sy, factor) {
    const before = this.screenToTile(sx, sy);
    this.cam.zoom = Math.max(4, Math.min(64, this.cam.zoom * factor));
    const after = this.screenToTile(sx, sy);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
  }

  pan(dx, dy) {
    this.cam.x -= dx / this.cam.zoom;
    this.cam.y -= dy / this.cam.zoom;
  }

  focus(x, y, zoom, ease = 1) {
    this.cam.x += (x - this.cam.x) * ease;
    this.cam.y += (y - this.cam.y) * ease;
    if (zoom) this.cam.zoom += (zoom - this.cam.zoom) * ease;
  }

  floorLayer(f) {
    if (this.layers.has(f)) return this.layers.get(f);
    const B = this.B;
    const p = this.palette;
    const c = offscreen(B.W * TILE_PX, B.H * TILE_PX);
    const g = c.getContext('2d');
    const fl = B.floors[f];
    const W = B.W;
    const S = TILE_PX;
    for (let y = 0; y < B.H; y++) {
      for (let x = 0; x < W; x++) {
        const t = fl.tiles[idx(W, x, y)];
        g.fillStyle = tileFill(p, t, B.grounds);
        g.fillRect(x * S, y * S, S, S);
      }
    }
    g.strokeStyle = p.grid;
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= W; x++) {
      g.moveTo(x * S + 0.5, 0);
      g.lineTo(x * S + 0.5, B.H * S);
    }
    for (let y = 0; y <= B.H; y++) {
      g.moveTo(0, y * S + 0.5);
      g.lineTo(W * S, y * S + 0.5);
    }
    g.stroke();
    // Furniture and detail.
    for (let y = 0; y < B.H; y++) {
      for (let x = 0; x < W; x++) {
        const t = fl.tiles[idx(W, x, y)];
        const px = x * S;
        const py = y * S;
        if (t === TILE.COVER) {
          g.fillStyle = p.cover;
          g.fillRect(px + 3, py + 3, S - 6, S - 6);
        } else if (t === TILE.FURNITURE) {
          g.fillStyle = p.furniture;
          g.fillRect(px + 1, py + 1, S - 2, S - 2);
          g.strokeStyle = p.label;
          g.strokeRect(px + 1.5, py + 1.5, S - 3, S - 3);
        } else if (t === TILE.STAIRS) {
          g.strokeStyle = p.stairs;
          g.lineWidth = 2;
          for (let k = 3; k < S; k += 5) {
            g.beginPath();
            g.moveTo(px + 2, py + k);
            g.lineTo(px + S - 2, py + k);
            g.stroke();
          }
        } else if (t === TILE.LIFT) {
          g.strokeStyle = p.lift;
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(px + 3, py + 3);
          g.lineTo(px + S - 3, py + S - 3);
          g.moveTo(px + S - 3, py + 3);
          g.lineTo(px + 3, py + S - 3);
          g.stroke();
        } else if (t === TILE.VENT) {
          g.fillStyle = p.vent;
          for (let k = 2; k < S; k += 5) g.fillRect(px + 2, py + k, S - 4, 2);
        } else if (t === TILE.WINDOW) {
          g.fillStyle = p.window;
          g.fillRect(px + 2, py + S / 2 - 3, S - 4, 6);
          g.fillRect(px + S / 2 - 3, py + 2, 6, S - 4);
        }
      }
    }
    // Wall outlines, for the blueprint look.
    g.strokeStyle = p.wall;
    g.lineWidth = 2;
    g.beginPath();
    const isWall = (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= B.H) return false;
      const t = fl.tiles[idx(W, x, y)];
      return t === TILE.WALL || t === TILE.VENT || t === TILE.WINDOW || t === TILE.DOOR;
    };
    for (let y = 0; y < B.H; y++) {
      for (let x = 0; x < W; x++) {
        if (!isWall(x, y)) continue;
        const px = x * S;
        const py = y * S;
        if (!isWall(x, y - 1)) {
          g.moveTo(px, py);
          g.lineTo(px + S, py);
        }
        if (!isWall(x, y + 1)) {
          g.moveTo(px, py + S);
          g.lineTo(px + S, py + S);
        }
        if (!isWall(x - 1, y)) {
          g.moveTo(px, py);
          g.lineTo(px, py + S);
        }
        if (!isWall(x + 1, y)) {
          g.moveTo(px + S, py);
          g.lineTo(px + S, py + S);
        }
      }
    }
    g.stroke();
    // Room names.
    g.font = '600 11px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = p.label;
    for (const r of B.rooms) {
      if (r.f !== f || r.kind === 'corridor' || r.kind === 'stairs' || r.kind === 'lift' || r.w < 4) continue;
      g.fillText(ROOM_KINDS[r.kind]?.label ?? r.kind, (r.x + r.w / 2) * S, (r.y + 0.6) * S, r.w * S - 6);
    }
    this.layers.set(f, c);
    return c;
  }

  // Soft lighting from a tiny canvas, rebuilt only when lighting changes.
  drawLight(ctx, world, f) {
    const B = this.B;
    const light = world ? world.grid.floors[f].light : B.floors[f].light;
    const key = `${f}|${world?.powerOut ? 1 : 0}|${B.seed}`;
    if (this.lightKey !== key) {
      this.lightKey = key;
      const g = this.lightCanvas.getContext('2d');
      const img = g.createImageData(B.W, B.H);
      for (let i = 0; i < light.length; i++) img.data[i * 4 + 3] = Math.round((1 - light[i]) * 130);
      g.putImageData(img, 0, 0);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.lightCanvas, 0, 0, B.W, B.H);
  }

  // Fog of war. Unknown places are near black; somewhere known but out of sight is dimmed.
  drawFog(ctx, state, f) {
    const B = this.B;
    const { intel, world, live } = state;
    if (!intel && !live) return;
    const key = `${f}|${intel ? intel.rooms.length : 0}|${live && world ? Math.floor(world.tick / FOG_TICKS) : 0}`;
    if (this.fogKey !== key) {
      this.fogKey = key;
      const W = B.W;
      const known = this.knownTiles(f, intel);
      let visible = null;
      if (live && world) visible = this.crewVisible(world, f);
      const g = this.fogCanvas.getContext('2d');
      const img = g.createImageData(W, B.H);
      for (let i = 0; i < W * B.H; i++) {
        let a = FOG_UNKNOWN;
        if (visible && visible[i]) {
          this.seen[f][i] = 1;
          a = 0;
        } else if (known[i] || this.seen[f][i]) a = visible ? FOG_REMEMBERED : 0;
        img.data[i * 4] = 4;
        img.data[i * 4 + 1] = 9;
        img.data[i * 4 + 2] = 16;
        img.data[i * 4 + 3] = Math.round(a * 255);
      }
      g.putImageData(img, 0, 0);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCanvas, 0, 0, B.W, B.H);
  }

  knownTiles(f, intel) {
    const B = this.B;
    const W = B.W;
    const known = new Uint8Array(W * B.H);
    const fl = B.floors[f];
    if (!intel) return known.fill(1);
    for (let i = 0; i < known.length; i++)
      if (fl.tiles[i] === TILE.OUTSIDE || fl.tiles[i] === TILE.VOID) known[i] = 1;
    const fp = B.footprint;
    if (intel.exterior && f === B.ground) {
      for (let x = fp.x; x < fp.x + fp.w; x++) {
        known[idx(W, x, fp.y)] = 1;
        known[idx(W, x, fp.y + fp.h - 1)] = 1;
      }
      for (let y = fp.y; y < fp.y + fp.h; y++) {
        known[idx(W, fp.x, y)] = 1;
        known[idx(W, fp.x + fp.w - 1, y)] = 1;
      }
    }
    for (const id of intel.rooms) {
      const r = B.rooms[id];
      if (!r || r.f !== f) continue;
      for (let y = r.y - 1; y <= r.y + r.h; y++)
        for (let x = r.x - 1; x <= r.x + r.w; x++)
          if (x >= 0 && y >= 0 && x < W && y < B.H) known[idx(W, x, y)] = 1;
    }
    return known;
  }

  crewVisible(world, f) {
    const B = this.B;
    const W = B.W;
    const vis = new Uint8Array(W * B.H);
    const fl = world.grid.floors[f];
    for (const c of world.crew) {
      if (!c.active || c.f !== f) continue;
      const r = CREW_VIEW;
      const x0 = Math.max(0, Math.floor(c.x - r));
      const x1 = Math.min(W - 1, Math.floor(c.x + r));
      const y0 = Math.max(0, Math.floor(c.y - r));
      const y1 = Math.min(B.H - 1, Math.floor(c.y + r));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (vis[y * W + x]) continue;
          if (Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) > r) continue;
          if (lineOfSight(fl, W, c.x, c.y, x + 0.5, y + 0.5)) vis[y * W + x] = 1;
        }
      }
    }
    return vis;
  }

  guardVisible(state, g) {
    if (g.disabled?.kind === 'unknown') return false;
    if (this.opts.showAllGuards || state.reveal) return true;
    const known = state.intel ? (state.intel.guards[g.id] ?? 0) >= 2 : true;
    if (!state.live) return known;
    if (known) return true;
    const fl = state.world.grid.floors[g.f];
    return state.world.crew.some(
      (c) =>
        c.active &&
        c.f === g.f &&
        Math.hypot(c.x - g.x, c.y - g.y) <= CREW_VIEW &&
        lineOfSight(fl, state.world.grid.W, c.x, c.y, g.x, g.y),
    );
  }

  // Doors and containers show the lock the crew believes is there.
  drawDoors(ctx, doors, f, intel) {
    const p = this.palette;
    for (const d of doors) {
      if (d.f !== f) continue;
      const known = !intel || intel.locks[d.id];
      let color = p.doorClosed;
      const lockType = known ? d.lock.type : 'unknown';
      if (d.open || d.destroyed) color = p.doorOpen;
      else if (lockType === 'biometric' || lockType === 'keycard') color = p.doorSecure;
      else if (lockType === 'pin') color = p.doorLocked;
      ctx.fillStyle = color;
      const horiz =
        this.B.floors[f].tiles[idx(this.B.W, d.x - 1, d.y)] === TILE.WALL ||
        this.B.floors[f].tiles[idx(this.B.W, d.x + 1, d.y)] === TILE.WALL;
      if (d.open || d.destroyed) {
        ctx.globalAlpha = 0.5;
        if (horiz) ctx.fillRect(d.x + 0.02, d.y + 0.05, 0.14, 0.9);
        else ctx.fillRect(d.x + 0.05, d.y + 0.02, 0.9, 0.14);
        ctx.globalAlpha = 1;
      } else if (horiz) ctx.fillRect(d.x + 0.05, d.y + 0.34, 0.9, 0.32);
      else ctx.fillRect(d.x + 0.34, d.y + 0.05, 0.32, 0.9);
      if (
        known &&
        lockType !== 'none' &&
        this.cam.zoom >= LOD_FAR &&
        !(d.open || d.destroyed || d.unlocked)
      ) {
        ctx.fillStyle = '#04101c';
        ctx.font = '0.42px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(intel?.wrongLocks?.[d.id] ?? d.lock.level), d.x + 0.5, d.y + 0.52);
      }
    }
  }

  drawCone(ctx, grid, a, dir, fov, range, color, alpha, rays) {
    const fl = grid.floors[a.f];
    const poly = visionPolygon(fl, grid.W, grid.H, a.x, a.y, dir, fov, range, rays);
    ctx.beginPath();
    ctx.moveTo(poly[0], poly[1]);
    for (let i = 2; i < poly.length; i += 2) ctx.lineTo(poly[i], poly[i + 1]);
    ctx.closePath();
    const g = ctx.createRadialGradient(a.x, a.y, 0.2, a.x, a.y, range);
    g.addColorStop(0, withAlpha(color, alpha));
    g.addColorStop(1, withAlpha(color, alpha * 0.25));
    ctx.fillStyle = g;
    ctx.fill();
  }

  lerp(a, alpha) {
    if (a.px === undefined || a.pf !== a.f) return a;
    return { x: a.px + (a.x - a.px) * alpha, y: a.py + (a.y - a.py) * alpha };
  }

  collectNoises(world) {
    if (!world) return;
    if (this.lastEventIdx > world.events.length) this.lastEventIdx = 0;
    for (; this.lastEventIdx < world.events.length; this.lastEventIdx++) {
      const e = world.events[this.lastEventIdx];
      if (e.type === 'noise' && e.kind !== 'footstep')
        this.noises.push({ f: e.f, x: e.x + 0.5, y: e.y + 0.5, r: e.radius, t0: this.time, kind: e.kind });
      else if (e.type === 'noise' && this.opts.showNoise)
        this.noises.push({
          f: e.f,
          x: e.x + 0.5,
          y: e.y + 0.5,
          r: e.radius,
          t0: this.time,
          kind: e.kind,
          small: true,
        });
    }
    if (this.noises.length > 80) this.noises.splice(0, this.noises.length - 80);
  }

  // state: { world, intel, live, reveal, alpha, overlays: fn(ctx), selected, focusCrew }
  draw(state, nowSeconds) {
    if (!this.B) return;
    this.time = nowSeconds;
    this.resize();
    const { ctx, canvas, B, palette: p } = this;
    const dpr = this.dpr;
    const zoom = this.cam.zoom;
    const f = this.floor;
    const world = state.world ?? null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(
      dpr * zoom,
      0,
      0,
      dpr * zoom,
      canvas.width / 2 - this.cam.x * zoom * dpr,
      canvas.height / 2 - this.cam.y * zoom * dpr,
    );

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.floorLayer(f), 0, 0, B.W, B.H);
    this.drawLight(ctx, world, f);

    this.drawExitAndEntries(ctx, state, f);
    const rays = zoom < LOD_FAR ? 10 : 24;
    const doors = world ? world.doors : B.doors;
    this.drawDoors(ctx, doors, f, state.intel);
    this.drawProps(ctx, state, f);

    if (world) {
      const alpha = state.alpha ?? 1;
      if (this.opts.showCones) {
        this.drawCameraCones(ctx, state, f, rays);
        for (const g of world.guards) {
          if (g.f !== f || g.disabled || g.transit || !this.guardVisible(state, g)) continue;
          const pos = this.lerp(g, alpha);
          const a = { f: g.f, x: pos.x, y: pos.y };
          const color = coneColor(p, g.state);
          this.drawCone(ctx, world.grid, a, g.dir, g.view.peripheralFov, g.view.range, color, 0.1, rays);
          this.drawCone(
            ctx,
            world.grid,
            a,
            g.dir,
            g.view.focusFov,
            g.view.range,
            color,
            0.2,
            Math.ceil(rays / 2),
          );
        }
      }
      this.drawSmoke(ctx, world, f);
      this.collectNoises(world);
      this.drawNoises(ctx, f);
      this.drawCivilians(ctx, world, f, alpha);
      this.drawGuards(ctx, state, world, f, alpha);
    } else {
      this.drawStaticSecurity(ctx, state, f);
    }

    if (state.overlays) state.overlays(ctx, f);
    if (world) this.drawCrew(ctx, state, world, f, state.alpha ?? 1);
    this.drawFog(ctx, state, f);
    if (state.overlaysTop) state.overlaysTop(ctx, f);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  drawExitAndEntries(ctx, state, f) {
    const { B, palette: p } = this;
    const z = B.exitZone;
    if (z.f === f) {
      ctx.strokeStyle = p.exit;
      ctx.lineWidth = 0.08;
      ctx.setLineDash([0.25, 0.15]);
      ctx.strokeRect(z.x, z.y, z.w, z.h);
      ctx.setLineDash([]);
      ctx.fillStyle = withAlpha(p.exit, 0.14);
      ctx.fillRect(z.x, z.y, z.w, z.h);
      ctx.fillStyle = p.exit;
      ctx.font = '0.55px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(B.type === 'train' ? 'SPEEDER' : 'VAN', z.x + z.w / 2, z.y + z.h / 2);
    }
    if (!state.showEntries) return;
    for (const e of B.entries) {
      const onStreet = f === B.ground;
      if (!onStreet || e.kind === 'window') continue;
      ctx.fillStyle = withAlpha(p.entry, 0.9);
      ctx.beginPath();
      ctx.arc(e.out.x + 0.5, e.out.y + 0.5, 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawProps(ctx, state, f) {
    const { B, palette: p } = this;
    const world = state.world;
    const intel = state.intel;
    const lootKnown = (l) => !intel || intel.loot.includes(l.id) || intel.rooms.includes(l.room);
    const containers = world ? world.containers : B.containers;
    for (const c of containers) {
      if (c.f !== f) continue;
      if (intel && !intel.rooms.includes(c.room)) continue;
      ctx.strokeStyle = c.open ? p.doorOpen : p.loot;
      ctx.lineWidth = 0.07;
      ctx.strokeRect(c.x + 0.16, c.y + 0.16, 0.68, 0.68);
    }
    const loots = world ? world.loot : B.loot;
    for (const l of loots) {
      if (l.f !== f || l.taken || !lootKnown(l)) continue;
      ctx.fillStyle = p.loot;
      ctx.beginPath();
      const cx = l.x + 0.5;
      const cy = l.y + 0.5;
      const r = l.target ? 0.3 : 0.2;
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();
    }
    const keys = world ? world.keys : B.keys;
    for (const k of keys) {
      if (k.f !== f || k.taken || (intel && !intel.rooms.includes(k.room))) continue;
      ctx.fillStyle = p.key;
      ctx.fillRect(k.x + 0.32, k.y + 0.42, 0.36, 0.16);
    }
    const panels = world ? world.panels : B.panels;
    for (const q of panels) {
      if (q.f !== f || (intel && !intel.rooms.includes(q.room))) continue;
      ctx.fillStyle = q.used ? p.label : p.panel;
      ctx.fillRect(q.x + 0.28, q.y + 0.28, 0.44, 0.44);
    }
    const sensors = world ? world.sensors : B.sensors;
    const tNow = world ? world.t : 0;
    const knownSensors = intel ? new Set(intel.sensors) : null;
    for (const s of sensors) {
      if (s.f !== f || (knownSensors && !knownSensors.has(s.id))) continue;
      const armed = s.armed && !world?.alarmPanelOff && !world?.powerOut;
      ctx.globalAlpha = armed ? 1 : 0.3;
      ctx.fillStyle = p.sensor;
      ctx.strokeStyle = p.sensor;
      if (s.kind === 'plate') {
        for (const [x, y] of s.cells) ctx.fillRect(x + 0.2, y + 0.2, 0.6, 0.6);
      } else if (s.kind === 'laser') {
        if (!world || !armed || laserOn(s, tNow)) {
          ctx.lineWidth = 0.08;
          ctx.beginPath();
          const [x0, y0] = s.cells[0];
          const [x1, y1] = s.cells[s.cells.length - 1];
          ctx.moveTo(x0, y0 + 0.5);
          ctx.lineTo(x1 + 1, y1 + 0.5);
          ctx.stroke();
        }
      } else if (s.kind === 'motion') {
        ctx.lineWidth = 0.06;
        ctx.setLineDash([0.2, 0.2]);
        ctx.beginPath();
        ctx.arc(s.x + 0.5, s.y + 0.5, s.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
    }
  }

  drawCameraCones(ctx, state, f, rays) {
    const { palette: p } = this;
    const world = state.world;
    const known = state.intel ? new Set(state.intel.cameras) : null;
    for (const cam of world.cameras) {
      if (cam.f !== f || cam.unknown || (known && !known.has(cam.id) && !state.reveal)) continue;
      const live = cam.state === 'on' && !world.powerOut;
      if (live)
        this.drawCone(
          ctx,
          world.grid,
          cam,
          cam.dirNow,
          cam.view.focusFov,
          cam.view.range,
          p.camera,
          0.09,
          rays,
        );
      ctx.fillStyle = live ? p.camera : p.label;
      ctx.beginPath();
      ctx.arc(cam.x, cam.y, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.moveTo(cam.x, cam.y);
      ctx.lineTo(cam.x + Math.cos(cam.dirNow) * 0.45, cam.y + Math.sin(cam.dirNow) * 0.45);
      ctx.stroke();
    }
  }

  drawStaticSecurity(ctx, state, f) {
    const { B, palette: p } = this;
    const intel = state.intel;
    const known = intel ? new Set(intel.cameras) : null;
    for (const cam of B.cameras) {
      if (cam.f !== f || (known && !known.has(cam.id))) continue;
      ctx.fillStyle = p.camera;
      ctx.beginPath();
      ctx.arc(cam.x + 0.5, cam.y + 0.5, 0.2, 0, Math.PI * 2);
      ctx.fill();
      const dir = cameraDirAt(cam, 0);
      ctx.strokeStyle = p.camera;
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.moveTo(cam.x + 0.5, cam.y + 0.5);
      ctx.lineTo(cam.x + 0.5 + Math.cos(dir) * 0.6, cam.y + 0.5 + Math.sin(dir) * 0.6);
      ctx.stroke();
    }
    for (const g of B.guards) {
      if (g.f !== f || (intel && (intel.guards[g.id] ?? 0) < 1)) continue;
      ctx.fillStyle = g.type === 'dog' ? p.dog : p.guardBody;
      ctx.beginPath();
      ctx.arc(g.x + 0.5, g.y + 0.5, 0.32, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawSmoke(ctx, world, f) {
    for (const s of world.smokes) {
      if (s.f !== f) continue;
      ctx.fillStyle = 'rgba(190,200,210,0.55)';
      ctx.beginPath();
      ctx.arc(s.x + 0.5, s.y + 0.5, world.tun.smokeRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawNoises(ctx, f) {
    const { palette: p } = this;
    for (let i = this.noises.length - 1; i >= 0; i--) {
      const n = this.noises[i];
      const age = (this.time - n.t0) / NOISE_LIFE;
      if (age >= 1 || age < 0) {
        this.noises.splice(i, 1);
        continue;
      }
      if (n.f !== f || !this.opts.showNoise) continue;
      ctx.strokeStyle = withAlpha(p.noise, (1 - age) * (n.small ? 0.35 : 0.8));
      ctx.lineWidth = n.small ? 0.04 : 0.09;
      ctx.beginPath();
      ctx.arc(n.x, n.y, Math.max(0.01, n.r * (this.opts.reducedMotion ? 1 : age)), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  drawCivilians(ctx, world, f, alpha) {
    const { palette: p } = this;
    for (const c of world.civilians) {
      if (c.f !== f) continue;
      const pos = this.lerp(c, alpha);
      ctx.fillStyle = c.state === 'panic' ? p.warn : p.civ;
      ctx.globalAlpha = c.disabled ? 0.4 : 1;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // A guard out of sight but close enough to hear: footsteps through the wall.
  drawHeard(ctx, world, g, p) {
    if (
      !world.crew.some(
        (c) => c.active && c.f === g.f && Math.hypot(c.x - g.x, c.y - g.y) <= world.tun.crewHearGuard,
      )
    )
      return;
    const pulse = this.opts.reducedMotion ? 0.5 : (this.time * 1.4) % 1;
    ctx.strokeStyle = withAlpha(p.ghost, 0.75 * (1 - pulse));
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.arc(g.x, g.y, 0.25 + pulse * 1.1, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawGuards(ctx, state, world, f, alpha) {
    const { palette: p } = this;
    for (const g of world.guards) {
      if (g.f !== f || g.transit) continue;
      if (!this.guardVisible(state, g)) {
        if (state.live && !g.disabled) this.drawHeard(ctx, world, g, p);
        continue;
      }
      const pos = this.lerp(g, alpha);
      const color = g.type === 'dog' ? p.dog : g.type === 'police' ? p.police : p.guardBody;
      if (g.disabled) {
        ctx.strokeStyle = p.label;
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        ctx.moveTo(pos.x - 0.25, pos.y - 0.25);
        ctx.lineTo(pos.x + 0.25, pos.y + 0.25);
        ctx.moveTo(pos.x + 0.25, pos.y - 0.25);
        ctx.lineTo(pos.x - 0.25, pos.y + 0.25);
        ctx.stroke();
        continue;
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#04101c';
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(pos.x + Math.cos(g.dir) * 0.34, pos.y + Math.sin(g.dir) * 0.34);
      ctx.stroke();
      // Awareness builds visibly above their head, so a detection is never a surprise.
      let aw = 0;
      for (const v of g.awareness) aw = Math.max(aw, v);
      if (aw > 0.02) {
        ctx.fillStyle = 'rgba(4,16,28,0.8)';
        ctx.fillRect(pos.x - 0.45, pos.y - 0.72, 0.9, 0.16);
        ctx.fillStyle = aw >= 1 ? p.coneAlert : aw >= 0.5 ? p.coneSuspicious : p.coneCurious;
        ctx.fillRect(pos.x - 0.45, pos.y - 0.72, 0.9 * Math.min(1, aw), 0.16);
      }
    }
  }

  drawCrew(ctx, state, world, f, alpha) {
    const { palette: p } = this;
    for (const c of world.crew) {
      if (c.f !== f || (c.status === 'escaped' && !state.reveal)) continue;
      const pos = this.lerp(c, alpha);
      ctx.globalAlpha = c.transit ? 0.45 : c.active ? 1 : 0.5;
      ctx.fillStyle = c.status === 'captured' ? p.bad : p.crew;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, c.low ? 0.27 : 0.33, 0, Math.PI * 2);
      ctx.fill();
      if (state.selected === c.id) {
        ctx.strokeStyle = p.crewSel;
        ctx.lineWidth = 0.08;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 0.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#04101c';
      ctx.font = '600 0.42px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.member.role[0].toUpperCase(), pos.x, pos.y + 0.02);
      if (c.work) {
        const frac = 1 - c.work.left / Math.max(0.01, c.work.total);
        ctx.strokeStyle = p.good;
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 0.46, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }
}

function tileFill(p, t, grounds) {
  switch (t) {
    case TILE.OUTSIDE:
      return grounds ? p.grass : p.outside;
    case TILE.WALL:
    case TILE.DOOR:
    case TILE.WINDOW:
    case TILE.VENT:
      return p.wallFill;
    case TILE.VOID:
      return p.void;
    case TILE.ROOF:
      return p.roof;
    default:
      return p.floor;
  }
}

export function withAlpha(hex, a) {
  if (hex.startsWith('rgba')) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
