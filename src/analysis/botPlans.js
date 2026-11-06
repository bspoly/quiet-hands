// Deliberately bad plans, and a loud-but-valid one, for checking that the sim punishes
// mistakes in believable ways. Good plans come from the solver.
import { createPlan, S } from '../planning/plan.js';
import { standardMember, makeLoadout } from '../crew/members.js';

function targetSteps(B, opts) {
  const loot = B.loot.find((l) => l.target);
  const steps = [];
  if (loot.containerId !== null && B.containers[loot.containerId].lock.type !== 'none') {
    steps.push(S.action('open', `container:${loot.containerId}`, opts));
  }
  steps.push(S.action('grab', `loot:${loot.id}`, opts));
  return steps;
}

function loadedCrew(roles) {
  return roles.map((r) => {
    const m = standardMember(r);
    m.loadout = { ...m.loadout, ...makeLoadout(['thermite', 'drill']), thermite: 6, drill: 6 };
    return m;
  });
}

function singleLane(B, roles, build) {
  const members = loadedCrew(roles);
  const plan = createPlan(
    B.seed,
    members.map((m) => m.id),
  );
  build(plan.lanes[members[0].id]);
  for (const m of members.slice(1))
    plan.lanes[m.id].steps.push(
      S.follow(members[0].id, 'out', { mode: 'run' }),
      S.exit('run', { cautious: false }),
    );
  return { members, plan };
}

function frontEntry(B) {
  return B.entries.find((e) => e.kind === 'front') ?? B.entries[0];
}

export const BAD_PLANS = {
  // Sprint straight through the front door to the score with no thought for anything.
  sprinter(B) {
    return singleLane(B, ['safecracker', 'hacker'], (lane) => {
      const opts = { mode: 'run', cautious: false };
      lane.steps.push(
        S.enter(frontEntry(B).id, opts),
        ...targetSteps(B, opts),
        S.signal('out'),
        S.exit('run', { cautious: false }),
      );
    });
  },
  // Walks in the front and drills everything at a normal pace, ignoring patrols.
  loudmouth(B) {
    return singleLane(B, ['safecracker', 'hacker'], (lane) => {
      const opts = { mode: 'walk', cautious: false };
      lane.steps.push(S.enter(frontEntry(B).id, opts));
      const loot = B.loot.find((l) => l.target);
      if (loot.containerId !== null)
        lane.steps.push(S.action('drill', `container:${loot.containerId}`, opts));
      lane.steps.push(
        S.action('grab', `loot:${loot.id}`, opts),
        S.signal('out'),
        S.exit('walk', { cautious: false }),
      );
    });
  },
  // Walks into the middle of the lobby and just stands there until the job is called off.
  loiterer(B) {
    return singleLane(B, ['safecracker'], (lane) => {
      lane.steps.push(
        S.enter(frontEntry(B).id, { mode: 'walk', cautious: false }),
        S.wait({ kind: 'now' }, 600),
      );
    });
  },
  // A crew who cannot open the target at all: walks in without the skills or tools.
  unprepared(B) {
    const member = standardMember('driver');
    member.loadout = {};
    const plan = createPlan(B.seed, [member.id]);
    plan.lanes[member.id].steps.push(
      S.enter(frontEntry(B).id, { mode: 'walk', cautious: false }),
      ...targetSteps(B, { mode: 'walk', cautious: false }),
      S.exit('walk', { cautious: false }),
    );
    return { members: [member], plan };
  },
  // Goes in fine but with no way out: never leaves.
  noExit(B) {
    return singleLane(B, ['safecracker'], (lane) => {
      const opts = { mode: 'sneak', cautious: true };
      lane.steps.push(S.enter(frontEntry(B).id, opts), ...targetSteps(B, opts));
    });
  },
};

export const BAD_PLAN_IDS = Object.keys(BAD_PLANS);
