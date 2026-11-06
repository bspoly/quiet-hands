// The campaign: linked jobs, a growing crew, a safehouse, funds, heat, rivals and a crime
// boss. All plain data, so it saves as JSON. Every function takes the campaign and mutates it.
import { createRng } from '../sim/rng.js';
import { generateMember } from '../crew/members.js';
import { ROLE_IDS, QUIRKS } from '../data/roles.js';
import { BUILDING_TYPE_IDS } from '../data/buildingTypes.js';
import { MODIFIER_IDS } from '../data/modifiers.js';
import { BOSS_NAMES, RIVAL_NAMES, TARGET_NAMES } from '../data/names.js';
import { T } from '../data/tunables.js';
import { TOOLS } from '../data/tools.js';
import { createIntel } from './casing.js';

export const CAMPAIGN_VERSION = 1;
const START_FUNDS = 22000;
const START_CREW = ['planner', 'safecracker', 'climber'];
const POOL_SIZE = 5;
const JOB_COUNT = 3;
const REP_FOR_DIFFICULTY = [0, 15, 50, 110];
const REP_RICH_TYPES = { casino: 15, lab: 15, embassy: 50, train: 50 };
const DEADLINE = [4, 8];
const FATIGUE_PER_JOB = 25;
const RECOVER_PER_DAY = 12;
const INJURY_DAYS = 6;
const BAIL_COST = 12000;
const LOW_LOYALTY = 25;
const LOYALTY_PER_GOOD_JOB = 6;
const MAX_LOG = 60;

export const UPGRADES = {
  workshop: { label: 'Workshop', desc: 'Tools cost 25% less per level.', cost: [8000, 18000] },
  medbay: {
    label: 'Back-room doctor',
    desc: 'Injuries and fatigue heal faster per level.',
    cost: [6000, 14000],
  },
  planning: {
    label: 'Planning room',
    desc: 'Stress tests run twice the simulations per level.',
    cost: [7000, 16000],
  },
  lawyer: {
    label: 'Tame lawyer',
    desc: 'Heat decays faster and bail costs less per level.',
    cost: [10000, 22000],
  },
};

function rngFor(c, label) {
  c.counter = (c.counter ?? 0) + 1;
  return createRng(`${c.seed}/${label}/${c.counter}`);
}

function logLine(c, text) {
  c.log.unshift({ day: c.day, text });
  c.log.length = Math.min(c.log.length, MAX_LOG);
}

export function newCampaign(seed = 'campaign', { hardMode = false } = {}) {
  const c = {
    version: CAMPAIGN_VERSION,
    seed: String(seed),
    counter: 0,
    day: 1,
    funds: START_FUNDS,
    heat: 0,
    rep: 0,
    hardMode,
    crew: [],
    pool: [],
    jobs: [],
    done: [],
    safehouse: { workshop: 0, medbay: 0, planning: 0, lawyer: 0 },
    tools: {},
    achievements: [],
    log: [],
    boss: null,
    rivals: [],
    nextMember: 1,
    nextJob: 1,
    consequences: { alertedTypes: [] },
  };
  const rng = rngFor(c, 'start');
  c.boss = { name: rng.pick(BOSS_NAMES), debt: 15000, favour: 0 };
  c.rivals = rng
    .shuffle(RIVAL_NAMES.slice())
    .slice(0, 2)
    .map((name) => ({ name, rep: rng.int(5, 25), progress: 0 }));
  for (const role of START_CREW) c.crew.push(generateMember(rng, role, `m${c.nextMember++}`));
  refreshPool(c);
  refreshJobs(c);
  logLine(
    c,
    `${c.boss.name} fronted you $${c.boss.debt.toLocaleString('en-US')}. They will want it back with interest.`,
  );
  return c;
}

export function refreshPool(c) {
  const rng = rngFor(c, 'pool');
  c.pool = [];
  for (let i = 0; i < POOL_SIZE; i++)
    c.pool.push(generateMember(rng, rng.pick(ROLE_IDS), `m${c.nextMember++}`));
}

export function maxDifficulty(c) {
  let d = 0;
  REP_FOR_DIFFICULTY.forEach((need, i) => {
    if (c.rep >= need) d = i;
  });
  return d;
}

function makeJob(c, rng, difficulty, type) {
  const name = rng.pick(TARGET_NAMES[type]);
  const mods = [];
  if (rng.chance(0.45)) mods.push(rng.pick(MODIFIER_IDS));
  if (difficulty >= 2 && rng.chance(0.3)) {
    const extra = rng.pick(MODIFIER_IDS);
    if (!mods.includes(extra)) mods.push(extra);
  }
  // Heat tightens security on the next job in the same line of work.
  const alerted = c.consequences.alertedTypes.includes(type);
  return {
    id: `j${c.nextJob++}`,
    name,
    type,
    difficulty: Math.min(3, difficulty + (alerted ? 1 : 0)),
    modifiers: mods,
    seed: `${c.seed}:${c.counter}:${rng.int(0, 1e9)}`,
    deadline: c.day + rng.int(DEADLINE[0], DEADLINE[1]),
    intel: createIntel(),
    alerted,
    tipFromBoss: rng.chance(0.25),
    rivalInterest: rng.chance(0.2),
  };
}

function availableTypes(c) {
  return BUILDING_TYPE_IDS.filter((t) => c.rep >= (REP_RICH_TYPES[t] ?? 0));
}

function refreshJobs(c) {
  const rng = rngFor(c, 'jobs');
  c.jobs = c.jobs.filter((j) => j.deadline > c.day);
  const types = availableTypes(c);
  const top = maxDifficulty(c);
  while (c.jobs.length < JOB_COUNT) {
    const d = Math.max(0, top - rng.int(0, 1));
    c.jobs.push(makeJob(c, rng, d, rng.pick(types)));
  }
}

export function hire(c, memberId) {
  const i = c.pool.findIndex((m) => m.id === memberId);
  if (i < 0) return { ok: false, reason: 'Not available.' };
  const m = c.pool[i];
  if (c.funds < m.cost) return { ok: false, reason: 'Not enough money.' };
  c.funds -= m.cost;
  c.pool.splice(i, 1);
  c.crew.push(m);
  logLine(c, `Hired ${m.name}.`);
  return { ok: true };
}

export function dismiss(c, memberId) {
  const i = c.crew.findIndex((m) => m.id === memberId);
  if (i < 0) return { ok: false, reason: 'Not on the crew.' };
  const [m] = c.crew.splice(i, 1);
  logLine(c, `${m.name} walked. They know where you sleep.`);
  c.heat = clampHeat(c.heat + (m.loyalty < LOW_LOYALTY ? 10 : 2));
  return { ok: true };
}

export function toolPrice(c, toolId) {
  const base = TOOLS[toolId]?.price ?? 0;
  return Math.round(base * (1 - c.safehouse.workshop * 0.25));
}

export function buyTool(c, memberId, toolId) {
  const m = c.crew.find((o) => o.id === memberId);
  const def = TOOLS[toolId];
  if (!m || !def) return { ok: false, reason: 'Nothing to buy.' };
  const price = toolPrice(c, toolId);
  if (c.funds < price) return { ok: false, reason: 'Not enough money.' };
  c.funds -= price;
  m.loadout[toolId] = (m.loadout[toolId] ?? 0) + (def.uses === Infinity ? 999 : def.uses);
  return { ok: true };
}

export function buyUpgrade(c, id) {
  const up = UPGRADES[id];
  if (!up) return { ok: false, reason: 'Unknown upgrade.' };
  const level = c.safehouse[id];
  if (level >= up.cost.length) return { ok: false, reason: 'Fully upgraded.' };
  if (c.funds < up.cost[level]) return { ok: false, reason: 'Not enough money.' };
  c.funds -= up.cost[level];
  c.safehouse[id]++;
  logLine(c, `Upgraded the ${up.label.toLowerCase()}.`);
  return { ok: true };
}

export function repayBoss(c, amount) {
  const pay = Math.min(amount, c.funds, c.boss.debt);
  if (pay <= 0) return { ok: false, reason: 'Nothing to pay.' };
  c.funds -= pay;
  c.boss.debt -= pay;
  c.boss.favour += Math.round(pay / 2000);
  logLine(c, `Paid ${c.boss.name} $${pay.toLocaleString('en-US')}.`);
  return { ok: true };
}

function clampHeat(h) {
  return Math.max(0, Math.min(100, h));
}

// Time passes: people heal, heat fades, rivals move, deadlines close.
export function advanceDays(c, days) {
  for (let i = 0; i < days; i++) {
    c.day++;
    c.heat = clampHeat(c.heat - T.heatDecayPerDay * (1 + c.safehouse.lawyer * 0.5));
    for (const m of c.crew) {
      const heal = RECOVER_PER_DAY * (1 + c.safehouse.medbay * 0.5);
      m.fatigue = Math.max(0, m.fatigue - heal);
      if (m.injury > 0) {
        m.healIn = (m.healIn ?? INJURY_DAYS) - (1 + c.safehouse.medbay * 0.5);
        if (m.healIn <= 0) {
          m.injury--;
          m.healIn = INJURY_DAYS;
        }
      }
    }
    const rng = rngFor(c, 'rivals');
    for (const r of c.rivals) {
      r.progress += rng.int(5, 15);
      if (r.progress >= 100) {
        r.progress = 0;
        r.rep += rng.int(5, 12);
        const stolen = c.jobs.find((j) => j.rivalInterest);
        if (stolen) {
          c.jobs.splice(c.jobs.indexOf(stolen), 1);
          logLine(c, `${r.name} hit ${stolen.name} before you did.`);
        } else logLine(c, `${r.name} pulled a job across town.`);
      }
    }
    c.boss.debt = Math.round(c.boss.debt * 1.004);
  }
  c.jobs = c.jobs.filter((j) => j.deadline > c.day);
  refreshJobs(c);
}

// Effects of heat on the next job, as sim overrides. Police know your face and arrive sooner.
export function heatTuning(c) {
  const scale = 1 - (c.heat / 100) * 0.45;
  return { policeEta: T.policeEta * scale, radioInterval: T.radioInterval * (1 - (c.heat / 100) * 0.25) };
}

// Everything that follows a run: the split, the heat, injuries and what the crew thinks of it.
export function applyAftermath(c, job, outcome, memberIds) {
  const rng = rngFor(c, 'aftermath');
  const s = outcome.stats;
  const report = {
    job: job.name,
    outcome: outcome.result,
    lines: [],
    rawValue: outcome.rawValue,
    losses: [],
    betrayals: [],
  };

  const fenced = Math.round(outcome.value * T.fenceRate);
  const bossCut = Math.round(fenced * T.bossCut);
  const members = memberIds.map((id) => c.crew.find((m) => m.id === id)).filter(Boolean);
  const survivors = members.filter((m) => outcome.escaped.includes(m.id));
  let crewCut = 0;
  const shares = [];
  for (const m of survivors) {
    const share = Math.round((fenced - bossCut) * m.cut);
    crewCut += share;
    shares.push({ id: m.id, name: m.name, share });
  }
  const payout = fenced - bossCut - crewCut;
  c.funds += payout;
  c.boss.favour += bossCut > 0 ? 1 : 0;
  Object.assign(report, { fenced, bossCut, crewCut, payout, shares });

  let heat =
    s.alarms * T.heatPerAlarm +
    s.kos * T.heatPerKo +
    (s.footage > 0 ? 4 + s.footage : 0) +
    (s.policeCalled ? 8 : 0);
  if (s.captured) heat += s.captured * 12;
  if (c.hardMode && s.kills) heat += s.kills * T.violenceHeat;
  if (outcome.ghost) heat = 0;
  c.heat = clampHeat(c.heat + heat);
  report.heatGained = heat;

  let rep = 0;
  if (outcome.result === 'success') rep += T.repPerJob * (1 + job.difficulty * 0.5);
  else if (outcome.result === 'partial') rep += T.repPerJob * 0.4;
  if (outcome.clean) rep += 5;
  if (outcome.ghost) rep += 10;
  c.rep = Math.round(c.rep + rep);
  report.repGained = Math.round(rep);

  for (const m of members) {
    m.jobs++;
    m.fatigue = Math.min(100, m.fatigue + FATIGUE_PER_JOB);
    m.stress = 0;
    const happy = survivors.includes(m) && outcome.result === 'success';
    const greed = Object.keys(QUIRKS)
      .filter((q) => m.quirks.includes(q))
      .reduce((g, q) => g + (QUIRKS[q].loyaltyGreed ?? 0), 0);
    const share = shares.find((x) => x.id === m.id)?.share ?? 0;
    const thin = share < m.cost * 0.3 ? 4 + greed * 3 : 0;
    m.loyalty = Math.max(0, Math.min(100, m.loyalty + (happy ? LOYALTY_PER_GOOD_JOB : -4) - thin));
    m.trust = Math.max(0, Math.min(100, m.trust + (happy ? 5 : -5)));
    if (survivors.includes(m) && s.alarms > 0 && rng.chance(0.2)) {
      m.injury = Math.min(3, m.injury + 1);
      m.healIn = INJURY_DAYS;
      report.lines.push(`${m.name} took a knock getting out.`);
    }
  }

  // The captured: bail them out or lose them. Low loyalty can turn into a statement to police.
  const bail = Math.round(BAIL_COST * (1 - c.safehouse.lawyer * 0.25));
  for (const id of [...outcome.captured, ...outcome.leftBehind]) {
    const m = members.find((o) => o.id === id);
    if (!m) continue;
    if (m.loyalty < LOW_LOYALTY) {
      c.heat = clampHeat(c.heat + 25);
      report.betrayals.push(m.name);
      report.lines.push(`${m.name} talked. Everything they know is on a detective's desk.`);
      c.crew.splice(c.crew.indexOf(m), 1);
    } else if (c.funds >= bail) {
      c.funds -= bail;
      m.injury = Math.min(3, m.injury + 1);
      m.healIn = INJURY_DAYS;
      report.lines.push(
        `${m.name} was arrested. You paid $${bail.toLocaleString('en-US')} to get them back.`,
      );
    } else {
      report.losses.push(m.name);
      report.lines.push(`${m.name} was arrested and you could not cover bail. They are gone.`);
      c.crew.splice(c.crew.indexOf(m), 1);
    }
  }

  if (s.alarms > 0 && !c.consequences.alertedTypes.includes(job.type)) {
    c.consequences.alertedTypes.push(job.type);
    report.lines.push(`Word travels: every ${job.type} in town has tightened up.`);
  }
  if (outcome.result === 'failed') report.lines.push('You came away with nothing but the heat.');

  c.done.push({
    id: job.id,
    name: job.name,
    type: job.type,
    difficulty: job.difficulty,
    day: c.day,
    result: outcome.result,
    value: outcome.value,
    time: outcome.time,
    ghost: outcome.ghost,
    clean: outcome.clean,
  });
  c.jobs = c.jobs.filter((j) => j.id !== job.id);
  logLine(c, `${job.name}: ${outcome.result}, $${payout.toLocaleString('en-US')} to the kitty.`);
  advanceDays(c, 1);
  refreshPool(c);
  return report;
}

export function isBroke(c) {
  return c.crew.length === 0 && c.funds < Math.min(...c.pool.map((m) => m.cost));
}
