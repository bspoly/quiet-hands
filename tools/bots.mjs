// Bots play solver plans and deliberately bad plans across seeds and difficulties, and report
// whether good play is rewarded and mistakes are punished.
import { generateLevel } from '../src/solver/levels.js';
import { createRun, runToEnd } from '../src/sim/engine.js';
import { BAD_PLANS, BAD_PLAN_IDS } from '../src/analysis/botPlans.js';
import { BUILDING_TYPE_IDS } from '../src/data/buildingTypes.js';
import { runStressTest } from '../src/analysis/stress.js';

const SEEDS = Number(process.argv[2] ?? 4);
const STRESS = Number(process.argv[3] ?? 20);
const bad = Object.fromEntries(
  BAD_PLAN_IDS.map((id) => [id, { runs: 0, success: 0, clean: 0, alarms: 0, caught: 0, failed: 0 }]),
);
const good = { runs: 0, success: 0, clean: 0, alarms: 0 };

for (const type of BUILDING_TYPE_IDS) {
  for (const difficulty of [0, 1, 2, 3]) {
    for (let s = 0; s < SEEDS; s++) {
      const L = generateLevel({ seed: `bot${s}`, type, difficulty });
      const sol = L.solution.clean[0];
      const r = runStressTest(L.B, sol.members, sol.plan, { runs: STRESS, seed: `bot${s}` });
      good.runs += r.runs;
      good.success += Math.round(r.successRate * r.runs);
      good.clean += Math.round(r.cleanRate * r.runs);
      good.alarms += Math.round(r.alarmRate * r.runs);
      for (const id of BAD_PLAN_IDS) {
        const { members, plan } = BAD_PLANS[id](L.B);
        const out = runToEnd(createRun(L.B, members, plan, { variation: `bot${s}` }));
        const t = bad[id];
        t.runs++;
        if (out.result === 'success') t.success++;
        if (out.clean) t.clean++;
        if (out.stats.alarms) t.alarms++;
        if (out.captured.length) t.caught++;
        if (out.result === 'failed') t.failed++;
      }
    }
  }
}

const rate = (a, b) => `${Math.round((a / Math.max(1, b)) * 100)}%`;
console.log(
  `Good bot: ${good.runs} runs, success ${rate(good.success, good.runs)}, clean ${rate(good.clean, good.runs)}, alarm ${rate(good.alarms, good.runs)}`,
);
const table = {};
for (const [id, t] of Object.entries(bad))
  table[id] = {
    runs: t.runs,
    success: rate(t.success, t.runs),
    clean: rate(t.clean, t.runs),
    alarm: rate(t.alarms, t.runs),
    caught: rate(t.caught, t.runs),
    failed: rate(t.failed, t.runs),
  };
console.table(table);
const anyCleanBad = Object.values(bad).some((t) => t.clean > 0);
console.log(anyCleanBad ? 'WARNING: a bad plan came out clean.' : 'No bad plan ever came out clean.');
