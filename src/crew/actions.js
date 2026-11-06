// What crew members do with their hands. describeAction works out whether an action is
// possible and how long it takes; completeAction applies its effect. Every lock method and
// tool lives here so plan validation, the executor and the solver all agree on the rules.
import { setDoorOpen, addSmoke } from '../sim/grid.js';
import { disarmAll } from '../security/sensors.js';
import { angleDiff } from '../perception/vision.js';
import { memberScale } from './members.js';
import { STATE, RANK } from '../guards/guard.js';
import { lineOfSight } from '../perception/los.js';
import { CARRY_SLOTS } from '../data/loot.js';

const TRANQ_RANGE = 6;
const BEHIND_ARC = 1.9;
const THROW_RANGE = 10;
const LOOP_RANGE = 12;
export const REACH = 1.75;
const HIDE_TIME = 8;
const HACK_NOISE = 0;

function skillTime(tun, base, skill, member, kind) {
  const scale = Math.max(0.3, 1 - (skill - 3) * tun.skillTimeScale);
  return base * scale * memberScale(member, 'work', kind);
}

function hasTool(c, tool) {
  return (c.tools[tool] ?? 0) > 0;
}

function useTool(world, c, tool) {
  if (c.tools[tool] !== undefined) c.tools[tool]--;
  world.stats.toolUses[tool] = (world.stats.toolUses[tool] ?? 0) + 1;
}

const fail = (reason) => ({ ok: false, reason });

// Resolve a step target like { ref: 'door:3' } into its object.
export function resolveRef(world, ref) {
  if (!ref || typeof ref !== 'string') return null;
  const [kind, idStr] = ref.split(':');
  const id = Number(idStr);
  const list = {
    door: world.doors,
    guard: world.guards,
    camera: world.cameras,
    loot: world.loot,
    panel: world.panels,
    container: world.containers,
    window: world.windows,
    key: world.keys,
    civ: world.civilians,
    entry: world.entries,
  }[kind];
  if (kind === 'key') return world.keys.find((k) => k.id === idStr) ?? null;
  if (!list || !Number.isInteger(id)) return null;
  return list[id] ?? null;
}

// How to open a lock with what this member has right now. Preferring quiet ways.
export function chooseOpenMethod(world, c, lock, wanted) {
  const s = c.member.stats;
  if (!lock || lock.type === 'none') return 'open';
  const ways = [];
  if (lock.type === 'pin') {
    if (lock.keyId && world.teamKeys.has(lock.keyId)) ways.push('key');
    if (hasTool(c, 'lockpicks') && s.lockpick >= lock.level) ways.push('pick');
    if (hasTool(c, 'drill')) ways.push('drill');
    if (hasTool(c, 'thermite')) ways.push('thermite');
  } else if (lock.type === 'keycard') {
    if (world.teamCard >= lock.level) ways.push('keycard');
    if (hasTool(c, 'badge') && lock.level <= 2) ways.push('badge');
    if (s.hack >= lock.level + 1) ways.push('hack');
    if (hasTool(c, 'thermite')) ways.push('thermite');
  } else if (lock.type === 'biometric') {
    if (s.hack >= 4) ways.push('hack');
    if (hasTool(c, 'thermite')) ways.push('thermite');
  } else if (lock.type === 'safe') {
    if (s.lockpick >= lock.level) ways.push('crack');
    if (hasTool(c, 'drill')) ways.push('drill');
    if (hasTool(c, 'thermite')) ways.push('thermite');
  } else if (lock.type === 'hack') {
    if (s.hack >= lock.level) ways.push('hack');
  } else if (lock.type === 'case') {
    if (hasTool(c, 'glasscutter')) ways.push('cut');
    ways.push('smash');
  }
  if (wanted && ways.includes(wanted)) return wanted;
  if (wanted && wanted !== 'auto') return null;
  return ways[0] ?? null;
}

// Time and noise for opening a lock by a given method.
function openSpec(world, c, method, lock) {
  const { tun } = world;
  const s = c.member.stats;
  const level = Math.max(1, lock?.level ?? 1);
  switch (method) {
    case 'key':
    case 'keycard':
    case 'badge':
      return { time: 1.5, noise: 0, kind: method };
    case 'open':
      return { time: 0, noise: 0, kind: method };
    case 'pick':
      return {
        time: skillTime(tun, tun.pickTimePerLevel * level, s.lockpick, c.member, 'pick'),
        noise: tun.noiseLockpick,
        kind: method,
        suspicious: true,
      };
    case 'crack':
      return {
        time: skillTime(tun, tun.crackTimePerLevel * level, s.lockpick, c.member, 'crack'),
        noise: tun.noiseLockpick,
        kind: method,
        suspicious: true,
      };
    case 'hack':
      return {
        time: skillTime(tun, tun.hackTimePerLevel * level, s.hack, c.member, 'hack'),
        noise: HACK_NOISE,
        kind: method,
        suspicious: true,
      };
    case 'drill':
      return { time: tun.drillTime, noise: tun.noiseDrill, kind: method, suspicious: true };
    case 'thermite':
      return { time: tun.thermiteTime, noise: tun.noiseThermite, kind: method, suspicious: true };
    case 'cut':
      return { time: tun.cutTime, noise: tun.noiseGlassCut, kind: method, suspicious: true };
    case 'smash':
      return { time: 0.6, noise: tun.noiseGlassBreak, kind: method, suspicious: true };
    default:
      return null;
  }
}

// { ok, time, noise, reason, kind, suspicious, finish(world, c) }
export function describeAction(world, c, step) {
  const action = step.action;
  const target = resolveRef(world, step.target?.ref);
  const { tun } = world;
  switch (action) {
    case 'open':
    case 'pick':
    case 'hack':
    case 'crack':
    case 'drill':
    case 'thermite':
    case 'cut':
    case 'smash':
    case 'keycard':
    case 'badge':
    case 'key': {
      if (!target) return fail('no such target');
      const lock = target.lock ?? null;
      if (!lock) return fail('nothing to open');
      if (target.open || !isLocked(target)) return done('already open');
      const wanted = action === 'open' ? 'auto' : action;
      const method = chooseOpenMethod(world, c, lock, wanted);
      if (!method) return fail(`cannot ${action} this lock (${lock?.type} ${lock?.level})`);
      const spec = openSpec(world, c, method, lock);
      return { ok: true, ...spec, finish: () => finishOpen(world, c, target, method) };
    }
    case 'grab':
      return describeGrab(world, c, target);
    case 'takeKey':
      if (!target || target.taken) return fail('key is gone');
      return { ok: true, time: 1, noise: 0, kind: action, finish: () => takeKey(world, c, target) };
    case 'takeKeycard':
    case 'takeRadio':
      return describeFrisk(world, c, target, action);
    case 'ko':
      return describeKo(world, c, target);
    case 'tranq':
      return describeTranq(world, c, target);
    case 'tie':
      if (!target?.disabled) return fail('target is not down');
      return {
        ok: true,
        time: tun.tieTime,
        noise: 0,
        kind: action,
        suspicious: true,
        finish: () => (target.disabled.until = null),
      };
    case 'hide':
      if (!target?.disabled) return fail('target is not down');
      return {
        ok: true,
        time: HIDE_TIME,
        noise: 0,
        kind: action,
        suspicious: true,
        finish: () => hideBody(world, c, target),
      };
    case 'loop':
      if (!target || target.state === undefined) return fail('no camera');
      if (!hasTool(c, 'loopbox')) return fail('no loop box');
      if (target.f !== c.f || Math.hypot(target.x - c.x, target.y - c.y) > LOOP_RANGE)
        return fail('too far from the camera');
      return {
        ok: true,
        time: skillTime(tun, tun.hackTimePerLevel, c.member.stats.hack, c.member, 'hack'),
        noise: 0,
        kind: action,
        suspicious: true,
        finish: () => loopCamera(world, c, target),
      };
    case 'disarm':
      return describePanel(world, c, target);
    case 'loopAll':
      return describeHub(world, c, target);
    case 'breaker':
      if (target?.kind !== 'breaker') return fail('no breaker');
      return {
        ok: true,
        time: 3,
        noise: 2,
        kind: action,
        suspicious: true,
        finish: () => pullBreaker(world, c, target),
      };
    case 'emp':
    case 'smoke':
    case 'jam':
    case 'distract':
      return describeThrown(world, c, step, action);
    case 'disguise':
      if (!hasTool(c, 'disguise')) return fail('no disguise');
      if (c.disguised) return done('already disguised');
      return {
        ok: true,
        time: tun.disguiseTime,
        noise: 0,
        kind: action,
        finish: () => {
          useTool(world, c, 'disguise');
          c.disguised = true;
        },
      };
    case 'drop':
      return { ok: true, time: 1, noise: tun.noiseDrop * 0.4, kind: action, finish: () => dropAll(world, c) };
    default:
      return fail(`unknown action ${action}`);
  }
}

const done = (reason) => ({ ok: true, time: 0, noise: 0, kind: 'noop', reason, finish: () => {} });

export function isLocked(t) {
  if (t.destroyed || t.unlocked || t.outageOpen) return false;
  return !!t.lock && t.lock.type !== 'none' && !t.opened;
}

function finishOpen(world, c, target, method) {
  if (method === 'drill') useTool(world, c, 'drill');
  if (method === 'badge') useTool(world, c, 'badge');
  if (method === 'thermite') {
    useTool(world, c, 'thermite');
    world.addClue('scorch', target.f, Math.floor(target.x), Math.floor(target.y), 2);
    target.destroyed = true;
  }
  if (method === 'smash') {
    world.addClue('brokenGlass', target.f, Math.floor(target.x), Math.floor(target.y), 2);
  }
  if (target.rooms) {
    target.unlocked = true;
    if (method === 'thermite') setDoorOpen(world.grid, target, true);
  } else {
    target.open = true;
    if (target.alarmed && !world.alarmPanelOff && !world.powerOut && method !== 'cut') {
      world.raiseAlarm(c.id, 'display case', { f: target.f, x: target.x, y: target.y });
    }
  }
  world.log('opened', {
    actor: c.id,
    method,
    f: target.f,
    x: target.x,
    y: target.y,
    thing: target.rooms ? 'door' : target.kind,
  });
}

function describeGrab(world, c, target) {
  if (!target) return fail('no such loot');
  if (target.taken) return done('already taken');
  const container =
    target.containerId !== null && target.containerId !== undefined
      ? world.containers[target.containerId]
      : null;
  if (container && !container.open && isLocked(container))
    return fail(`the ${container.kind} is still locked`);
  if (target.kind === 'person')
    return {
      ok: true,
      time: world.tun.grabTime * 2,
      noise: 0,
      kind: 'grab',
      finish: () => grabPerson(world, c, target),
    };
  const used = c.carrying.reduce((sum, id) => sum + world.loot[id].size, 0);
  if (used + target.size > CARRY_SLOTS) return fail('hands are full');
  return {
    ok: true,
    time: world.tun.grabTime,
    noise: 0,
    kind: 'grab',
    suspicious: true,
    finish: () => takeLoot(world, c, target, container),
  };
}

function takeLoot(world, c, l, container) {
  l.taken = true;
  l.carriedBy = c.id;
  c.carrying.push(l.id);
  world.log('lootTaken', { actor: c.id, loot: l.id, kind: l.kind, value: l.value, f: l.f, x: l.x, y: l.y });
  if (l.observable) world.addClue('missingLoot', l.f, l.x, l.y, 2);
  if (container?.alarmed && !world.alarmPanelOff && !world.powerOut && container.kind === 'wall') {
    world.raiseAlarm(c.id, 'wired mount', { f: l.f, x: l.x, y: l.y });
  }
}

// A defector walks with you, so they cost no carry slots. They count as loot on exit.
function grabPerson(world, c, l) {
  l.taken = true;
  l.carriedBy = c.id;
  c.carrying.push(l.id);
  world.log('lootTaken', { actor: c.id, loot: l.id, kind: l.kind, value: l.value, f: l.f, x: l.x, y: l.y });
  world.addClue('missingLoot', l.f, l.x, l.y, 1);
}

function dropAll(world, c) {
  for (const id of c.carrying) {
    const l = world.loot[id];
    l.taken = false;
    l.carriedBy = null;
    l.containerId = null;
    l.f = c.f;
    l.x = Math.floor(c.x);
    l.y = Math.floor(c.y);
  }
  c.carrying = [];
}

function takeKey(world, c, key) {
  key.taken = true;
  if (key.kind === 'keycard') world.teamCard = Math.max(world.teamCard, key.level);
  else world.teamKeys.add(key.id);
  world.log('keyTaken', { actor: c.id, key: key.id });
}

function describeFrisk(world, c, g, action) {
  if (!g?.disabled) return fail('target is not down');
  const finish =
    action === 'takeKeycard'
      ? () => {
          if (g.keycardTaken) return;
          g.keycardTaken = true;
          world.teamCard = Math.max(world.teamCard, g.keycardLevel);
          world.log('keycardTaken', { actor: c.id, guard: g.id, level: g.keycardLevel });
        }
      : () => {
          if (!g.hasRadio) return;
          g.hasRadio = false;
          c.hasRadio = true;
          world.log('radioTaken', { actor: c.id, guard: g.id });
        };
  return { ok: true, time: 2, noise: 0, kind: action, suspicious: true, finish };
}

function describeKo(world, c, g) {
  if (!g || g.kind !== 'guard') return fail('no such guard');
  if (g.disabled) return done('already down');
  const { tun } = world;
  const s = c.member.stats;
  const toCrew = Math.atan2(c.y - g.y, c.x - g.x);
  const fromBehind = angleDiff(toCrew, g.dir) >= BEHIND_ARC;
  if (RANK[g.state] >= RANK[STATE.ALERT] && s.strength < 4) return fail('guard is ready for you');
  const time = skillTime(tun, tun.koTime * (fromBehind ? 1 : 2.5), s.strength, c.member, 'ko');
  return {
    ok: true,
    time,
    noise: tun.noiseKo,
    kind: 'ko',
    suspicious: true,
    loudAtEnd: true,
    finish: () => finishKo(world, c, g),
  };
}

function finishKo(world, c, g) {
  if (g.disabled) return;
  if (Math.hypot(g.x - c.x, g.y - c.y) > REACH + 0.5) return;
  if (world.hardMode) world.stats.kills++;
  world.disableGuard(g, 'ko', world.t + world.tun.koDuration, c.id);
  world.emitNoise(g.f, g.x, g.y, world.tun.noiseKo, 'scuffle', c.id);
}

function describeTranq(world, c, g) {
  if (!g || g.kind !== 'guard') return fail('no such guard');
  if (g.disabled) return done('already down');
  if (!hasTool(c, 'tranq')) return fail('no darts');
  if (g.f !== c.f || Math.hypot(g.x - c.x, g.y - c.y) > TRANQ_RANGE) return fail('out of range');
  if (!lineOfSight(world.grid.floors[c.f], world.grid.W, c.x, c.y, g.x, g.y)) return fail('no clear shot');
  return {
    ok: true,
    time: 1,
    noise: 0.5,
    kind: 'tranq',
    suspicious: true,
    finish: () => {
      useTool(world, c, 'tranq');
      if (!g.disabled) world.disableGuard(g, 'tranq', world.t + world.tun.tranqDuration, c.id);
    },
  };
}

function hideBody(world, c, g) {
  if (g.body) {
    world.removeClue(g.body);
    g.body = null;
  }
  g.f = c.f;
  g.x = c.x;
  g.y = c.y;
  g.hidden = true;
  world.log('bodyHidden', { actor: c.id, guard: g.id, f: c.f, x: c.x, y: c.y });
}

function loopCamera(world, c, cam) {
  useTool(world, c, 'loopbox');
  cam.state = 'looped';
  cam.loopUntil = world.t + world.tun.loopDuration;
  world.log('cameraLooped', { actor: c.id, camera: cam.id });
}

function describePanel(world, c, p) {
  if (p?.kind !== 'alarm') return fail('no alarm panel');
  if (p.used) return done('already disarmed');
  if (c.member.stats.hack < p.level) return fail('panel is beyond this member');
  return {
    ok: true,
    time: skillTime(world.tun, world.tun.hackTimePerLevel * p.level, c.member.stats.hack, c.member, 'hack'),
    noise: 0,
    kind: 'disarm',
    suspicious: true,
    finish: () => {
      p.used = true;
      disarmAll(world);
      world.log('alarmDisarmed', { actor: c.id, panel: p.id });
    },
  };
}

function describeHub(world, c, p) {
  if (p?.kind !== 'cameraHub') return fail('no camera hub');
  if (p.used) return done('already looped');
  const m = world.guards.find((g) => g.monitor);
  if (m && !m.disabled) return fail('the monitor is still at the desk');
  return {
    ok: true,
    time: skillTime(world.tun, world.tun.hackTimePerLevel * p.level, c.member.stats.hack, c.member, 'hack'),
    noise: 0,
    kind: 'loopAll',
    suspicious: true,
    finish: () => {
      p.used = true;
      for (const cam of world.cameras) {
        cam.state = 'looped';
        cam.loopUntil = world.t + world.tun.loopDuration * 2;
      }
      world.log('securityTakeover', { actor: c.id });
    },
  };
}

function pullBreaker(world, c, p) {
  world.log('breakerPulled', { actor: c.id, panel: p.id });
  world.setPower(false);
  world.breakerUntil = world.t + world.tun.breakerOutage;
  world.dispatchTo(p, 'powerCut');
}

function describeThrown(world, c, step, action) {
  const pos = step.target;
  if (!pos || pos.f === undefined) return fail('no position');
  const tool = { emp: 'emp', smoke: 'smoke', jam: 'jammer', distract: 'noisemaker' }[action];
  if (!hasTool(c, tool)) return fail(`no ${tool} left`);
  if (pos.f !== c.f || Math.hypot(pos.x + 0.5 - c.x, pos.y + 0.5 - c.y) > THROW_RANGE)
    return fail('too far to throw');
  return {
    ok: true,
    time: 1,
    noise: 0,
    kind: action,
    finish: () => {
      useTool(world, c, tool);
      applyThrown(world, c, action, pos);
    },
  };
}

function applyThrown(world, c, action, pos) {
  const { tun, grid } = world;
  const { f, x, y } = pos;
  world.log('thrown', { actor: c.id, action, f, x, y });
  if (action === 'distract') {
    world.emitNoise(f, x, y, tun.noiseDistract, 'distract', c.id);
  } else if (action === 'emp') {
    world.emitNoise(f, x, y, tun.noiseEmp, 'emp', c.id);
    const until = world.t + tun.empDuration;
    for (const cam of world.cameras) {
      if (cam.f === f && Math.hypot(cam.x - x, cam.y - y) <= tun.empRadius && cam.state === 'on') {
        cam.state = 'off';
        cam.offUntil = until;
      }
    }
    for (const s of world.sensors) {
      if (s.f !== f) continue;
      const sx = s.x ?? s.cells?.[0]?.[0];
      const sy = s.y ?? s.cells?.[0]?.[1];
      if (Math.hypot(sx - x, sy - y) <= tun.empRadius) s.armed = false;
    }
    for (const d of world.doors) {
      if (d.f === f && d.lock.type === 'keycard' && Math.hypot(d.x - x, d.y - y) <= tun.empRadius)
        d.unlocked = true;
    }
  } else if (action === 'smoke') {
    const tiles = [];
    const r = tun.smokeRadius;
    for (let j = Math.floor(y - r); j <= y + r; j++) {
      for (let i = Math.floor(x - r); i <= x + r; i++) {
        if (i < 0 || j < 0 || i >= grid.W || j >= grid.H) continue;
        if (Math.hypot(i - x, j - y) <= r) tiles.push(j * grid.W + i);
      }
    }
    addSmoke(grid, f, tiles, 1);
    world.smokes.push({ f, tiles, until: world.t + tun.smokeDuration, x, y });
  } else if (action === 'jam') {
    world.jams.push({ f, x: x + 0.5, y: y + 0.5, radius: 14, until: world.t + tun.jamDuration });
  }
}

export function carriedWeight(world, c) {
  return c.carrying.reduce((sum, id) => sum + world.loot[id].weight, 0);
}
