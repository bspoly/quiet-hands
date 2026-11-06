// The page-facing summary of a solved level. Same shape from the worker or the fallback.
export function summarizeForPage(L) {
  const clean = L.solution.clean[0];
  return {
    seed: L.seed,
    density: L.density,
    attempts: L.attempts,
    par: L.solution.par,
    approaches: [...new Set(L.solution.solutions.map((s) => s.entryKind))],
    solverPlan: clean?.plan ?? null,
    solverMembers: clean?.members ?? null,
    solverEntry: clean?.entryKind ?? null,
  };
}
