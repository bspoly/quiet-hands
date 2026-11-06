// Guard runtime state and door rules.
import { GUARD_TYPES } from '../data/guardTypes.js';
import { createRng } from '../sim/rng.js';

export const STATE = Object.freeze({
  PATROL: 'patrol',
  POST: 'post',
  BREAK: 'break',
  CURIOUS: 'curious',
  SUSPICIOUS: 'suspicious',
  SEARCHING: 'searching',
  ALERT: 'alert',
  PURSUING: 'pursuing',
  RETURNING: 'returning',
  DISABLED: 'disabled',
});

// How worked up a state is. Stimuli may only move a guard up this ladder.
export const RANK = {
  patrol: 0,
  post: 0,
  break: 0,
  returning: 0,
  curious: 1,
  suspicious: 2,
  searching: 3,
  alert: 4,
  pursuing: 5,
  disabled: 9,
};

export function createGuard(spec, world, crewCount) {
  const def = GUARD_TYPES[spec.type];
  const timing = world.guardTiming?.[spec.id] ?? {};
  const rng = createRng(`${world.variation}/guard/${spec.id}`);
  const route = spec.route.map((w) => ({ ...w }));
  const g = {
    kind: 'guard',
    id: spec.id,
    type: spec.type,
    def,
    f: spec.f,
    x: spec.x + 0.5,
    y: spec.y + 0.5,
    dir: rng.range(-Math.PI, Math.PI),
    heading: 0,
    path: null,
    pathIdx: 0,
    doorWait: 0,
    transit: null,
    state: spec.post ? STATE.POST : STATE.PATROL,
    stateT: 0,
    post: !!spec.post,
    monitor: !!spec.monitor,
    escort: !!spec.escort,
    route,
    routeIdx: 0,
    pauseLeft: spec.post ? 0 : rng.range(0, 12) + (timing.offset ?? 0),
    pauseScale: timing.pauseScale ?? 1,
    breakAt: spec.breakAt,
    breakDone: spec.breakAt == null,
    shiftDone: false,
    shiftStage: 0,
    suspicion: 0,
    awareness: new Float32Array(crewCount),
    target: -1,
    stim: null,
    goalNode: -1,
    alarmAt: null,
    disabled: null,
    freeing: null,
    lastDoor: null,
    radioNext: world.tun.radioInterval * (0.5 + 0.5 * rng.next()),
    hasRadio: true,
    keycardTaken: false,
    keycardLevel: def.keycard,
    mem: { clues: new Set(), clueWatch: new Map(), hotspots: [], sawTarget: new Map(), noiseSpots: [] },
    stuck: { t: 0, x: spec.x, y: spec.y },
    searchT: 0,
    lookT: 0,
    repathT: 0,
    shareT: 0,
    rng,
    view: {
      x: 0,
      y: 0,
      dir: 0,
      range: world.tun.visionRange * def.vision,
      focusFov: world.tun.fovFocused,
      peripheralFov: world.tun.fovPeripheral,
      torch: def.torch,
    },
  };
  return g;
}

export function canGuardOpen(g, door) {
  if (door.open) return true;
  if (g.def.cannotOpenDoors) return false;
  if (door.destroyed) return true;
  if (door.lock.type === 'biometric') return g.keycardLevel >= 3 || !!door.unlocked;
  return true;
}

export function guardRules(g) {
  return (g.rules ??= { canDoor: (d) => canGuardOpen(g, d), noLift: g.def.cannotOpenDoors });
}

export function isActive(g) {
  return !g.disabled;
}
