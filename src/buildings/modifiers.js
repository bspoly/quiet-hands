// Applies job modifiers. fx is read during generation; applyPostModifiers changes the
// finished building in ways that alter the shape of the problem.
import { MODIFIERS } from '../data/modifiers.js';
import { makeRoute } from './securityGen.js';

export function modifierFx(ids) {
  const fx = { lightScale: 1, guardScale: 1, lockBonus: 0, noCivilians: false, extraCameras: 0 };
  for (const id of ids) {
    const m = MODIFIERS[id];
    if (!m) continue;
    fx.lightScale *= m.lightScale ?? 1;
    fx.guardScale *= m.guardScale ?? 1;
    fx.lockBonus += m.lockBonus ?? 0;
    fx.noCivilians ||= !!m.noCivilians;
    fx.extraCameras += m.extraCameras ?? 0;
  }
  return fx;
}

export function applyPostModifiers(rng, B, ids) {
  for (const id of ids) {
    const m = MODIFIERS[id];
    if (!m) continue;
    if (m.openWindow) openScaffoldWindow(rng, B);
    if (m.unlockDoors) unlockSomeDoors(rng, B, m.unlockDoors);
    if (m.staleBlueprints) B.staleBlueprints = true;
    if (m.escorts) addEscorts(rng, B, m.escorts);
    if (m.outageAt)
      B.schedule.outage = { at: Math.round(rng.range(m.outageAt[0], m.outageAt[1])), length: m.outageLength };
  }
}

function openScaffoldWindow(rng, B) {
  const upper = B.windows.filter((w) => w.f > B.ground);
  const pool = upper.length ? upper : B.windows;
  if (!pool.length) return;
  const w = rng.pick(pool);
  w.state = 'open';
  w.barred = false;
  const entry = B.entries.find((e) => e.windowId === w.id);
  const requires = w.f > B.ground ? ['climb'] : [];
  if (entry) entry.requires = requires;
  else
    B.entries.push({
      id: B.entries.length,
      kind: 'window',
      f: w.f,
      x: w.inside.x,
      y: w.inside.y,
      out: w.out,
      windowId: w.id,
      requires,
    });
}

function unlockSomeDoors(rng, B, n) {
  const locked = rng.shuffle(B.doors.filter((d) => !d.exterior && d.lock.type === 'pin'));
  for (const d of locked.slice(0, n)) d.lock = { type: 'none', level: 0, renovated: true };
}

// A VIP tours the target floor with a specialist escort walking the same fixed route, so
// the extra eyes move together and leave the rest of the floor quieter.
function addEscorts(rng, B, n) {
  const target = B.rooms.find((r) => r.target);
  if (!target) return;
  const route = makeRoute(rng, B, target.f, 4);
  if (route.length < 2) return;
  for (let i = 0; i < n; i++) {
    const first = route[0];
    B.guards.push({
      id: B.guards.length,
      type: 'specialist',
      post: false,
      escort: true,
      route: route.map((w) => ({ ...w, pause: w.pause + 2 })),
      f: first.f,
      x: first.x,
      y: first.y,
      breakAt: null,
    });
  }
}
