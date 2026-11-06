// The plan format. A plan has one lane per crew member. A lane is an ordered list of steps,
// each of which waits for its trigger and then does one thing. Named branches hold alternative
// step lists that contingencies jump to. sanitizePlan makes any input safe to run: anything
// the sim cannot understand is dropped, with a warning for the UI.
const PLAN_VERSION = 1;
export const STEP_KINDS = ['move', 'wait', 'action', 'signal', 'follow', 'exit', 'enter'];
export const TRIGGER_KINDS = ['now', 'at', 'signal', 'clear', 'guardLeaves', 'cameraAway', 'after'];
export const CONTINGENCY_EVENTS = ['spotted', 'alarm', 'police', 'teammateDown', 'stepFailed'];
export const MODES = ['sneak', 'walk', 'run'];
export const ACTIONS = [
  'open',
  'pick',
  'hack',
  'crack',
  'drill',
  'thermite',
  'cut',
  'smash',
  'keycard',
  'badge',
  'key',
  'grab',
  'takeKey',
  'takeKeycard',
  'takeRadio',
  'ko',
  'tranq',
  'tie',
  'hide',
  'loop',
  'disarm',
  'loopAll',
  'breaker',
  'emp',
  'smoke',
  'jam',
  'distract',
  'disguise',
  'drop',
];

const MAX_STEPS = 400;
let nextId = 1;
const stepId = () => `s${nextId++}`;

export function createPlan(level, memberIds) {
  const lanes = {};
  for (const id of memberIds) lanes[id] = { steps: [], branches: {}, contingencies: [] };
  return { version: PLAN_VERSION, level, crew: memberIds.slice(), lanes };
}

// Step builders. Used by the UI, the solver, the bots and tests.
export const S = {
  move: (f, x, y, mode = 'sneak', opts = {}) => ({
    id: stepId(),
    kind: 'move',
    target: { f, x, y },
    mode,
    cautious: opts.cautious ?? mode === 'sneak',
    autoOpen: opts.autoOpen ?? true,
    trigger: opts.trigger ?? { kind: 'now' },
    ...opts,
  }),
  action: (action, target, opts = {}) => ({
    id: stepId(),
    kind: 'action',
    action,
    target: typeof target === 'string' ? { ref: target } : target,
    mode: opts.mode ?? 'sneak',
    trigger: opts.trigger ?? { kind: 'now' },
    ...opts,
  }),
  wait: (trigger, seconds = 0, opts = {}) => ({
    id: stepId(),
    kind: 'wait',
    seconds,
    trigger: trigger ?? { kind: 'now' },
    ...opts,
  }),
  signal: (name, opts = {}) => ({
    id: stepId(),
    kind: 'signal',
    signal: name,
    trigger: opts.trigger ?? { kind: 'now' },
    ...opts,
  }),
  follow: (member, until, opts = {}) => ({
    id: stepId(),
    kind: 'follow',
    member,
    until,
    mode: opts.mode ?? 'sneak',
    trigger: opts.trigger ?? { kind: 'now' },
    ...opts,
  }),
  exit: (mode = 'sneak', opts = {}) => ({
    id: stepId(),
    kind: 'exit',
    mode,
    cautious: opts.cautious ?? mode === 'sneak',
    autoOpen: true,
    trigger: opts.trigger ?? { kind: 'now' },
    ...opts,
  }),
  enter: (entry, opts = {}) => ({
    id: stepId(),
    kind: 'enter',
    entry,
    mode: opts.mode ?? 'sneak',
    cautious: true,
    autoOpen: true,
    trigger: opts.trigger ?? { kind: 'now' },
    ...opts,
  }),
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function cleanTrigger(t, warn) {
  if (!t || typeof t !== 'object' || !TRIGGER_KINDS.includes(t.kind)) {
    if (t !== undefined) warn('Unknown trigger replaced with "now".');
    return { kind: 'now' };
  }
  const out = { kind: t.kind };
  if ('value' in t && (isNum(t.value) || typeof t.value === 'string')) out.value = t.value;
  if (isNum(t.guard)) out.guard = t.guard;
  if (isNum(t.camera)) out.camera = t.camera;
  if (isNum(t.room)) out.room = t.room;
  if (t.tile && isNum(t.tile.x) && isNum(t.tile.y) && isNum(t.tile.f))
    out.tile = { f: t.tile.f, x: t.tile.x, y: t.tile.y };
  return out;
}

function validTile(B, f, x, y) {
  return (
    Number.isInteger(f) &&
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    f >= 0 &&
    f < B.floors.length &&
    x >= 0 &&
    y >= 0 &&
    x < B.W &&
    y < B.H
  );
}

function cleanTarget(step, B) {
  const t = step.target;
  if (!t || typeof t !== 'object') return null;
  if (typeof t.ref === 'string') return t.ref ? { ref: t.ref.slice(0, 40) } : null;
  if (validTile(B, t.f, t.x, t.y)) return { f: t.f, x: t.x, y: t.y };
  return null;
}

function cleanStep(raw, B, warn) {
  if (!raw || typeof raw !== 'object' || !STEP_KINDS.includes(raw.kind)) {
    warn('Dropped a step of unknown kind.');
    return null;
  }
  const s = {
    id: typeof raw.id === 'string' ? raw.id.slice(0, 40) : stepId(),
    kind: raw.kind,
    trigger: cleanTrigger(raw.trigger, warn),
  };
  if (MODES.includes(raw.mode)) s.mode = raw.mode;
  if (raw.cautious !== undefined) s.cautious = !!raw.cautious;
  if (raw.autoOpen !== undefined) s.autoOpen = !!raw.autoOpen;
  if (isNum(raw.timeout) && raw.timeout > 0) s.timeout = raw.timeout;
  if (typeof raw.onFail === 'string') s.onFail = raw.onFail.slice(0, 40);
  if (typeof raw.label === 'string') s.label = raw.label.slice(0, 80);
  switch (raw.kind) {
    case 'move':
      s.target = cleanTarget(raw, B);
      if (!s.target || s.target.ref) return (warn('Dropped a move with a bad destination.'), null);
      break;
    case 'action':
      if (!ACTIONS.includes(raw.action)) return (warn(`Dropped unknown action ${raw.action}.`), null);
      s.action = raw.action;
      s.target = cleanTarget(raw, B);
      break;
    case 'wait':
      s.seconds = isNum(raw.seconds) ? Math.max(0, Math.min(3600, raw.seconds)) : 0;
      break;
    case 'signal':
      if (typeof raw.signal !== 'string') return (warn('Dropped a signal with no name.'), null);
      s.signal = raw.signal.slice(0, 40);
      break;
    case 'follow':
      if (typeof raw.member !== 'string') return (warn('Dropped a follow with no target.'), null);
      s.member = raw.member;
      if (typeof raw.until === 'string') s.until = raw.until.slice(0, 40);
      break;
    case 'enter':
      if (!Number.isInteger(raw.entry) || raw.entry < 0 || raw.entry >= B.entries.length)
        return (warn('Dropped an entry that does not exist.'), null);
      s.entry = raw.entry;
      break;
    default:
      break;
  }
  return s;
}

// New steps must never reuse an id from a plan that was just loaded.
function reserveIds(list) {
  for (const s of list) {
    const n = Number(/^s(\d+)$/.exec(s.id)?.[1]);
    if (n >= nextId) nextId = n + 1;
  }
}

function cleanSteps(list, B, warn) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list.slice(0, MAX_STEPS)) {
    const s = cleanStep(raw, B, warn);
    if (s) out.push(s);
  }
  if (list.length > MAX_STEPS) warn(`Lane cut to ${MAX_STEPS} steps.`);
  return out;
}

export function sanitizePlan(plan, B, members) {
  const warnings = [];
  const warn = (m) => warnings.push(m);
  const ids = new Set(members.map((m) => m.id));
  const lanes = {};
  const source =
    plan && typeof plan === 'object' && plan.lanes && typeof plan.lanes === 'object' ? plan.lanes : {};
  for (const id of ids) {
    const raw = source[id] && typeof source[id] === 'object' ? source[id] : {};
    const branches = {};
    if (raw.branches && typeof raw.branches === 'object') {
      for (const [name, list] of Object.entries(raw.branches).slice(0, 32))
        branches[String(name).slice(0, 40)] = cleanSteps(list, B, warn);
    }
    const contingencies = [];
    for (const c of Array.isArray(raw.contingencies) ? raw.contingencies.slice(0, 16) : []) {
      if (c && CONTINGENCY_EVENTS.includes(c.on) && typeof c.branch === 'string' && branches[c.branch])
        contingencies.push({ on: c.on, branch: c.branch });
      else warn('Dropped a contingency with no matching branch.');
    }
    lanes[id] = { steps: cleanSteps(raw.steps, B, warn), branches, contingencies };
    if (raw.start && validTile(B, raw.start.f, raw.start.x, raw.start.y))
      lanes[id].start = { f: raw.start.f, x: raw.start.x, y: raw.start.y };
    for (const list of [lanes[id].steps, ...Object.values(branches)]) reserveIds(list);
  }
  return { plan: { version: PLAN_VERSION, level: plan?.level ?? null, crew: [...ids], lanes }, warnings };
}
