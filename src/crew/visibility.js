// How visible a crew member is right now. Posture and movement feed the perception model;
// a valid disguise and a crowd change how guards read what they see.
import { ROOM_KINDS } from '../data/rooms.js';

export const CROWD_COVER_FACTOR = 0.5;
export const CROWD_RADIUS = 3;
export const CROWD_MIN = 2;

export function updateVisibility(world, c) {
  const { tun } = world;
  const bulky = c.carrying.some((id) => world.loot[id].size >= 3);
  c.low = c.posture === 'sneak' && !bulky;
  const base = c.posture === 'sneak' ? tun.sneakVisibility : c.posture === 'run' ? tun.runVisibility : 1;
  const still = c.moving ? 1 : STILL_FACTOR;
  c.moveFactor = base * still;
  c.inCrowd = false;
  let near = 0;
  for (const civ of world.civilians) {
    if (civ.f === c.f && civ.state !== 'panic' && Math.hypot(civ.x - c.x, civ.y - c.y) <= CROWD_RADIUS) near++;
  }
  c.inCrowd = near >= CROWD_MIN;
}

const STILL_FACTOR = 0.75;

// Does a guard take this crew member for someone who belongs here? Only a disguised crew
// member behaving normally in an area their cover allows.
export function crewLegitimate(world, c, g) {
  if (!c.disguised || g.def.seesThroughDisguise) return false;
  if (c.posture === 'run' || c.busySuspicious) return false;
  if (c.carrying.some((id) => world.loot[id].size >= 2)) return false;
  const fl = world.grid.floors[c.f];
  const rid = fl.room[Math.floor(c.y) * world.grid.W + Math.floor(c.x)];
  if (rid < 0) return true;
  const kind = ROOM_KINDS[world.B.rooms[rid].kind];
  return (kind?.security ?? 0) <= 2;
}
