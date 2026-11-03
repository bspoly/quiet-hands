// Runs guards against scripted intruders over many seeds and checks they stay believable:
// never in a wall, never frozen, never stacked, every state exited, and intruders punished.
import { runGuardScenario, SCENARIOS } from '../test/helpers/guardScenarios.js';
import { BUILDING_TYPE_IDS } from '../src/data/buildingTypes.js';

const SEEDS = Number(process.argv[2] ?? 6);
let failures = 0;
let runs = 0;
const summary = {};

for (const type of BUILDING_TYPE_IDS) {
  for (let s = 0; s < SEEDS; s++) {
    for (const scenario of Object.keys(SCENARIOS)) {
      const r = runGuardScenario({ seed: `h${s}`, type, scenario, seconds: 300 });
      runs++;
      const key = scenario;
      summary[key] ??= { runs: 0, detected: 0, caught: 0, problems: 0 };
      summary[key].runs++;
      summary[key].detected += r.detected ? 1 : 0;
      summary[key].caught += r.caught ? 1 : 0;
      summary[key].problems += r.problems.length;
      if (r.problems.length) {
        failures++;
        console.log(`FAIL ${type} ${scenario} h${s}: ${r.problems.slice(0, 3).join(' | ')}`);
      }
    }
  }
}
console.table(summary);
console.log(`${runs} runs, ${failures} with problems`);
process.exit(failures ? 1 : 0);
