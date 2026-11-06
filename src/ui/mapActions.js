// What a crew member can be told to do at a spot on the map. Used by the planner and by live
// orders, so both offer the same choices. Each item produces one or more plan steps.
import { S } from '../planning/plan.js';
import { TILE } from '../buildings/tiles.js';
import { TOOLS } from '../data/tools.js';
import { LOOT_KINDS, CONTAINER_KINDS } from '../data/loot.js';
import { GUARD_TYPES } from '../data/guardTypes.js';
import { lockMethod } from '../buildings/graph.js';

const NEAR = 1.3;
const near = (o, f, x, y, r = NEAR) => o.f === f && Math.hypot(o.x - x, o.y - y) <= r;

function has(member, tool) {
  return (member.loadout?.[tool] ?? 0) > 0;
}

function memberCaps(member) {
  const s = member.stats;
  return {
    pick: has(member, 'lockpicks') ? s.lockpick : 0,
    keycard: has(member, 'badge') ? 2 : 0,
    hack: s.hack,
    thermite: has(member, 'thermite'),
    drill: has(member, 'drill'),
    cut: has(member, 'glasscutter'),
    climb: has(member, 'rope') || s.climb >= 4,
    crawl: true,
    keys: new Set(),
  };
}

function lockText(lock, intel, id) {
  if (!lock || lock.type === 'none') return 'unlocked';
  if (intel && id !== undefined && !intel.locks[id]) return 'lock unknown';
  const lvl = intel?.wrongLocks?.[id] ?? lock.level;
  return `${lock.type} ${lvl}`;
}

const TILE_TIPS = {
  [TILE.COVER]: 'Low furniture. Sneak behind it and anyone further off cannot see you.',
  [TILE.FURNITURE]: 'Tall furniture. Blocks movement and sight.',
  [TILE.STAIRS]: 'Stairs.',
  [TILE.LIFT]: 'A lift. Stops working in a power cut.',
  [TILE.VENT]:
    'A vent. Crew can crawl through, slowly, without bulky loot. Guards cannot follow or see through.',
  [TILE.WINDOW]: 'A window. See through it. With a glass cutter, a way in.',
};

// A short description of what is on a tile, as far as the crew knows. Empty if nothing.
export function describeTile(B, intel, f, x, y) {
  if (x < 0 || y < 0 || x >= B.W || y >= B.H) return '';
  const known = (room) => !intel || intel.rooms.includes(room);
  const parts = [];
  const door = B.doors.find((d) => d.f === f && d.x === x && d.y === y);
  if (door) parts.push(`Door: ${lockText(door.lock, intel, door.id)}.`);
  for (const c of B.containers)
    if (c.f === f && c.x === x && c.y === y && known(c.room))
      parts.push(
        `${CONTAINER_KINDS[c.kind]?.label}: ${c.lock.type === 'none' ? 'not locked' : `${c.lock.type} ${c.lock.level}`}${c.alarmed ? ', wired to the alarm' : ''}.`,
      );
  for (const l of B.loot)
    if (l.f === f && l.x === x && l.y === y && known(l.room))
      parts.push(
        `${l.label}, about $${l.value.toLocaleString('en-US')}, ${l.weight} kg${l.target ? '. The main score' : ''}.`,
      );
  for (const k of B.keys) if (k.f === f && k.x === x && k.y === y && known(k.room)) parts.push(`${k.label}.`);
  for (const p of B.panels)
    if (p.f === f && p.x === x && p.y === y && known(p.room))
      parts.push(
        p.kind === 'alarm'
          ? 'Alarm panel: hack it to kill every sensor.'
          : p.kind === 'breaker'
            ? 'Breaker box: cuts the lights and cameras for a minute.'
            : 'Camera hub: loop every feed, once the monitor is out of the way.',
      );
  for (const c of B.cameras)
    if (c.f === f && c.x === x && c.y === y && (!intel || intel.cameras.includes(c.id)))
      parts.push('A camera. Sweeps on a fixed cycle, and matters only if someone is watching the monitors.');
  for (const s of B.sensors) {
    if (s.f !== f || (intel && !intel.sensors.includes(s.id))) continue;
    if (s.cells?.some(([cx, cy]) => cx === x && cy === y))
      parts.push(
        s.kind === 'plate'
          ? 'Pressure plate. Known plates are routed around.'
          : 'Laser line. Cycles on and off, so time it, or kill it at a panel.',
      );
    if (s.kind === 'motion' && Math.hypot(s.x - x, s.y - y) <= s.radius)
      parts.push('Motion sensor. Anything faster than a sneak sets it off.');
  }
  const z = B.exitZone;
  if (f === z.f && x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h)
    parts.push('The way out. Crew get away once they reach it.');
  for (const e of B.entries)
    if (f === B.ground && e.out.x === x && e.out.y === y && e.kind !== 'window')
      parts.push(`A way in: the ${e.kind}.`);
  const tip = TILE_TIPS[B.floors[f].tiles[y * B.W + x]];
  if (tip && !parts.length && (!intel || known(B.floors[f].room[y * B.W + x]) || intel.exterior))
    parts.push(tip);
  return parts.join(' ');
}

// Sections of { label, steps?: fn(), tip, disabled } for a tile, given what is believed known.
export function actionsAt(op, member, f, x, y, opts = {}) {
  const { B, intel } = op;
  const fl = B.floors[f];
  const tile = fl.tiles[y * B.W + x];
  const mode = opts.mode ?? 'sneak';
  const cautious = opts.cautious ?? mode === 'sneak';
  const stepOpts = { mode, cautious };
  const sections = [];
  const px = x + 0.5;
  const py = y + 0.5;
  const canKnow = (room) => !intel || intel.rooms.includes(room);

  // Doors.
  const doors = B.doors.filter((d) => d.f === f && d.x === x && d.y === y);
  for (const d of doors) {
    const items = [];
    const method = lockMethod(d.lock, memberCaps(member));
    if (d.lock.type !== 'none') {
      items.push({
        label: `Open it (${method ?? 'needs help'})`,
        disabled: !method,
        tip: 'Uses the quietest method this crew member has.',
        steps: () => [S.action('open', `door:${d.id}`, stepOpts)],
      });
      if (has(member, 'thermite'))
        items.push({
          label: 'Burn it with thermite',
          tip: TOOLS.thermite.desc,
          steps: () => [S.action('thermite', `door:${d.id}`, stepOpts)],
        });
      if (has(member, 'drill') && d.lock.type === 'pin')
        items.push({
          label: 'Drill it',
          tip: TOOLS.drill.desc,
          steps: () => [S.action('drill', `door:${d.id}`, stepOpts)],
        });
    }
    sections.push({ title: `Door: ${lockText(d.lock, intel, d.id)}`, items });
  }

  // Loot and containers.
  for (const c of B.containers.filter(
    (o) => near({ f: o.f, x: o.x + 0.5, y: o.y + 0.5 }, f, px, py, 0.8) && canKnow(o.room),
  )) {
    const items = [];
    const inside = B.loot.filter((l) => l.containerId === c.id);
    if (c.lock.type !== 'none') {
      const s = member.stats;
      const can =
        c.lock.type === 'safe'
          ? s.lockpick >= c.lock.level || has(member, 'drill') || has(member, 'thermite')
          : c.lock.type === 'hack'
            ? s.hack >= c.lock.level
            : c.lock.type === 'case'
              ? true
              : has(member, 'lockpicks') || has(member, 'drill');
      items.push({
        label: 'Open it',
        disabled: !can,
        tip: `${CONTAINER_KINDS[c.kind]?.label}: ${c.lock.type} ${c.lock.level}${c.alarmed ? ', wired to the alarm' : ''}`,
        steps: () => [S.action('open', `container:${c.id}`, stepOpts)],
      });
      if (has(member, 'drill') && c.lock.type === 'safe')
        items.push({
          label: 'Drill it',
          tip: TOOLS.drill.desc,
          steps: () => [S.action('drill', `container:${c.id}`, stepOpts)],
        });
      if (has(member, 'thermite') && c.lock.type === 'safe')
        items.push({
          label: 'Burn it with thermite',
          tip: TOOLS.thermite.desc,
          steps: () => [S.action('thermite', `container:${c.id}`, stepOpts)],
        });
    }
    for (const l of inside) {
      items.push({
        label: `Take the ${LOOT_KINDS[l.kind].label.toLowerCase()}${c.lock.type === 'none' ? '' : ' (opens first)'}`,
        tip: `$${l.value.toLocaleString('en-US')}, ${l.weight} kg${l.target ? '. The main score.' : ''}`,
        steps: () => [
          ...(c.lock.type === 'none' ? [] : [S.action('open', `container:${c.id}`, stepOpts)]),
          S.action('grab', `loot:${l.id}`, stepOpts),
        ],
      });
    }
    sections.push({ title: CONTAINER_KINDS[c.kind]?.label ?? 'Container', items });
  }
  for (const l of B.loot.filter((o) => o.containerId === null && o.f === f && o.x === x && o.y === y)) {
    sections.push({
      title: 'Dropped',
      items: [{ label: `Take the ${l.kind}`, steps: () => [S.action('grab', `loot:${l.id}`, stepOpts)] }],
    });
  }

  // Keys.
  for (const k of B.keys.filter((o) => o.f === f && o.x === x && o.y === y && canKnow(o.room))) {
    sections.push({
      title: k.label,
      items: [{ label: 'Take it', steps: () => [S.action('takeKey', `key:${k.id}`, stepOpts)] }],
    });
  }

  // Panels.
  for (const p of B.panels.filter((o) => o.f === f && o.x === x && o.y === y && canKnow(o.room))) {
    const items = [];
    if (p.kind === 'alarm')
      items.push({
        label: 'Disarm the alarm panel',
        disabled: member.stats.hack < p.level,
        tip: `Level ${p.level}. Kills every sensor and slows the police response.`,
        steps: () => [S.action('disarm', `panel:${p.id}`, stepOpts)],
      });
    if (p.kind === 'cameraHub')
      items.push({
        label: 'Loop every camera',
        tip: 'Only once the monitor is out of the way.',
        steps: () => [S.action('loopAll', `panel:${p.id}`, stepOpts)],
      });
    if (p.kind === 'breaker')
      items.push({
        label: 'Pull the breaker',
        tip: 'Lights, cameras and sensors die for a minute. Someone will come to see why.',
        steps: () => [S.action('breaker', `panel:${p.id}`, stepOpts)],
      });
    sections.push({
      title: `${p.kind === 'alarm' ? 'Alarm panel' : p.kind === 'breaker' ? 'Breaker box' : 'Camera hub'}`,
      items,
    });
  }

  // Cameras.
  for (const c of B.cameras.filter(
    (o) => o.f === f && o.x === x && o.y === y && (!intel || intel.cameras.includes(o.id)),
  )) {
    sections.push({
      title: `Camera ${c.id + 1}`,
      items: [
        {
          label: 'Loop this feed',
          disabled: !has(member, 'loopbox'),
          tip: TOOLS.loopbox.desc,
          steps: () => [S.action('loop', `camera:${c.id}`, stepOpts)],
        },
      ],
    });
  }

  // Guards, by where the preview shows them right now.
  for (const g of opts.guards ?? []) {
    if (!near(g, f, px, py, 1.5)) continue;
    const items = [
      {
        label: 'Take them down',
        tip: 'Best from behind. Leaves a body, and they miss their next radio call.',
        steps: () => [S.action('ko', `guard:${g.id}`, { ...stepOpts, cautious: false })],
      },
      {
        label: 'Tranquillise',
        disabled: !has(member, 'tranq'),
        tip: TOOLS.tranq.desc,
        steps: () => [S.action('tranq', `guard:${g.id}`, { ...stepOpts, cautious: false })],
      },
      {
        label: 'Tie them up',
        tip: 'They stay down until someone finds them.',
        steps: () => [S.action('tie', `guard:${g.id}`, stepOpts)],
      },
      {
        label: 'Hide the body',
        tip: 'No body, no clue. They still miss their radio call.',
        steps: () => [S.action('hide', `guard:${g.id}`, stepOpts)],
      },
      {
        label: 'Take their keycard',
        tip: `Level ${g.keycardLevel ?? GUARD_TYPES[g.type]?.keycard}.`,
        steps: () => [S.action('takeKeycard', `guard:${g.id}`, stepOpts)],
      },
      {
        label: 'Take their radio',
        tip: 'A face can answer their check-ins for them.',
        steps: () => [S.action('takeRadio', `guard:${g.id}`, stepOpts)],
      },
    ];
    sections.push({ title: `${GUARD_TYPES[g.type]?.label ?? 'Guard'} ${g.id + 1}`, items });
  }

  // Ways in, from the street.
  const entries = B.entries.filter((e) => {
    if (f === B.ground && Math.hypot(e.out.x - x, e.out.y - y) <= 1.1) return true;
    return (
      e.f === f &&
      Math.hypot(e.x - x, e.y - y) <= 1.1 &&
      e.kind !== 'front' &&
      e.kind !== 'staff' &&
      e.kind !== 'loading'
    );
  });
  if (entries.length) {
    sections.push({
      title: 'Way in',
      items: entries.slice(0, 4).map((e) => ({
        label: `Go in by the ${e.kind}${e.f !== B.ground ? ` (floor ${B.floors[e.f].z})` : ''}`,
        tip: e.requires.length ? `Needs: ${e.requires.join(', ')}.` : 'Through a door: it may need opening.',
        steps: () => [S.enter(e.id, stepOpts)],
      })),
    });
  }

  // Throwing things at a spot.
  const throwable = [
    ['distract', 'noisemaker', 'Throw a noise-maker here'],
    ['smoke', 'smoke', 'Throw smoke here'],
    ['emp', 'emp', 'Set off an EMP here'],
    ['jam', 'jammer', 'Plant a radio jammer here'],
  ].filter(([, tool]) => has(member, tool));
  if (throwable.length && tile !== TILE.VOID) {
    sections.push({
      title: 'Tools',
      items: throwable.map(([action, tool, label]) => ({
        label: `${label} (${member.loadout[tool]})`,
        tip: TOOLS[tool].desc,
        steps: () => [S.action(action, { f, x, y }, { ...stepOpts, cautious: false })],
      })),
    });
  }

  // Plain movement last, since it is always there.
  const z = B.exitZone;
  if (f === z.f && x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h) {
    sections.unshift({
      title: 'The van',
      items: [
        {
          label: 'Leave, job done',
          tip: 'Crew members get away once they reach the van.',
          steps: () => [S.exit(mode, { cautious })],
        },
      ],
    });
  }
  const walkable =
    tile === TILE.FLOOR ||
    tile === TILE.OUTSIDE ||
    tile === TILE.STAIRS ||
    tile === TILE.LIFT ||
    tile === TILE.ROOF ||
    tile === TILE.DOOR ||
    tile === TILE.VENT;
  if (walkable) {
    sections.push({
      title: 'Move',
      items: [
        {
          label: 'Sneak here',
          tip: 'Slow and quiet. Watches guards and cameras, and waits or backs off when it has to.',
          steps: () => [S.move(f, x, y, 'sneak', { cautious: true })],
        },
        {
          label: 'Walk here',
          tip: 'Normal pace, still watching for trouble.',
          steps: () => [S.move(f, x, y, 'walk', { cautious: true })],
        },
        {
          label: 'Run here',
          tip: 'Fast, loud and reckless. Ignores what it sees.',
          steps: () => [S.move(f, x, y, 'run', { cautious: false })],
        },
      ],
    });
  }
  return sections;
}
