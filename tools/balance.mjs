// The balance sweep: thousands of heists across seeds and tiers. Checks each tier is winnable
// and harder than the last, that quiet, fast and loud are all viable, that no role or tool
// dominates, and that detection is fair. Writes BALANCE.md.
import { writeFileSync } from 'node:fs';
import { generateLevel } from '../src/solver/levels.js';
import { plansByStyle } from '../src/solver/solver.js';
import { createRun, runToEnd } from '../src/sim/engine.js';
import { BUILDING_TYPE_IDS, DIFFICULTIES } from '../src/data/buildingTypes.js';
import { createRng } from '../src/sim/rng.js';
import { T } from '../src/data/tunables.js';
import { lineOfSight } from '../src/perception/los.js';

const SEEDS = Number(process.argv[2] ?? 3);
const RUNS = Number(process.argv[3] ?? 8);
const STYLES = ['quiet', 'ghost', 'fast', 'loud'];
const NO_WARNING = 1.5;
const SIGHT_TICKS = 5;
const CREW_SIGHT = 11;
const t0 = Date.now();
let totalRuns = 0;

const tiers = DIFFICULTIES.map((d) => ({
  label: d.label,
  levels: 0,
  guards: 0,
  cameras: 0,
  sensors: 0,
  density: 0,
  attempts: 0,
  quietWin: 0,
  quietRuns: 0,
  parTime: 0,
}));
const styles = Object.fromEntries(
  STYLES.map((s) => [
    s,
    { runs: 0, success: 0, partial: 0, clean: 0, value: 0, time: 0, levelsViable: 0, levels: 0, alarms: 0 },
  ]),
);
const roles = {};
const tools = {};
const entries = {};
const fair = {
  spotted: 0,
  instant: 0,
  byCamera: 0,
  noGlimpse: 0,
  dist: 0,
  buildup: 0,
  buildupN: 0,
  close: 0,
  captures: 0,
  unexplainedCaptures: 0,
  firstN: 0,
  firstDist: 0,
  firstInstant: 0,
  firstClose: 0,
  firstBuild: 0,
  firstBuildN: 0,
  firstNoWarning: 0,
  firstWarning: 0,
};

function perturb(B, i) {
  const rng = createRng(`${B.seed}/bal/${i}`);
  const guardTiming = {};
  for (const g of B.guards)
    guardTiming[g.id] = { offset: rng.range(0, 15), pauseScale: rng.range(0.8, 1.25) };
  return { variation: `bal${i}`, guardTiming };
}

// How long each guard had been in plain sight of the crew member they spot. This is the
// player's warning: they can see that guard, and the cone, coming.
function watchSightlines(world) {
  const since = new Map();
  let recorded = 0;
  world.postStep = (w) => {
    if (w.tick % SIGHT_TICKS === 0) {
      for (const g of w.guards) {
        for (const c of w.crew) {
          const k = g.id * 100 + c.index;
          const d = g.f === c.f ? Math.hypot(g.x - c.x, g.y - c.y) : Infinity;
          const visible =
            c.active &&
            !g.disabled &&
            (d <= T.crewHearGuard ||
              (d <= CREW_SIGHT && lineOfSight(w.grid.floors[g.f], w.grid.W, g.x, g.y, c.x, c.y)));
          if (!visible) since.delete(k);
          else if (!since.has(k)) since.set(k, w.t);
        }
      }
    }
    for (; recorded < w.detections.length; recorded++) {
      const d = w.detections[recorded];
      if (d.by !== 'guard') continue;
      const c = w.crew.find((m) => m.id === d.crew);
      const from = since.get(d.guard * 100 + c.index);
      d.sightWarning = from === undefined ? 0 : w.t - from;
    }
  };
}

function audit(world) {
  const seen = new Map();
  const spottedBy = new Set();
  let firstDone = false;
  for (const e of world.events) {
    if (e.type === 'glimpse') {
      const k = `${e.actor}|${e.target}`;
      if (!seen.has(k)) seen.set(k, e.t);
    } else if (e.type === 'spotted') {
      fair.spotted++;
      if (e.by === 'camera') {
        fair.byCamera++;
        continue;
      }
      spottedBy.add(e.guard);
      // The first spotting of a run is the one that decides how fair it feels. Later ones are
      // mostly a chase already under way.
      if (!firstDone) {
        firstDone = true;
        fair.firstN++;
        fair.firstDist += e.dist ?? 0;
        if (e.instant) fair.firstInstant++;
        if ((e.dist ?? 0) <= T.pointBlank) fair.firstClose++;
        const g = seen.get(`${e.guard}|${e.crew}`);
        if (g !== undefined) {
          fair.firstBuild += e.t - g;
          fair.firstBuildN++;
        }
        // The player's warning: the longer of the guard's slow notice and the crew's own view.
        const det = world.detections.find((x) => x.by === 'guard');
        const warning = Math.max(g === undefined ? 0 : e.t - g, det?.sightWarning ?? 0);
        fair.firstWarning += warning;
        if (warning < NO_WARNING) fair.firstNoWarning++;
      }
      fair.dist += e.dist ?? 0;
      if (e.instant) fair.instant++;
      if ((e.dist ?? 0) <= T.pointBlank) fair.close++;
      const first = seen.get(`${e.guard}|${e.crew}`);
      if (first === undefined) {
        if (!e.instant) fair.noGlimpse++;
      } else if (!e.instant) {
        fair.buildup += e.t - first;
        fair.buildupN++;
      }
    } else if (e.type === 'captured') {
      fair.captures++;
      if (!spottedBy.has(e.actor) && !world.guards[e.actor]?.mem.sawTarget.size) fair.unexplainedCaptures++;
    }
  }
}

for (const type of BUILDING_TYPE_IDS) {
  for (const d of DIFFICULTIES) {
    for (let s = 0; s < SEEDS; s++) {
      const L = generateLevel({ seed: `bal${s}`, type, difficulty: d.id });
      const tier = tiers[d.id];
      tier.levels++;
      tier.guards += L.B.guards.length;
      tier.cameras += L.B.cameras.length;
      tier.sensors += L.B.sensors.length;
      tier.density += L.density;
      tier.attempts += L.attempts;
      tier.parTime += L.solution.par?.fastest.time ?? 0;
      for (const sol of L.solution.clean) {
        for (const r of sol.roles) roles[r] = (roles[r] ?? 0) + 1;
        entries[sol.entryKind] = (entries[sol.entryKind] ?? 0) + 1;
      }
      const plans = plansByStyle(L.B);
      for (const style of STYLES) {
        const st = styles[style];
        let best = 0;
        st.levels++;
        for (const p of plans[style] ?? []) {
          let wins = 0;
          for (let i = 0; i < RUNS; i++) {
            const world = createRun(L.B, p.members, p.plan, perturb(L.B, i));
            watchSightlines(world);
            const out = runToEnd(world);
            totalRuns++;
            audit(world);
            st.runs++;
            if (out.result === 'success') {
              st.success++;
              wins++;
            }
            if (out.result === 'partial') st.partial++;
            if (out.clean) st.clean++;
            if (out.stats.alarms) st.alarms++;
            st.value += out.value;
            st.time += out.time;
            for (const [tool, n] of Object.entries(out.stats.toolUses)) tools[tool] = (tools[tool] ?? 0) + n;
            if (style === 'quiet') {
              tier.quietRuns++;
              if (out.result === 'success') tier.quietWin++;
            }
          }
          best = Math.max(best, wins / RUNS);
        }
        if (best >= 0.34) st.levelsViable++;
      }
    }
    console.log(`${type} ${d.label} done, ${totalRuns} runs so far`);
  }
}

const pct = (a, b) => `${Math.round((a / Math.max(1, b)) * 100)}%`;
const mean = (a, b, dp = 1) => (a / Math.max(1, b)).toFixed(dp);
const lines = [
  '# Balance report',
  '',
  `Generated by \`npm run balance\`. ${totalRuns} simulated heists over ${BUILDING_TYPE_IDS.length} target types, ${DIFFICULTIES.length} tiers and ${SEEDS} seeds, each plan run ${RUNS} times with shifted guard timing. Took ${((Date.now() - t0) / 1000).toFixed(0)} s.`,
  '',
  "Plans here come from the solver's fixed templates, not a thinking player, so these are lower bounds on what skilled play can do.",
  '',
  '## Difficulty tiers',
  '',
  '| Tier | Levels | Guards | Cameras | Sensors | Density kept | Attempts | Quiet plan wins | Par time (s) |',
  '|---|---|---|---|---|---|---|---|---|',
  ...tiers.map(
    (t) =>
      `| ${t.label} | ${t.levels} | ${mean(t.guards, t.levels)} | ${mean(t.cameras, t.levels)} | ${mean(t.sensors, t.levels)} | ${mean(t.density, t.levels, 2)} | ${mean(t.attempts, t.levels)} | ${pct(t.quietWin, t.quietRuns)} | ${mean(t.parTime, t.levels, 0)} |`,
  ),
  '',
  '## Play styles',
  '',
  'A level counts as viable for a style if at least one of its plans wins a third of the time or better.',
  '',
  '| Style | Runs | Full success | Partial | Clean | Alarm | Mean take | Mean time (s) | Levels viable |',
  '|---|---|---|---|---|---|---|---|---|',
  ...STYLES.map((s) => {
    const t = styles[s];
    return `| ${s} | ${t.runs} | ${pct(t.success, t.runs)} | ${pct(t.partial, t.runs)} | ${pct(t.clean, t.runs)} | ${pct(t.alarms, t.runs)} | $${Math.round(t.value / Math.max(1, t.runs)).toLocaleString('en-US')} | ${mean(t.time, t.runs, 0)} | ${pct(t.levelsViable, t.levels)} |`;
  }),
  '',
  '## Role and tool use',
  '',
  'Share of clean solutions using each role: ' +
    Object.entries(roles)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') +
    '.',
  '',
  'Ways in used by clean solutions: ' +
    Object.entries(entries)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') +
    '.',
  '',
  'Tool uses across all runs: ' +
    (Object.entries(tools)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') || 'none') +
    '.',
  '',
  '## Fairness',
  '',
  `First spotting of a run, the moment that decides how fair it feels (${fair.firstN} runs):`,
  '',
  `- Truly instant: ${fair.firstInstant} (${pct(fair.firstInstant, fair.firstN)}). At point blank: ${fair.firstClose} (${pct(fair.firstClose, fair.firstN)}).`,
  `- Mean distance: ${mean(fair.firstDist, fair.firstN)} tiles. Mean warning (guard in view or heard, or noticing slowly): ${mean(fair.firstWarning, fair.firstN)} s.`,
  `- With under ${NO_WARNING} s of warning, the cheap kind: ${fair.firstNoWarning} (${pct(fair.firstNoWarning, fair.firstN)}).`,
  '',
  'All spottings, chases included:',
  '',
  `- Spottings: ${fair.spotted} (${fair.byCamera} by camera).`,
  `- Truly instant detections (a guard touching you, within ${T.touchRange} tiles): ${fair.instant} (${pct(fair.instant, fair.spotted - fair.byCamera)} of guard spottings).`,
  `- Spottings completed at point blank (within ${T.pointBlank} tiles, which takes ${T.pointBlankTime} s to build): ${fair.close} (${pct(fair.close, fair.spotted - fair.byCamera)}).`,
  `- Spottings with no earlier glimpse and not point blank: ${fair.noGlimpse}. This should be 0: detection always builds.`,
  `- Mean build-up from first glimpse to spotted: ${mean(fair.buildup, fair.buildupN)} s.`,
  `- Mean distance of a guard spotting: ${mean(fair.dist, fair.spotted - fair.byCamera)} tiles.`,
  `- Captures: ${fair.captures}. Captures by a guard who had never seen the target: ${fair.unexplainedCaptures}. This should be 0.`,
  '',
];
const path = new URL('../BALANCE.md', import.meta.url);
writeFileSync(path, lines.join('\n') + '\n<!-- FINDINGS -->\n');
console.log(lines.slice(4).join('\n'));
