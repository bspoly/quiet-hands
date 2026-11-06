// Achievements awarded from a finished run. Each check reads only the outcome and the context
// of the run, so they can be tested without a browser.
export const ACHIEVEMENTS = {
  ghost: { label: 'Ghost run', desc: 'No detection, no alarm, no knockouts, no footage.' },
  noAlarms: { label: 'No alarms', desc: 'Finish a job with no alarm raised.' },
  noKnockouts: { label: 'Clean hands', desc: 'Finish a job without knocking anyone out.' },
  solo: { label: 'Solo run', desc: 'Finish a job with a single crew member.' },
  underPar: { label: 'Under par', desc: "Beat the solver's fastest clean time." },
  perfectStress: {
    label: 'Perfect stress test',
    desc: 'Score 100% success on a stress test of at least 100 runs.',
  },
  bigScore: { label: 'Big score', desc: 'Take $500,000 or more in one job.' },
  closeCall: { label: 'Close call', desc: 'Get out after the police arrive.' },
};

export function evaluateRun(outcome, { crewSize = 1, par = null } = {}) {
  const won = outcome.result === 'success';
  const earned = [];
  if (!won) return earned;
  if (outcome.ghost) earned.push('ghost');
  if (outcome.stats.alarms === 0) earned.push('noAlarms');
  if (outcome.stats.kos === 0) earned.push('noKnockouts');
  if (crewSize === 1) earned.push('solo');
  if (par?.fastest && outcome.clean && outcome.time < par.fastest.time) earned.push('underPar');
  if (outcome.value >= 500000) earned.push('bigScore');
  if (outcome.getaway.chased) earned.push('closeCall');
  return earned;
}

export function evaluateStress(report) {
  return report.runs >= 100 && report.successRate >= 1 ? ['perfectStress'] : [];
}

// Adds to a list without duplicates; returns just the newly earned ones.
export function award(list, ids) {
  const fresh = ids.filter((id) => !list.includes(id));
  list.push(...fresh);
  return fresh;
}
