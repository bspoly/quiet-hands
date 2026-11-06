// Explains a finished run from its event log. Everything the crew was caught by has a visible
// cause, so the review can say exactly what gave them away, in order.
import { GUARD_TYPES } from '../data/guardTypes.js';

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function who(world, id) {
  return world.crew.find((c) => c.id === id)?.member.name ?? id;
}

function guardName(world, id) {
  const g = world.guards[id];
  return g ? `${GUARD_TYPES[g.type]?.label ?? 'Guard'} ${id + 1}` : `Guard ${id}`;
}

// Turn one event into a sentence for the review, or null if it is not worth reporting.
export function describeEvent(world, e) {
  switch (e.type) {
    case 'spotted':
      if (e.by === 'camera') return null;
      return `${guardName(world, e.guard)} spotted ${who(world, e.crew)} from ${e.dist?.toFixed(1)} tiles (${e.focused ? 'looking straight at them' : 'in the corner of their eye'}, ${e.posture}, ${describeLight(e.light)}).`;
    case 'cameraSpotted':
      return e.watched
        ? `Camera ${e.actor + 1} caught ${who(world, e.target)} and the monitor saw it.`
        : `Camera ${e.actor + 1} recorded ${who(world, e.target)} with nobody watching. That is evidence for later.`;
    case 'sensorTripped':
      return `${who(world, e.target)} tripped a ${e.kind} sensor${e.silent ? ' wired to a silent alarm' : ''}.`;
    case 'clue':
      return `${guardName(world, e.actor)} noticed ${clueName(e.kind)}.`;
    case 'alarm':
      return `The alarm went off (${e.reason}).`;
    case 'policeCalled':
      return `Police called${e.silent ? ' silently' : ''}: arriving in ${Math.round(e.eta)} s.`;
    case 'policeArrived':
      return `${e.units} police units arrived.`;
    case 'lockdown':
      return 'The building locked down: keycard doors sealed.';
    case 'captured':
      return `${guardName(world, e.actor)} caught ${who(world, e.target)}.`;
    case 'radioMissed':
      return `${guardName(world, e.actor)} missed a radio check-in.`;
    case 'dispatch':
      return `The dispatcher sent ${guardName(world, e.actor)} to check on ${dispatchName(e.kind)}.`;
    case 'civilianPanic':
      return 'A civilian saw the crew and panicked.';
    case 'panic':
      return `${who(world, e.actor)} ${e.kind === 'freeze' ? 'froze under pressure' : 'lost their nerve and ran'}.`;
    case 'stepFailed':
      return `${who(world, e.actor)} could not finish a step: ${e.reason}.`;
    case 'guardDown':
      return `${guardName(world, e.actor)} went down (${e.kind}).`;
    case 'lootTaken':
      return `${who(world, e.actor)} took the ${e.kind} worth $${e.value.toLocaleString('en-US')}.`;
    case 'escaped':
      return `${who(world, e.actor)} got out.`;
    default:
      return null;
  }
}

function describeLight(light) {
  if (light === undefined) return 'unknown light';
  if (light < 0.2) return 'in darkness';
  if (light < 0.5) return 'in dim light';
  return 'in good light';
}

function clueName(kind) {
  return (
    {
      body: 'a body',
      openDoor: 'a door that should have been closed',
      missingLoot: 'something missing from its place',
      brokenGlass: 'broken glass',
      cutWindow: 'a cut window',
      scorch: 'a thermite scorch',
    }[kind] ?? kind
  );
}

function dispatchName(kind) {
  return (
    {
      missedRadio: 'a missed radio call',
      camera: 'something on camera',
      cameraDark: 'a dead camera',
      cameraGlitch: 'a glitching camera',
      noise: 'a noise',
      powerCut: 'the power cut',
      body: 'a body on camera',
    }[kind] ?? kind
  );
}

// The first thing that went wrong: the moment the plan started to come apart.
const CAUSE_TYPES = new Set([
  'spotted',
  'sensorTripped',
  'clue',
  'alarm',
  'policeCalled',
  'captured',
  'stepFailed',
  'civilianPanic',
  'panic',
  'cameraClue',
]);

export function firstCause(world) {
  const e = world.events.find((ev) => CAUSE_TYPES.has(ev.type));
  if (!e) return null;
  const member = e.crew ?? e.target ?? (e.type === 'stepFailed' || e.type === 'panic' ? e.actor : null);
  const m = world.crew.find((c) => c.id === member);
  const step = e.step ?? m?.stepLabel ?? null;
  const key = causeKey(e);
  return {
    key,
    text: causeText(e),
    t: e.t,
    member,
    step,
    stepId: e.stepId ?? m?.stepId ?? null,
    f: e.f,
    x: e.x,
    y: e.y,
  };
}

function causeKey(e) {
  switch (e.type) {
    case 'spotted':
      return e.by === 'camera' ? `camera-${e.camera}` : `guard-${e.guard}`;
    case 'sensorTripped':
      return `sensor-${e.kind}`;
    case 'clue':
      return `clue-${e.kind}`;
    case 'stepFailed':
      return `step-${e.reason}`;
    default:
      return e.type;
  }
}

function causeText(e) {
  switch (e.type) {
    case 'spotted':
      return e.by === 'camera'
        ? `Camera ${e.camera + 1} sees the crew`
        : `Guard ${e.guard + 1} spots the crew`;
    case 'sensorTripped':
      return `A ${e.kind} sensor is tripped`;
    case 'clue':
      return `A guard notices ${clueName(e.kind)}`;
    case 'stepFailed':
      return `A step fails: ${e.reason}`;
    case 'civilianPanic':
      return 'A civilian raises the alarm';
    case 'panic':
      return 'A crew member cracks under stress';
    case 'captured':
      return 'A crew member is caught';
    case 'alarm':
      return `The alarm goes off: ${e.reason}`;
    case 'policeCalled':
      return 'Somebody calls the police';
    default:
      return e.type;
  }
}

// The whole story, for the review screen.
export function explainRun(world) {
  const lines = [];
  for (const e of world.events) {
    const text = describeEvent(world, e);
    if (text)
      lines.push({
        t: e.t,
        clock: clock(e.t),
        type: e.type,
        text,
        f: e.f,
        x: e.x,
        y: e.y,
        severity: severityOf(e),
      });
  }
  const cause = firstCause(world);
  return {
    lines,
    cause,
    headline: headline(world, cause),
  };
}

function severityOf(e) {
  if (['captured', 'alarm', 'policeArrived', 'lockdown'].includes(e.type)) return 3;
  if (['spotted', 'sensorTripped', 'policeCalled', 'panic', 'stepFailed', 'civilianPanic'].includes(e.type))
    return 2;
  if (['clue', 'dispatch', 'radioMissed', 'cameraSpotted', 'guardDown'].includes(e.type)) return 1;
  return 0;
}

function headline(world, cause) {
  const o = world.outcome;
  if (!o) return 'Still running.';
  if (o.ghost) return 'A ghost run. Nobody will ever know you were there.';
  if (o.clean) return 'Clean: no alarm, no police, nobody saw you.';
  if (!cause) return 'The job ended without incident, but also without the score.';
  return `What gave you away: ${cause.text.charAt(0).toLowerCase()}${cause.text.slice(1)} at ${clock(cause.t)}.`;
}

// Guard state over time for the review's swim lanes.
export function guardStateTimeline(world) {
  const out = world.guards.map((g) => ({ id: g.id, type: g.type, spans: [] }));
  const current = world.guards.map(() => ({ state: null, from: 0 }));
  for (const e of world.events) {
    if (e.type !== 'stateChange') continue;
    const c = current[e.actor];
    const lane = out[e.actor];
    if (!c || !lane) continue;
    lane.spans.push({ state: c.state ?? e.from, from: c.from, to: e.t });
    c.state = e.to;
    c.from = e.t;
  }
  world.guards.forEach((g, i) => {
    const c = current[i];
    out[i].spans.push({ state: c.state ?? g.state, from: c.from, to: world.t });
  });
  return out;
}
