// Orchestrates building generation. Pure and deterministic for { seed, type, difficulty,
// modifiers }. Layouts that fail validation retry with the next attempt number; the solver
// adds a second, stronger retry loop in src/solver/levels.js.
import { createRng } from '../sim/rng.js';
import { BUILDING_TYPES, DIFFICULTIES } from '../data/buildingTypes.js';
import { T } from '../data/tunables.js';
import { layoutBuilding, stampDoors } from './layout.js';
import { assignRooms, missingKinds } from './program.js';
import { addExterior } from './exterior.js';
import { assignLocks, placeKeys } from './access.js';
import { furnish, lightAndSurface } from './dressing.js';
import { placeLoot } from '../loot/placement.js';
import { placeGuards, placeCameras, placeSensors, placePanels, placeCivilians } from './securityGen.js';
import { modifierFx, applyPostModifiers } from './modifiers.js';
import { layoutTrain } from './train.js';
import { validateBuilding } from './validate.js';

const MAX_ATTEMPTS = 40;
const VAULT_WINDOW = 75;
const MIN_SIDE = 34;
const MAX_SIDE = 180;

export function generateBuilding({
  seed,
  type = 'bank',
  difficulty = 1,
  modifiers = [],
  tuning = {},
  size = null,
}) {
  let lastErrors = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const B = attemptBuilding({ seed, type, difficulty, modifiers, tuning, attempt, size });
    lastErrors = validateBuilding(B);
    if (lastErrors.length === 0) {
      B.attempt = attempt;
      return B;
    }
  }
  throw new Error(`No valid ${type} for seed ${seed}: ${lastErrors.join('; ')}`);
}

function attemptBuilding({ seed, type, difficulty, modifiers, tuning, attempt, size }) {
  const template = BUILDING_TYPES[type];
  if (!template) throw new Error(`Unknown building type: ${type}`);
  const diff = DIFFICULTIES[difficulty] ?? DIFFICULTIES[1];
  const root = createRng(`${seed}|${type}|${difficulty}|${modifiers.join(',')}|${attempt}`);
  const fx = modifierFx(modifiers);
  const lockBonus = diff.lockBonus + fx.lockBonus;

  // A size override is for tests and tools. Anything out of range falls back to the limits.
  const W = size
    ? Math.max(MIN_SIDE, Math.min(MAX_SIDE, size.w | 0))
    : root.fork('size').int(template.width[0], template.width[1]);
  const H = size
    ? Math.max(MIN_SIDE, Math.min(MAX_SIDE, size.h | 0))
    : root.fork('sizeH').int(template.height[0], template.height[1]);

  let L;
  if (type === 'train') {
    L = layoutTrain(root.fork('layout'), W, H);
  } else {
    const shape = root.fork('shape');
    L = layoutBuilding(root.fork('layout'), {
      W,
      H,
      basements: template.basement ? 1 : 0,
      uppers: shape.int(template.upper[0], template.upper[1]),
      lift: template.lift,
      corridorStyle: W >= 50 || shape.chance(0.5) ? 'tee' : 'spine',
    });
    assignRooms(root.fork('program'), L.rooms, template.program, L.footprint, L.ground, L.floors.length);
    const ext = addExterior(root.fork('exterior'), L, {
      W,
      barGround: type === 'bank',
      targetRoom: template.target.room,
    });
    Object.assign(L, ext);
  }
  stampDoors(L.floors, W, L.doors);

  const B = {
    seed,
    type,
    difficulty,
    modifiers,
    W,
    H,
    floors: L.floors,
    ground: L.ground,
    footprint: L.footprint,
    corrY: L.corrY,
    rooms: L.rooms,
    doors: L.doors,
    windows: L.windows,
    vents: L.vents,
    entries: L.entries,
    stairTiles: L.stairTiles,
    liftTiles: L.liftTiles,
    missing: type === 'train' ? [] : missingKinds(L.rooms, template.program, L.ground, L.floors.length),
    grounds: type === 'mansion' || type === 'warehouse',
    schedule: { shiftAt: 0, outage: null },
    securityRoom: -1,
  };
  const secRoom = B.rooms.find((r) => r.kind === 'security' || r.kind === 'carGuard');
  B.securityRoom = secRoom ? secRoom.id : -1;

  assignLocks(root.fork('locks'), B, lockBonus);
  furnish(root.fork('dressing'), B);
  const lootRng = root.fork('loot');
  const lootResult = placeLoot(lootRng, B, template, lockBonus);
  B.loot = lootResult.loot;
  B.containers = lootResult.containers;
  B.placedTarget = lootResult.placedTarget;
  B.keys = placeKeys(root.fork('keys'), B);
  lightAndSurface(B, { lightScale: fx.lightScale, grounds: B.grounds });

  const secRng = root.fork('security');
  B.guards = placeGuards(secRng, B, template, diff, fx, tuning.guardDensity ?? T.guardDensity);
  B.cameras = placeCameras(
    secRng,
    B,
    { ...diff, cameraScale: diff.cameraScale * (tuning.cameraDensity ?? T.cameraDensity) },
    fx.extraCameras,
  );
  B.sensors = placeSensors(secRng, B, {
    ...diff,
    sensors: Math.max(0, diff.sensors - (tuning.sensorDrop ?? 0)),
  });
  B.panels = placePanels(secRng, B);
  B.civilians = placeCivilians(secRng, B, template, fx);
  B.schedule.shiftAt = Math.round(secRng.range(480, 840));
  if (B.doors.some((d) => d.lock.type === 'biometric')) {
    B.schedule.vaultWindow = { at: Math.round(secRng.range(300, 900)), length: VAULT_WINDOW };
  }
  applyPostModifiers(root.fork('modifiers'), B, modifiers);

  B.exitZone = exitZoneFor(B);
  return B;
}

// The van parks in a street corner, or the speeder idles beside the rear car.
function exitZoneFor(B) {
  if (B.type === 'train') {
    const fp = B.footprint;
    return { f: 0, x: fp.x + fp.w, y: fp.y + fp.h + 1, w: 3, h: 2 };
  }
  return { f: B.ground, x: 1, y: B.H - 3, w: 3, h: 2 };
}
