// Guard senses: updates per-crew awareness from sight, watches for clues, and hears noises.
// Everything a guard reacts to is logged with its cause so the review can explain it.
import { sightStrength } from '../perception/vision.js';
import { noiseIntensity } from '../perception/hearing.js';
import { RANK } from './guard.js';
import { CROWD_COVER_FACTOR, crewLegitimate } from '../crew/visibility.js';

const NOISE_FLOOR = 0.04;

export function perceiveCrew(world, g, dt) {
  const { tun, grid } = world;
  const fl = grid.floors[g.f];
  const v = g.view;
  v.x = g.x;
  v.y = g.y;
  v.dir = g.dir;
  const alertBoost = world.alert.level >= 2 || RANK[g.state] >= 3 ? tun.alertSharpness : 1;
  for (let i = 0; i < world.crew.length; i++) {
    const c = world.crew[i];
    let aw = g.awareness[i];
    if (!c.active || c.transit || c.f !== g.f) {
      g.awareness[i] = Math.max(0, aw - tun.awarenessDecay * dt);
      continue;
    }
    const s = sightStrength(fl, grid.W, v, c, tun);
    if (!s.seen) {
      g.awareness[i] = Math.max(0, aw - tun.awarenessDecay * dt);
      continue;
    }
    let rate = (s.strength / tun.detectTime) * g.def.sharpness * alertBoost;
    let cap = 1;
    let instant = s.instant;
    const legit = crewLegitimate(world, c, g);
    if (legit) {
      rate *= tun.disguiseRate * (1.4 - c.disguiseQuality / 5);
      cap = tun.disguiseCap;
      instant = false;
    }
    if (c.inCrowd) rate *= CROWD_COVER_FACTOR;
    // Close up, detection is very fast but still visibly builds, so a guard rounding a corner
    // gives you a beat to react. Only touching is truly instant.
    if (instant) rate = Math.max(rate, 1 / tun.pointBlankTime);
    const touching = instant && s.dist <= tun.touchRange;
    instant = touching;
    aw = touching ? 1 : Math.min(cap, aw + rate * dt);
    if (aw > g.awareness[i] && g.awareness[i] < 0.01) {
      world.log('glimpse', {
        actor: g.id,
        target: c.id,
        f: g.f,
        x: c.x,
        y: c.y,
        focused: s.focused,
        dist: round(s.dist),
      });
    }
    g.awareness[i] = aw;
    g.mem.sawTarget.set(c.id, { f: c.f, x: c.x, y: c.y, t: world.t });
    if (aw >= 1 && !c.flagged?.has(g.id)) {
      (c.flagged ??= new Set()).add(g.id);
      world.recordDetection(g, c, s, instant);
    }
  }
}

function round(v) {
  return Math.round(v * 10) / 10;
}

export function perceiveClues(world, g, dt) {
  const { tun, grid } = world;
  if (!world.clues.length) return;
  const fl = grid.floors[g.f];
  for (const clue of world.clues) {
    if (clue.f !== g.f || g.mem.clues.has(clue.id)) continue;
    let noticed = false;
    if (g.def.smellsBodies && clue.kind === 'body' && Math.hypot(clue.x - g.x, clue.y - g.y) <= 7)
      noticed = true;
    else if (clue.ownerGuard !== g.id) {
      const s = sightStrength(fl, grid.W, g.view, clue, tun);
      if (s.seen) {
        const w = (g.mem.clueWatch.get(clue.id) ?? 0) + dt;
        g.mem.clueWatch.set(clue.id, w);
        noticed = w >= tun.clueNoticeTime;
      }
    }
    if (noticed) world.guardNoticedClue(g, clue);
  }
}

// One noise, already propagated into world.noiseField, delivered to every listener.
export function deliverNoise(world, noise) {
  const { tun, grid, noiseField } = world;
  for (const g of world.guards) {
    if (g.disabled || g.transit) continue;
    const i = noiseIntensity(noiseField, grid, g.f, g.x, g.y) * g.def.hearing;
    if (i < NOISE_FLOOR) continue;
    g.suspicion = Math.min(100, g.suspicion + tun.hearSuspicion * i * (noise.weight ?? 1));
    if (!g.stim || g.stim.kind === 'noise' || RANK[g.state] < 3) {
      g.stim = {
        kind: 'noise',
        noise: noise.kind,
        f: noise.f,
        x: noise.x,
        y: noise.y,
        t: world.t,
        source: noise.source,
      };
    }
    world.log('heard', {
      actor: g.id,
      noise: noise.kind,
      f: noise.f,
      x: noise.x,
      y: noise.y,
      intensity: round(i),
      source: noise.source,
    });
  }
}
