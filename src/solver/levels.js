// Solvable levels. Every level the game ships has been played by the solver in the full sim:
// at least one clean solution and at least two distinct approaches, or it retries with a new
// attempt, thinning security gradually if a seed keeps coming out too dense.
import { generateBuilding } from '../buildings/generator.js';
import { solveLevel } from './solver.js';
import { T } from '../data/tunables.js';

const THIN_STEP = 0.14;
const MIN_DENSITY = 0.35;

export function generateLevel(params, { retries = T.generatorRetries } = {}) {
  const tried = [];
  let best = null;
  for (let a = 0; a < retries; a++) {
    const density = Math.max(
      MIN_DENSITY,
      Math.min(params.maxDensity ?? 1, 1 - THIN_STEP * Math.floor(a / 2)),
    );
    const seed = a === 0 ? params.seed : `${params.seed}~${a}`;
    const B = generateBuilding({
      ...params,
      seed,
      tuning: { guardDensity: density, cameraDensity: density },
    });
    const res = solveLevel(B, { stopWhenSolved: true });
    tried.push({ attempt: a, density, clean: res.clean.length, approaches: res.approaches });
    const ok = res.clean.length >= 1 && res.approaches >= 2;
    if (ok) {
      return { B, solution: res, attempts: a + 1, density, seed, tried, baseSeed: params.seed };
    }
    if (!best || res.clean.length > best.res.clean.length) best = { B, res, a, density, seed };
  }
  throw new Error(
    `No solvable ${params.type} from seed ${params.seed} in ${retries} tries: ${JSON.stringify(tried.slice(-3))}`,
  );
}
