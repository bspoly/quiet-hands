// Crew roles. base stats run 1..5 and members vary around them. loadout is what the role
// brings by default; action lists are what the planner offers for this role.
export const ROLES = {
  planner: {
    label: 'Planner',
    desc: 'Keeps the crew calm over comms. Nearby crew take less stress.',
    base: { stealth: 3, lockpick: 2, hack: 2, strength: 2, speed: 3, nerve: 5, disguise: 3, climb: 2, drive: 2 },
    loadout: ['comms', 'noisemaker'],
    cost: 9000,
    cut: 0.2,
  },
  safecracker: {
    label: 'Safecracker',
    desc: 'Opens locks and safes faster and quieter than anyone.',
    base: { stealth: 3, lockpick: 5, hack: 1, strength: 2, speed: 3, nerve: 3, disguise: 1, climb: 2, drive: 1 },
    loadout: ['lockpicks', 'drill', 'thermite', 'comms'],
    cost: 8000,
    cut: 0.18,
  },
  hacker: {
    label: 'Hacker',
    desc: 'Beats keycard readers, cameras and alarm panels without touching them.',
    base: { stealth: 3, lockpick: 1, hack: 5, strength: 1, speed: 2, nerve: 2, disguise: 2, climb: 1, drive: 1 },
    loadout: ['loopbox', 'emp', 'jammer', 'comms'],
    cost: 8000,
    cut: 0.18,
  },
  face: {
    label: 'Face',
    desc: 'Walks past guards in uniform, answers their radio and talks civilians down.',
    base: { stealth: 2, lockpick: 1, hack: 1, strength: 2, speed: 3, nerve: 4, disguise: 5, climb: 1, drive: 2 },
    loadout: ['disguise', 'badge', 'comms'],
    cost: 7000,
    cut: 0.15,
  },
  muscle: {
    label: 'Muscle',
    desc: 'Takes guards down fast and carries heavy loot without slowing much.',
    base: { stealth: 2, lockpick: 1, hack: 1, strength: 5, speed: 3, nerve: 4, disguise: 1, climb: 2, drive: 2 },
    loadout: ['tranq', 'smoke', 'comms'],
    cost: 6000,
    cut: 0.12,
  },
  driver: {
    label: 'Driver',
    desc: 'Waits with the van. Turns a hot exit into a clean one.',
    base: { stealth: 2, lockpick: 1, hack: 1, strength: 2, speed: 4, nerve: 4, disguise: 1, climb: 1, drive: 5 },
    loadout: ['comms'],
    cost: 5000,
    cut: 0.1,
  },
  climber: {
    label: 'Climber',
    desc: 'Goes in through roofs, upper windows and vents, quickly and quietly.',
    base: { stealth: 5, lockpick: 2, hack: 1, strength: 3, speed: 4, nerve: 3, disguise: 1, climb: 5, drive: 1 },
    loadout: ['rope', 'glasscutter', 'lockpicks', 'comms'],
    cost: 7000,
    cut: 0.15,
  },
  inside: {
    label: 'Inside person',
    desc: 'Works here. Starts in uniform with a staff keycard, and may have divided loyalties.',
    base: { stealth: 2, lockpick: 1, hack: 2, strength: 1, speed: 2, nerve: 2, disguise: 4, climb: 1, drive: 1 },
    loadout: ['badge', 'comms'],
    cost: 4000,
    cut: 0.12,
  },
};

export const ROLE_IDS = Object.keys(ROLES);

// Quirks are modifiers read by the executor and stress model.
export const QUIRKS = {
  steadyHands: { label: 'Steady hands', desc: 'Lock and safe work takes 15% less time.', workScale: { pick: 0.85, crack: 0.85 } },
  claustrophobic: { label: 'Claustrophobic', desc: 'Takes heavy stress in vents.', ventStress: 25 },
  chatterbox: { label: 'Chatterbox', desc: 'Footsteps and tools are 15% louder.', noiseScale: 1.15 },
  lightFoot: { label: 'Light on their feet', desc: 'Footsteps are 25% quieter.', footScale: 0.75 },
  nightOwl: { label: 'Night owl', desc: 'Stress builds 15% slower.', stressScale: 0.85 },
  shaky: { label: 'Shaky', desc: 'Stress builds 25% faster.', stressScale: 1.25 },
  bruiser: { label: 'Bruiser', desc: 'Takedowns are 30% quicker.', workScale: { ko: 0.7 } },
  packMule: { label: 'Pack mule', desc: 'Carries 10 kg more before slowing.', carryBonus: 10 },
  greedy: { label: 'Greedy', desc: 'Loses loyalty fast if the split is thin.', loyaltyGreed: 2 },
  loyal: { label: 'Old friend', desc: 'Very hard to turn, even under arrest.', loyaltyFloor: 60 },
};

export const QUIRK_IDS = Object.keys(QUIRKS);

export const HISTORIES = [
  { text: 'Used to install alarms for a living.', effect: { hack: 1 } },
  { text: 'Did four years for a job that went loud.', effect: { nerve: 1, loyalty: -5 } },
  { text: 'Grew up climbing cranes on the docks.', effect: { climb: 1 } },
  { text: 'Ex-security guard who knows how shifts really run.', effect: { stealth: 1 } },
  { text: 'Owes the boss a favour nobody talks about.', effect: { loyalty: -10 } },
  { text: 'Once talked their way out of a police cell.', effect: { disguise: 1 } },
  { text: 'Was the getaway on a job that made the evening news.', effect: { drive: 1 } },
  { text: 'Left the army with a medal and a temper.', effect: { strength: 1, nerve: 1, loyalty: -5 } },
  { text: 'Apprenticed to a locksmith at twelve.', effect: { lockpick: 1 } },
  { text: 'Has never once been caught. So far.', effect: { nerve: 1 } },
];
