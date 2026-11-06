// Saving: everything persistent is one JSON document with a version and a checksum. Loading
// never trusts it: anything malformed is repaired where safe and rejected otherwise, with a
// message for the player. Storage access is injected so this stays headless.
import { hashString } from '../sim/rng.js';
import { CAMPAIGN_VERSION } from '../campaign/campaign.js';
import { createIntel } from '../campaign/casing.js';
import { STAT_NAMES } from './schema.js';

const SAVE_VERSION = 1;
const SAVE_KEY = 'quiet-hands-save';
const MAX_SAVE_CHARS = 8_000_000;

function defaultSettings() {
  return {
    palette: 'standard',
    speed: 1,
    volume: 0.7,
    showCones: true,
    showNoise: true,
    showAllGuards: false,
    hardMode: false,
    reducedMotion: false,
    keys: { pause: ' ', speedUp: '=', speedDown: '-', floorUp: 'e', floorDown: 'q', undo: 'z', redo: 'y' },
  };
}

export function defaultSave() {
  return {
    version: SAVE_VERSION,
    campaign: null,
    settings: defaultSettings(),
    plans: {},
    levels: [],
    achievements: [],
    dailyBest: {},
    tutorialDone: [],
  };
}

export function serialize(save) {
  const body = JSON.stringify(save);
  return JSON.stringify({ app: 'quiet-hands', sum: hashString(body), body });
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v, lo, hi, dflt) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt;
const str = (v, dflt = '', max = 200) => (typeof v === 'string' ? v.slice(0, max) : dflt);

function cleanMember(m) {
  if (!isObj(m) || typeof m.id !== 'string' || typeof m.role !== 'string') return null;
  const stats = {};
  for (const k of STAT_NAMES) stats[k] = num(m.stats?.[k], 1, 5, 1);
  const loadout = {};
  if (isObj(m.loadout))
    for (const [k, v] of Object.entries(m.loadout)) loadout[str(k, 'x', 30)] = num(v, 0, 999, 0);
  return {
    id: str(m.id, 'x', 30),
    name: str(m.name, 'Unknown', 60),
    role: str(m.role, 'muscle', 30),
    stats,
    quirks: Array.isArray(m.quirks) ? m.quirks.filter((q) => typeof q === 'string').slice(0, 6) : [],
    history: str(m.history),
    cost: num(m.cost, 0, 1e7, 1000),
    cut: num(m.cut, 0, 1, 0.1),
    loyalty: num(m.loyalty, 0, 100, 50),
    trust: num(m.trust, 0, 100, 50),
    stress: 0,
    injury: num(m.injury, 0, 3, 0),
    fatigue: num(m.fatigue, 0, 100, 0),
    jobs: num(m.jobs, 0, 1e5, 0),
    loadout,
  };
}

function cleanIntel(v) {
  const base = createIntel();
  if (!isObj(v)) return base;
  const ints = (a) => (Array.isArray(a) ? a.filter(Number.isInteger).slice(0, 5000) : []);
  base.rooms = ints(v.rooms);
  base.cameras = ints(v.cameras);
  base.sensors = ints(v.sensors);
  base.loot = ints(v.loot);
  base.staleGuards = ints(v.staleGuards);
  if (isObj(v.guards))
    for (const [k, g] of Object.entries(v.guards)) if (Number.isInteger(+k)) base.guards[k] = num(g, 0, 2, 0);
  if (isObj(v.locks))
    for (const [k] of Object.entries(v.locks)) if (Number.isInteger(+k)) base.locks[k] = true;
  if (isObj(v.wrongLocks))
    for (const [k, l] of Object.entries(v.wrongLocks))
      if (Number.isInteger(+k)) base.wrongLocks[k] = num(l, 1, 5, 1);
  if (isObj(v.used))
    for (const [k, u] of Object.entries(v.used)) base.used[str(k, 'x', 30)] = num(u, 0, 1000, 0);
  base.schedule = !!v.schedule;
  base.exterior = !!v.exterior;
  base.staleLayout = !!v.staleLayout;
  base.notes = Array.isArray(v.notes) ? v.notes.filter((n) => typeof n === 'string').slice(-40) : [];
  return base;
}

function cleanJob(j) {
  if (!isObj(j) || typeof j.seed !== 'string' || typeof j.type !== 'string') return null;
  return {
    id: str(j.id, 'j0', 30),
    name: str(j.name, 'Unknown target', 80),
    type: str(j.type, 'bank', 30),
    difficulty: num(j.difficulty, 0, 3, 0),
    modifiers: Array.isArray(j.modifiers) ? j.modifiers.filter((m) => typeof m === 'string').slice(0, 6) : [],
    seed: j.seed.slice(0, 200),
    deadline: num(j.deadline, 0, 1e6, 1),
    intel: cleanIntel(j.intel),
    alerted: !!j.alerted,
    tipFromBoss: !!j.tipFromBoss,
    rivalInterest: !!j.rivalInterest,
  };
}

export function cleanCampaign(c) {
  if (!isObj(c)) return null;
  if (typeof c.seed !== 'string') return null;
  const list = (a, f) => (Array.isArray(a) ? a.map(f).filter(Boolean) : []);
  const out = {
    version: CAMPAIGN_VERSION,
    seed: c.seed.slice(0, 100),
    counter: num(c.counter, 0, 1e9, 0),
    day: num(c.day, 1, 1e6, 1),
    funds: num(c.funds, -1e9, 1e10, 0),
    heat: num(c.heat, 0, 100, 0),
    rep: num(c.rep, 0, 1e6, 0),
    hardMode: !!c.hardMode,
    crew: list(c.crew, cleanMember),
    pool: list(c.pool, cleanMember),
    jobs: list(c.jobs, cleanJob),
    done: Array.isArray(c.done) ? c.done.filter(isObj).slice(-200) : [],
    safehouse: {},
    tools: {},
    achievements: Array.isArray(c.achievements) ? c.achievements.filter((a) => typeof a === 'string') : [],
    log: Array.isArray(c.log) ? c.log.filter(isObj).slice(0, 60) : [],
    boss: {
      name: str(c.boss?.name, 'The Boss', 60),
      debt: num(c.boss?.debt, 0, 1e9, 0),
      favour: num(c.boss?.favour, 0, 1e6, 0),
    },
    rivals: Array.isArray(c.rivals)
      ? c.rivals
          .filter(isObj)
          .slice(0, 8)
          .map((r) => ({
            name: str(r.name, 'Rival', 60),
            rep: num(r.rep, 0, 1e6, 0),
            progress: num(r.progress, 0, 100, 0),
          }))
      : [],
    nextMember: num(c.nextMember, 1, 1e9, 1000),
    nextJob: num(c.nextJob, 1, 1e9, 1000),
    consequences: {
      alertedTypes: Array.isArray(c.consequences?.alertedTypes)
        ? c.consequences.alertedTypes.filter((t) => typeof t === 'string')
        : [],
    },
  };
  for (const k of ['workshop', 'medbay', 'planning', 'lawyer'])
    out.safehouse[k] = num(c.safehouse?.[k], 0, 2, 0);
  return out;
}

function cleanSettings(s) {
  const d = defaultSettings();
  if (!isObj(s)) return d;
  d.palette = ['standard', 'deuteranopia', 'tritanopia', 'highContrast'].includes(s.palette)
    ? s.palette
    : d.palette;
  d.speed = num(s.speed, 0.5, 16, 1);
  d.volume = num(s.volume, 0, 1, 0.7);
  for (const k of ['showCones', 'showNoise', 'showAllGuards', 'hardMode', 'reducedMotion'])
    if (typeof s[k] === 'boolean') d[k] = s[k];
  if (isObj(s.keys))
    for (const k of Object.keys(d.keys))
      if (typeof s.keys[k] === 'string' && s.keys[k].length <= 12 && s.keys[k].length > 0)
        d.keys[k] = s.keys[k];
  return d;
}

// Parse and validate. Returns { ok, save, warnings } or { ok: false, reason }.
export function deserialize(text) {
  if (typeof text !== 'string' || text.length === 0) return { ok: false, reason: 'Empty save.' };
  if (text.length > MAX_SAVE_CHARS) return { ok: false, reason: 'Save file is too large.' };
  let wrap;
  try {
    wrap = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'That is not a save file.' };
  }
  if (!isObj(wrap) || wrap.app !== 'quiet-hands' || typeof wrap.body !== 'string')
    return { ok: false, reason: 'That is not a Quiet Hands save.' };
  const warnings = [];
  if (hashString(wrap.body) !== wrap.sum)
    warnings.push('Checksum did not match: the save was edited or damaged. Loaded what could be salvaged.');
  let raw;
  try {
    raw = JSON.parse(wrap.body);
  } catch {
    return { ok: false, reason: 'The save is damaged beyond repair.' };
  }
  if (!isObj(raw)) return { ok: false, reason: 'The save is damaged beyond repair.' };
  if (typeof raw.version !== 'number' || raw.version > SAVE_VERSION)
    return { ok: false, reason: 'This save is from a newer version of the game.' };
  const save = defaultSave();
  if (raw.campaign !== null && raw.campaign !== undefined) {
    save.campaign = cleanCampaign(raw.campaign);
    if (!save.campaign) warnings.push('The campaign could not be recovered.');
  }
  save.settings = cleanSettings(raw.settings);
  if (isObj(raw.plans)) {
    for (const [k, p] of Object.entries(raw.plans).slice(0, 200))
      if (isObj(p)) save.plans[str(k, 'x', 200)] = p;
  }
  save.levels = Array.isArray(raw.levels) ? raw.levels.filter(isObj).slice(0, 100) : [];
  save.achievements = Array.isArray(raw.achievements)
    ? raw.achievements.filter((a) => typeof a === 'string').slice(0, 100)
    : [];
  if (isObj(raw.dailyBest))
    save.dailyBest = Object.fromEntries(
      Object.entries(raw.dailyBest)
        .filter(([, v]) => isObj(v))
        .slice(-60),
    );
  save.tutorialDone = Array.isArray(raw.tutorialDone)
    ? raw.tutorialDone.filter(Number.isInteger).slice(0, 20)
    : [];
  return { ok: true, save, warnings };
}

// storage is anything with getItem/setItem. A full or blocked store never crashes the game.
export function writeSave(storage, save) {
  try {
    storage.setItem(SAVE_KEY, serialize(save));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: `Could not save: ${e.message}` };
  }
}

export function readSave(storage) {
  let text;
  try {
    text = storage.getItem(SAVE_KEY);
  } catch {
    return {
      ok: true,
      save: defaultSave(),
      warnings: ['Browser storage is blocked, so progress will not be kept.'],
    };
  }
  if (!text) return { ok: true, save: defaultSave(), warnings: [] };
  const r = deserialize(text);
  if (!r.ok)
    return {
      ok: true,
      save: defaultSave(),
      warnings: [`Could not read your save: ${r.reason}`],
      corrupt: text,
    };
  return r;
}
