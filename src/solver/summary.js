// The page-facing summary of a solved level. Same shape from the worker or the fallback.
// The plan on offer is the sturdiest clean one, not just the first that worked: a clean run
// only proves it survived one set of timings.
import { runStressTest } from '../analysis/stress.js';

const CANDIDATES = 4;
const TRIALS = 6;

function sturdiest(L) {
  const clean = L.solution.clean.slice(0, CANDIDATES);
  let best = clean[0] ?? null;
  let bestScore = -1;
  for (const s of clean) {
    const r = runStressTest(L.B, s.members, s.plan, { runs: TRIALS, seed: 'offer' });
    if (r.successRate > bestScore) {
      bestScore = r.successRate;
      best = s;
    }
  }
  return best;
}

export function summarizeForPage(L) {
  const offer = sturdiest(L);
  return {
    seed: L.seed,
    density: L.density,
    sensorDrop: L.sensorDrop,
    attempts: L.attempts,
    par: L.solution.par,
    approaches: [...new Set(L.solution.solutions.map((s) => s.entryKind))],
    solverPlan: offer?.plan ?? null,
    solverMembers: offer?.members ?? null,
    solverEntry: offer?.entryKind ?? null,
  };
}
