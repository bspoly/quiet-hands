// A crew member on the job: the member's sheet plus everything that changes during a run.
export function createCrewAgent(member, index, B) {
  const z = B.exitZone;
  return {
    kind: 'crew',
    index,
    id: member.id,
    member,
    active: true,
    status: 'active', // active, captured, escaped, down
    f: z.f,
    x: z.x + 0.5 + (index % z.w),
    y: z.y + 0.5 + (Math.floor(index / z.w) % z.h),
    dir: 0,
    heading: 0,
    path: null,
    pathIdx: 0,
    doorWait: 0,
    transit: null,
    posture: 'walk',
    moving: false,
    low: false,
    moveFactor: 1,
    inCrowd: false,
    carrying: [],
    disguised: false,
    disguiseQuality: member.stats.disguise ?? 1,
    busySuspicious: false,
    hasRadio: false,
    tools: { ...(member.loadout ?? {}) },
    lane: null,
    work: null,
    stress: member.stress ?? 0,
    panic: null,
    stepLabel: null,
  };
}
