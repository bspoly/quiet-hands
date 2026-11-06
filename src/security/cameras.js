// Cameras sweep on a fixed cycle, so a player can time them. A flagged sighting only matters
// if somebody is watching the monitors; otherwise it is footage, which raises heat later.
import { sightStrength } from '../perception/vision.js';
import { monitorWatching, dispatchTo, raiseLevel } from '../guards/response.js';

const CLUE_SCAN_TICKS = 5;

export function createCameraRuntime(spec, world) {
  return {
    ...spec,
    x: spec.x + 0.5,
    y: spec.y + 0.5,
    dirNow: spec.dir,
    aware: new Float32Array(world.crew.length),
    flagged: new Set(),
    darkSince: null,
    reported: false,
    loopUntil: null,
    offUntil: null,
    cluesSeen: new Set(),
    view: {
      x: spec.x + 0.5,
      y: spec.y + 0.5,
      dir: spec.dir,
      range: world.tun.cameraRange,
      focusFov: world.tun.cameraFov,
      peripheralFov: world.tun.cameraFov,
      torch: false,
    },
  };
}

export function cameraDirAt(cam, t) {
  return cam.dir + Math.sin(cam.phase + (Math.PI * 2 * t) / cam.period) * (cam.sweep / 2);
}

export function cameraLive(world, cam) {
  return cam.state === 'on' && !world.powerOut;
}

export function updateCameras(world, dt) {
  const { tun, grid } = world;
  const watching = monitorWatching(world);
  for (const cam of world.cameras) {
    if (cam.offUntil !== null && world.t >= cam.offUntil) {
      cam.offUntil = null;
      cam.state = 'on';
      cam.darkSince = null;
      cam.reported = false;
    }
    if (cam.loopUntil !== null && world.t >= cam.loopUntil) {
      // The loop runs out and the picture jumps. A watching monitor sends someone to look.
      cam.loopUntil = null;
      cam.state = 'on';
      world.log('loopGlitch', { actor: cam.id, f: cam.f, x: cam.x, y: cam.y });
      if (watching) dispatchTo(world, cam, 'cameraGlitch');
    }
    cam.dirNow = cameraDirAt(cam, world.t);
    if (!cameraLive(world, cam)) {
      if (cam.state !== 'looped' && !world.powerOut && !cam.unknown) {
        cam.darkSince ??= world.t;
        if (watching && !cam.reported && world.t - cam.darkSince >= tun.cameraDarkNotice) {
          cam.reported = true;
          world.log('cameraDarkReported', { actor: cam.id, f: cam.f, x: cam.x, y: cam.y });
          dispatchTo(world, cam, 'cameraDark');
        }
      }
      continue;
    }
    const v = cam.view;
    v.dir = cam.dirNow;
    const fl = grid.floors[cam.f];
    for (let i = 0; i < world.crew.length; i++) {
      const c = world.crew[i];
      if (!c.active || c.transit || c.f !== cam.f) {
        cam.aware[i] = Math.max(0, cam.aware[i] - tun.awarenessDecay * dt);
        continue;
      }
      const s = sightStrength(fl, grid.W, v, c, tun);
      if (!s.seen) {
        cam.aware[i] = Math.max(0, cam.aware[i] - tun.awarenessDecay * dt);
        continue;
      }
      cam.aware[i] = Math.min(1, cam.aware[i] + (s.strength / tun.cameraDetectTime) * dt);
      if (cam.aware[i] >= 1 && !cam.flagged.has(c.id)) {
        cam.flagged.add(c.id);
        world.stats.footage++;
        world.log('cameraSpotted', {
          actor: cam.id,
          target: c.id,
          f: c.f,
          x: c.x,
          y: c.y,
          watched: watching,
        });
        if (watching) {
          world.recordCameraDetection(cam, c);
          raiseLevel(world, 2, 'camera', cam.id, c);
          dispatchTo(world, c, 'camera', true);
        }
      }
    }
    if (watching && world.tick % CLUE_SCAN_TICKS === 0) scanClues(world, cam, fl);
  }
}

// Cameras report severe things in view: a body, for instance.
function scanClues(world, cam, fl) {
  for (const clue of world.clues) {
    if (clue.f !== cam.f || clue.severity < 2 || cam.cluesSeen.has(clue.id)) continue;
    const s = sightStrength(fl, world.grid.W, cam.view, clue, world.tun);
    if (!s.seen) continue;
    cam.cluesSeen.add(clue.id);
    world.log('cameraClue', { actor: cam.id, kind: clue.kind, f: clue.f, x: clue.x, y: clue.y });
    raiseLevel(world, 2, clue.kind, cam.id, clue);
    dispatchTo(world, clue, clue.kind, true);
  }
}
