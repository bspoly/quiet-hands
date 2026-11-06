// Runs the plan stress test on solver plans from sample levels and prints what it finds.
import { generateLevel } from '../src/solver/levels.js';
import { runStressTest } from '../src/analysis/stress.js';

const RUNS = Number(process.argv[2] ?? 200);
for (const type of ['bank', 'museum', 'casino', 'mansion']) {
  const L = generateLevel({ seed: 'stress', type, difficulty: 1 });
  const s = L.solution.clean[0];
  const t0 = Date.now();
  const r = runStressTest(L.B, s.members, s.plan, { runs: RUNS });
  const ms = Date.now() - t0;
  console.log(`\n${type} via ${s.entryKind} (${s.style}, ${s.roles.join(', ')})`);
  console.log(
    `  ${RUNS} runs in ${ms} ms: success ${(r.successRate * 100).toFixed(0)}%, clean ${(r.cleanRate * 100).toFixed(0)}%, alarm ${(r.alarmRate * 100).toFixed(0)}%, mean ${r.meanTime.toFixed(0)} s`,
  );
  for (const c of r.causes.slice(0, 4)) console.log(`  ${(c.rate * 100).toFixed(0).padStart(3)}%  ${c.text}`);
  if (r.mostAtRisk)
    console.log(
      `  Most at risk: ${r.mostAtRisk.name}, caught in ${(r.mostAtRisk.caughtRate * 100).toFixed(0)}% of runs`,
    );
  if (r.weakestStep) console.log(`  Weakest step: ${r.weakestStep.step} (${r.weakestStep.member})`);
}
