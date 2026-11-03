// Re-exports guard state helpers and spawns reinforcements part way through a run.
import { createGuard, STATE, RANK, isActive } from './guard.js';

export { STATE, RANK, isActive };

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
  return g;
}
