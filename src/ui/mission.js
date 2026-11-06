// A mission is everything one attempt at a target needs, whichever mode it came from. Screens
// pass it along: casing, planning, execution, review.
import { prepareLevel } from './clients.js';
import { createPlan } from '../planning/plan.js';
import { createRun } from '../sim/engine.js';
import { fullIntel, intelErrorRate } from '../campaign/casing.js';
import { heatTuning } from '../campaign/campaign.js';
import { T } from '../data/tunables.js';
import { standardMember } from '../crew/members.js';
import { BUILDING_TYPES } from '../data/buildingTypes.js';

export async function buildMission(app, spec) {
  const done = app.busy('Scouting the target...');
  try {
    const level = spec.level ?? (await prepareLevel(spec.params));
    const B = level.B;
    const op = {
      kind: spec.kind,
      title: spec.title ?? `${BUILDING_TYPES[B.type].label}`,
      params: spec.params ?? null,
      job: spec.job ?? null,
      lesson: spec.lesson ?? null,
      B,
      par: level.par ?? null,
      approaches: level.approaches ?? [],
      solverPlan: level.solverPlan ?? null,
      solverMembers: level.solverMembers ?? null,
      solverEntry: level.solverEntry ?? null,
      intel: spec.intel ?? fullIntel(B),
      roster: spec.roster ?? rosterOfRoles(),
      members: [],
      plan: null,
      freePlacement: !!spec.freePlacement,
      tuning: spec.tuning ?? {},
      hardMode: !!spec.hardMode,
      runs: [],
      planKey: spec.planKey ?? null,
    };
    return op;
  } finally {
    done();
  }
}

export function rosterOfRoles() {
  return ['planner', 'safecracker', 'hacker', 'face', 'muscle', 'driver', 'climber', 'inside'].map((r) =>
    standardMember(r),
  );
}

export function setCrew(op, ids) {
  const old = op.plan;
  op.members = ids.map((id) => op.roster.find((m) => m.id === id)).filter(Boolean);
  const plan = createPlan(
    op.B.seed,
    op.members.map((m) => m.id),
  );
  if (old) for (const id of plan.crew) if (old.lanes[id]) plan.lanes[id] = old.lanes[id];
  op.plan = plan;
}

export function campaignTuning(app) {
  const c = app.save.campaign;
  return c ? heatTuning(c) : {};
}

// What the planner's previews and stress tests run against: only what intel has found.
export function beliefOptions(op) {
  return {
    believed: op.intel,
    knownSensors: new Set(op.intel.sensors),
    tuning: op.tuning,
    freePlacement: op.freePlacement,
    hardMode: op.hardMode,
  };
}

// The real thing. Known plates are avoided; the rest is a nasty surprise.
function realOptions(op, variation, orders) {
  return {
    variation,
    orders,
    knownSensors: new Set(op.intel.sensors),
    tuning: op.tuning,
    freePlacement: op.freePlacement,
    hardMode: op.hardMode,
  };
}

// members defaults to the crew as they stand. A replay passes the snapshot taken at the start
// of the run, because the aftermath changes the real crew (tools used, injuries).
export function startReal(op, variation, orders = [], members = op.members) {
  return createRun(op.B, members, op.plan, realOptions(op, variation, orders));
}

export function stressOptions(op, runs) {
  return {
    runs,
    seed: `${op.B.seed}/plan`,
    intelErrorRate: intelErrorRate(op.B, op.intel, T.intelErrorRate),
    runOptions: beliefOptions(op),
  };
}

export function saveKeyFor(op) {
  return op.planKey ?? `${op.kind}:${op.B.seed}`;
}
