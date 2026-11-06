// Spawns reinforcements part way through a run.
import { createGuard } from './guard.js';
import { makeRoute } from '../buildings/securityGen.js';

const SWEEP_STOPS = 4;

export function createGuardForSpawn(world, type, f, x, y) {
  const id = world.guards.length;
  const spec = {
    id,
    type,
    f,
    x,
    y,
    post: false,
    breakAt: null,
    route: [{ f, x, y, pause: 3, room: -1 }],
  };
  const g = createGuard(spec, world, world.crew.length);
  g.pauseLeft = 0;
  g.shiftDone = true;
  g.radioNext = undefined;
  // Police who have lost you sweep the building, each by their own route, not stand at the door.
  const sweep = makeRoute(g.rng, world.B, f, SWEEP_STOPS);
  if (sweep.length >= 2) g.route = sweep;
  return g;
}
