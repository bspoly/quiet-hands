// The response ladder and guard communications: alert levels, alarms, lockdown, police,
// radio check-ins, dispatch and information sharing. All timers are visible to the player
// through world.alert.
import { STATE, RANK, isActive } from './guard.js';
import { createGuardForSpawn } from './guardSpawn.js';
import { sendTo } from './ai.js';
import { setDoorOpen } from '../sim/grid.js';

export const LEVELS = ['Calm', 'Uneasy', 'Alerted', 'Alarm', 'Lockdown', 'Police'];

export function createAlert() {
  return {
    level: 0,
    calmT: 0,
    alarmAt: null,
    policeCalledAt: null,
    policeAt: null,
    lockdownAt: null,
    lockdown: false,
    policeHere: false,
    silent: false,
    reasons: [],
    dispatcherSuspicion: 0,
  };
}

export function raiseLevel(world, level, reason, actor, where) {
  const a = world.alert;
  a.calmT = 0;
  if (level <= a.level) return;
  a.level = level;
  a.reasons.push({ t: world.t, level, reason, actor });
  world.log('alertLevel', { level, reason, actor, f: where?.f, x: where?.x, y: where?.y });
}

// Police are on the way. A silent call does not tell the guards.
export function callPolice(world, reason, actor, silent) {
  const a = world.alert;
  if (a.policeCalledAt !== null) return;
  a.policeCalledAt = world.t;
  const late = world.alarmPanelOff ? 1.5 : 1;
  a.policeAt = world.t + world.tun.policeEta * late;
  a.silent = !!silent;
  world.stats.policeCalled = true;
  world.log('policeCalled', { reason, actor, silent: !!silent, eta: a.policeAt - world.t });
}

export function raiseAlarm(world, actor, reason, where) {
  const a = world.alert;
  if (a.alarmAt === null) {
    a.alarmAt = world.t;
    a.lockdownAt = world.t + world.tun.lockdownDelay;
    world.stats.alarms++;
    world.log('alarm', { actor, reason, f: where?.f, x: where?.x, y: where?.y });
  }
  raiseLevel(world, 3, reason, actor, where);
  callPolice(world, reason, actor, false);
  // The whole building reacts.
  for (const g of world.guards) {
    if (!g.disabled && !g.post && RANK[g.state] < 4 && !g.def.cannotOpenDoors && where) {
      sendTo(world, g, { kind: 'alarm', f: where.f, x: where.x, y: where.y, t: world.t }, true);
    }
  }
}

function applyLockdown(world) {
  const a = world.alert;
  a.lockdown = true;
  raiseLevel(world, 4, 'lockdown', null);
  for (const d of world.doors) {
    if (d.destroyed) continue;
    if (d.lock.type === 'keycard' || d.lock.type === 'biometric') {
      d.unlocked = false;
      if (d.open && !world.someoneInDoorway(d)) setDoorOpen(world.grid, d, false);
    }
  }
  world.log('lockdown', {});
}

function policeArrive(world) {
  const a = world.alert;
  a.policeHere = true;
  raiseLevel(world, 5, 'police', null);
  world.log('policeArrived', { units: world.tun.policeUnits });
  const entries = world.B.entries.filter((e) => e.doorId !== undefined);
  const target = lastKnown(world);
  for (let i = 0; i < world.tun.policeUnits; i++) {
    const e = entries[i % Math.max(1, entries.length)] ?? world.B.entries[0];
    const g = createGuardForSpawn(world, 'police', e.f, e.x, e.y);
    world.guards.push(g);
    if (target) sendTo(world, g, { kind: 'alarm', ...target, t: world.t }, true);
    else enterSearch(world, g, e);
  }
}

function enterSearch(world, g, e) {
  g.stim = { kind: 'alarm', f: e.f, x: e.x, y: e.y, t: world.t };
  g.state = STATE.SEARCHING;
}

function lastKnown(world) {
  let best = null;
  for (const g of world.guards) {
    for (const seen of g.mem.sawTarget.values()) {
      if (!best || seen.t > best.t) best = seen;
    }
  }
  return best ? { f: best.f, x: best.x, y: best.y } : null;
}

export function updateResponse(world, dt) {
  const a = world.alert;
  if (a.lockdownAt !== null && !a.lockdown && world.t >= a.lockdownAt) applyLockdown(world);
  if (a.policeAt !== null && !a.policeHere && world.t >= a.policeAt) policeArrive(world);
  // Levels 1 and 2 cool off after calm time. An alarm never does.
  if (a.level === 1 || a.level === 2) {
    let busy = false;
    for (const g of world.guards) {
      if (!g.disabled && RANK[g.state] >= 2 && RANK[g.state] < 9) {
        busy = true;
        break;
      }
    }
    a.calmT = busy ? 0 : a.calmT + dt;
    if (a.calmT >= world.tun.alertDecay) {
      a.level -= 1;
      a.calmT = 0;
      world.log('alertLevel', { level: a.level, reason: 'calm' });
    }
  }
  updateRadio(world);
  shareKnowledge(world, dt);
}

// The nearest guards free to respond.
function nearestFree(world, where, count) {
  const out = [];
  for (const g of world.guards) {
    if (g.disabled || g.post || g.def.cannotOpenDoors || RANK[g.state] >= 4) continue;
    const d = (g.f === where.f ? 0 : 30) + Math.hypot(g.x - where.x, g.y - where.y);
    out.push([d, g]);
  }
  out.sort((p, q) => p[0] - q[0] || p[1].id - q[1].id);
  return out.slice(0, count).map((p) => p[1]);
}

export function callBackup(world, caller, stim) {
  if (world.isJammed(caller)) return;
  for (const g of nearestFree(world, stim, world.tun.backupCount)) {
    if (g === caller) continue;
    if (sendTo(world, g, { ...stim }, true)) world.log('backup', { actor: g.id, caller: caller.id });
  }
}

// Dispatch from the monitor's desk. If nobody is at the desk, nothing gets dispatched, which
// is itself a clue the next guard to check in will notice.
export function dispatchTo(world, where, kind, urgent = false) {
  const guards = nearestFree(world, where, 1);
  if (!guards.length) return null;
  const g = guards[0];
  sendTo(world, g, { kind, f: where.f, x: where.x, y: where.y, t: world.t }, urgent);
  world.log('dispatch', { actor: g.id, kind, f: where.f, x: where.x, y: where.y });
  return g;
}

export function monitor(world) {
  return world.guards.find((g) => g.monitor) ?? null;
}

export function monitorWatching(world) {
  const m = monitor(world);
  if (!m || m.disabled || m.state !== STATE.POST) return false;
  const shift = world.B.schedule.shiftAt;
  return !(world.t >= shift && world.t < shift + world.tun.shiftHandover);
}

// Check-ins. A guard who is down, or whose radio is taken or jammed, misses theirs. A face
// holding a stolen radio can answer for them, at a growing risk of being rumbled.
function updateRadio(world) {
  const { tun } = world;
  const a = world.alert;
  for (const g of world.guards) {
    if (g.def.cannotOpenDoors || g.radioNext === undefined || world.t < g.radioNext) continue;
    g.radioNext += tun.radioInterval;
    const silent = g.disabled || !g.hasRadio || world.isJammed(g);
    if (!silent) continue;
    const faker = world.crew.find((c) => c.active && c.hasRadio && c.member.role === 'face');
    if (faker && !world.isJammed(faker)) {
      a.dispatcherSuspicion += tun.fakeRadioSuspicion * (1 - faker.member.stats.disguise / 5);
      world.log('fakeRadio', { actor: faker.id, guard: g.id, suspicion: a.dispatcherSuspicion });
      if (a.dispatcherSuspicion < 100) continue;
      a.dispatcherSuspicion = 0;
    }
    world.log('radioMissed', { actor: g.id, f: g.f, x: g.x, y: g.y });
    world.radioMissed.push({ guardId: g.id, at: world.t + tun.radioGrace, f: g.f, x: g.x, y: g.y });
  }
  for (let i = world.radioMissed.length - 1; i >= 0; i--) {
    const m = world.radioMissed[i];
    if (world.t < m.at) continue;
    world.radioMissed.splice(i, 1);
    const who = world.guards[m.guardId];
    if (!who || isActive(who)) continue;
    // With nobody at the desk, a colleague goes to see why the dispatcher is quiet.
    const desk = monitor(world);
    const where = desk && !desk.disabled ? m : (desk ?? m);
    dispatchTo(world, { f: where.f, x: where.x, y: where.y }, 'missedRadio');
  }
}

function shareKnowledge(world, dt) {
  world.shareT = (world.shareT ?? 0) - dt;
  if (world.shareT > 0) return;
  world.shareT = 0.5;
  const { tun, guards } = world;
  for (let i = 0; i < guards.length; i++) {
    const a = guards[i];
    if (a.disabled || a.def.cannotOpenDoors) continue;
    for (let j = i + 1; j < guards.length; j++) {
      const b = guards[j];
      if (b.disabled || b.f !== a.f || b.def.cannotOpenDoors) continue;
      if (Math.abs(a.x - b.x) > tun.shareRange || Math.abs(a.y - b.y) > tun.shareRange) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > tun.shareRange) continue;
      for (const id of a.mem.clues) b.mem.clues.add(id);
      for (const id of b.mem.clues) a.mem.clues.add(id);
      const top = Math.max(a.suspicion, b.suspicion) * 0.5;
      a.suspicion = Math.max(a.suspicion, top);
      b.suspicion = Math.max(b.suspicion, top);
      for (const h of a.mem.hotspots)
        if (!b.mem.hotspots.some((o) => o.f === h.f && o.x === h.x && o.y === h.y))
          b.mem.hotspots.push({ ...h });
      for (const h of b.mem.hotspots)
        if (!a.mem.hotspots.some((o) => o.f === h.f && o.x === h.x && o.y === h.y))
          a.mem.hotspots.push({ ...h });
    }
  }
}
