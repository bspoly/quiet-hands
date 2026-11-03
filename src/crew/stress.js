// Stress builds from what is actually happening around a crew member, and breaks them in
// predictable ways: nervy members freeze, then bolt. Nothing here rolls dice.
import { memberScale } from './members.js';

const NEAR_GUARD = 4;
const COMMS_RANGE = 14;
const FREEZE_COOLDOWN = 30;
const MAX_NERVE_TO_FREEZE = 3;
const MAX_NERVE_TO_BOLT = 2;
const NERVE_SCALE = 0.12;

export function updateStress(world, c, dt) {
  const { tun } = world;
  const nerve = c.member.stats.nerve;
  let gain = 0;
  let awareness = 0;
  for (const g of world.guards) {
    if (g.disabled || g.f !== c.f) continue;
    if (Math.hypot(g.x - c.x, g.y - c.y) <= NEAR_GUARD) gain += tun.stressNearGuard;
    awareness = Math.max(awareness, g.awareness[c.index] ?? 0);
  }
  gain += awareness * tun.stressSeen;
  if (world.alert.level >= 3) gain += tun.stressAlarm;
  const scale = (1.3 - nerve * NERVE_SCALE) * memberScale(c.member, 'stressScale');
  if (gain > 0) {
    const leader = world.crew.find((o) => o !== c && o.active && o.member.role === 'planner');
    const calmed = leader && (c.tools.comms > 0 || Math.hypot(leader.x - c.x, leader.y - c.y) <= COMMS_RANGE);
    c.stress += gain * scale * (calmed ? tun.stressLeaderAura : 1) * dt;
  } else {
    c.stress -= tun.stressRecover * dt;
  }
  c.stress = Math.max(0, Math.min(100, c.stress));
  world.stats.peakAwareness = Math.max(world.stats.peakAwareness, awareness);

  if (c.panic) {
    c.panic.left -= dt;
    if (c.panic.left <= 0) c.panic = null;
    return;
  }
  if (c.stress >= tun.bolt && nerve <= MAX_NERVE_TO_BOLT && !c.bolted) {
    c.bolted = true;
    world.log('panic', { actor: c.id, kind: 'bolt', stress: c.stress, f: c.f, x: c.x, y: c.y });
    return;
  }
  if (c.stress >= tun.freezeAt && nerve <= MAX_NERVE_TO_FREEZE && world.t >= (c.nextFreezeAt ?? 0)) {
    c.panic = { kind: 'freeze', left: tun.freezeTime };
    c.nextFreezeAt = world.t + FREEZE_COOLDOWN;
    world.log('panic', { actor: c.id, kind: 'freeze', stress: c.stress, f: c.f, x: c.x, y: c.y });
  }
}
