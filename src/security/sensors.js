// Motion sensors, pressure plates and laser grids. Each has counterplay: sneak past motion,
// step around plates once intel reveals them, time a cycling laser, or kill it all at a panel.
import { lineOfSight } from '../perception/los.js';
import { raiseAlarm, callPolice } from '../guards/response.js';

export function createSensorRuntime(spec, W) {
  const s = { ...spec };
  if (spec.cells) s.cellSet = new Set(spec.cells.map(([x, y]) => y * W + x));
  return s;
}

export function laserOn(s, t) {
  const cycle = s.on + s.off;
  return (t + s.phase) % cycle < s.on;
}

function triggered(world, s, c) {
  const W = world.grid.W;
  const tile = Math.floor(c.y) * W + Math.floor(c.x);
  switch (s.kind) {
    case 'plate':
      return s.cellSet.has(tile);
    case 'laser':
      return s.cellSet.has(tile) && laserOn(s, world.t);
    case 'motion': {
      if (!c.moving || c.posture === 'sneak') return false;
      if (Math.hypot(s.x + 0.5 - c.x, s.y + 0.5 - c.y) > s.radius) return false;
      return lineOfSight(world.grid.floors[s.f], W, s.x + 0.5, s.y + 0.5, c.x, c.y);
    }
    default:
      return false;
  }
}

export function updateSensors(world) {
  if (world.powerOut || world.alarmPanelOff) return;
  for (const s of world.sensors) {
    if (!s.armed) continue;
    for (const c of world.crew) {
      if (!c.active || c.transit || c.f !== s.f) continue;
      if (!triggered(world, s, c)) continue;
      s.armed = false;
      world.stats.sensorTrips++;
      world.log('sensorTripped', {
        actor: s.id,
        kind: s.kind,
        silent: s.silent,
        target: c.id,
        f: c.f,
        x: c.x,
        y: c.y,
      });
      if (s.silent) callPolice(world, `silent ${s.kind}`, s.id, true);
      else raiseAlarm(world, s.id, `${s.kind} sensor`, { f: c.f, x: c.x, y: c.y });
      break;
    }
  }
}

// An alarm panel going dark disarms every sensor wired to it.
export function disarmAll(world) {
  world.alarmPanelOff = true;
  for (const s of world.sensors) s.armed = false;
}
