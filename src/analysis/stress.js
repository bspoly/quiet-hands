// The stress test: run a plan hundreds of times with different guard timing, noise, bad luck
// and intel errors, and report how often it works, what breaks first, who is most at risk and
// which step is the weakest link. Pure and resumable so the UI can run it in slices.
import { createRun, runToEnd } from '../sim/engine.js';
import { createRng } from '../sim/rng.js';
import { T } from '../data/tunables.js';
import { firstCause } from './explain.js';

const MAX_OFFSET = 30;
const TIMELINE_BUCKET = 15;
const LOCK_LUCK = [0.8, 1.3];

function perturbation(i, seed, B, intelErrorRate) {
  const rng = createRng(`${seed}/stress/${i}`);
  const guardTiming = {};
  for (const g of B.guards) {
    const stale = rng.chance(intelErrorRate);
    guardTiming[g.id] = {
      offset: stale ? rng.range(0, MAX_OFFSET) : rng.range(0, 6),
      pauseScale: stale ? rng.range(0.6, 1.5) : rng.range(0.9, 1.1),
    };
  }
  const luck = rng.range(LOCK_LUCK[0], LOCK_LUCK[1]);
  const tuning = {
    pickTimePerLevel: T.pickTimePerLevel * luck,
    hackTimePerLevel: T.hackTimePerLevel * luck,
    crackTimePerLevel: T.crackTimePerLevel * luck,
    noiseWalk: T.noiseWalk * rng.range(0.9, 1.15),
    noiseSneak: T.noiseSneak * rng.range(0.9, 1.15),
  };
  return { guardTiming, tuning, variation: `stress${i}` };
}

export function createStressState(
  B,
  members,
  plan,
  { runs = T.stressRuns, seed = 'stress', intelErrorRate = T.intelErrorRate, runOptions = {} } = {},
) {
  return {
    B,
    members,
    plan,
    runs,
    seed,
    intelErrorRate,
    runOptions,
    done: 0,
    tally: {
      success: 0,
      partial: 0,
      failed: 0,
      clean: 0,
      ghost: 0,
      totalTime: 0,
      totalValue: 0,
      alarms: 0,
      police: 0,
      causes: {},
      stepFails: {},
      memberCaught: Object.fromEntries(members.map((m) => [m.id, 0])),
      memberSpotted: Object.fromEntries(members.map((m) => [m.id, 0])),
      timeline: {},
    },
  };
}

export function stressOneRun(state, i = state.done) {
  const { B, members, plan, tally: tl } = state;
  const p = perturbation(i, state.seed, B, state.intelErrorRate);
  const world = createRun(B, members, plan, {
    ...state.runOptions,
    ...p,
    tuning: { ...state.runOptions.tuning, ...p.tuning },
  });
  const out = runToEnd(world);
  state.done++;
  if (out.result === 'success') tl.success++;
  else if (out.result === 'partial' || out.result === 'escaped') tl.partial++;
  else tl.failed++;
  if (out.clean) tl.clean++;
  if (out.ghost) tl.ghost++;
  tl.totalTime += out.time;
  tl.totalValue += out.value;
  if (out.stats.alarms) tl.alarms++;
  if (out.stats.policeCalled) tl.police++;
  for (const id of out.captured) tl.memberCaught[id]++;
  for (const d of world.detections) tl.memberSpotted[d.crew]++;
  if (!out.clean) {
    const cause = firstCause(world);
    if (cause) {
      tl.causes[cause.key] ??= {
        key: cause.key,
        text: cause.text,
        count: 0,
        step: cause.step,
        member: cause.member,
      };
      tl.causes[cause.key].count++;
      if (cause.step) {
        const k = `${cause.member ?? '?'}|${cause.stepId ?? ''}|${cause.step}`;
        tl.stepFails[k] = (tl.stepFails[k] ?? 0) + 1;
      }
      const bucket = Math.floor(cause.t / TIMELINE_BUCKET) * TIMELINE_BUCKET;
      tl.timeline[bucket] = (tl.timeline[bucket] ?? 0) + 1;
    }
  }
  return out;
}

// Fold a worker's tally into a state. Counts simply add, so order does not matter.
export function mergeTally(state, tally, done) {
  const tl = state.tally;
  for (const k of [
    'success',
    'partial',
    'failed',
    'clean',
    'ghost',
    'totalTime',
    'totalValue',
    'alarms',
    'police',
  ])
    tl[k] += tally[k];
  for (const [id, n] of Object.entries(tally.memberCaught)) tl.memberCaught[id] += n;
  for (const [id, n] of Object.entries(tally.memberSpotted)) tl.memberSpotted[id] += n;
  for (const [k, c] of Object.entries(tally.causes)) {
    if (tl.causes[k]) tl.causes[k].count += c.count;
    else tl.causes[k] = { ...c };
  }
  for (const [k, n] of Object.entries(tally.stepFails)) tl.stepFails[k] = (tl.stepFails[k] ?? 0) + n;
  for (const [k, n] of Object.entries(tally.timeline)) tl.timeline[k] = (tl.timeline[k] ?? 0) + n;
  state.done += done;
}

// Run up to count more simulations; returns true when finished.
export function stressSlice(state, count) {
  for (let i = 0; i < count && state.done < state.runs; i++) stressOneRun(state);
  return state.done >= state.runs;
}

export function stressReport(state) {
  const tl = state.tally;
  const n = Math.max(1, state.done);
  const causes = Object.values(tl.causes).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const members = state.members.map((m) => ({
    id: m.id,
    name: m.name,
    role: m.role,
    caughtRate: tl.memberCaught[m.id] / n,
    spottedRate: tl.memberSpotted[m.id] / n,
  }));
  const risk = members
    .slice()
    .sort((a, b) => b.caughtRate + b.spottedRate * 0.5 - (a.caughtRate + a.spottedRate * 0.5));
  const steps = Object.entries(tl.stepFails)
    .map(([k, count]) => {
      const [member, stepId, step] = k.split('|');
      return { member, stepId, step, count, rate: count / n };
    })
    .sort((a, b) => b.count - a.count);
  return {
    runs: state.done,
    successRate: tl.success / n,
    partialRate: tl.partial / n,
    failRate: tl.failed / n,
    cleanRate: tl.clean / n,
    ghostRate: tl.ghost / n,
    alarmRate: tl.alarms / n,
    policeRate: tl.police / n,
    meanTime: tl.totalTime / n,
    meanValue: tl.totalValue / n,
    causes: causes.slice(0, 6).map((c) => ({ ...c, rate: c.count / n })),
    members,
    mostAtRisk: risk[0] ?? null,
    weakestStep: steps[0] ?? null,
    steps,
    timeline: Object.entries(tl.timeline)
      .map(([t, count]) => ({ t: Number(t), count, rate: count / n }))
      .sort((a, b) => a.t - b.t),
  };
}

export function runStressTest(B, members, plan, opts) {
  const state = createStressState(B, members, plan, opts);
  stressSlice(state, state.runs);
  return stressReport(state);
}
