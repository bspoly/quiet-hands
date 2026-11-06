// Every number that shapes how the sim feels lives here, with its valid range and the
// effect it is meant to have. DESIGN.md's tunables table is generated from this file.
// Format: name: [default, min, max, effect]

const DEFS = {
  // Time
  tick: [0.1, 0.05, 0.25, 'Seconds per simulation tick. Fixed per run; speed control never changes it.'],
  heistStart: [7200, 0, 86000, 'In-world start time in seconds after midnight (02:00 by default).'],
  maxHeistTime: [1500, 300, 3600, 'Hard cap on run length in seconds before the job is called off.'],

  // Movement
  walkSpeed: [1.6, 0.5, 4, 'Tiles per second when walking.'],
  sneakSpeed: [0.9, 0.3, 2, 'Tiles per second when sneaking. Quiet and low profile.'],
  runSpeed: [3.2, 1.5, 6, 'Tiles per second when running. Loud and very visible.'],
  staminaTime: [25, 5, 120, 'Seconds of running before a crew member tires and guards can run them down.'],
  tiredRunScale: [0.78, 0.4, 1, 'Run speed multiplier once tired.'],
  ventSpeedScale: [0.45, 0.2, 1, 'Speed multiplier while crawling through a vent.'],
  carrySlowPerKg: [0.012, 0, 0.05, 'Fractional speed lost per kilogram carried above the free allowance.'],
  carryFreeKg: [8, 0, 30, 'Kilograms a crew member can carry without slowing down.'],
  minCarrySpeedScale: [0.35, 0.1, 1, 'Heavy loot never slows a crew member below this fraction of speed.'],
  guardWalkSpeed: [1.3, 0.5, 3, 'Guard patrol speed in tiles per second.'],
  guardRunSpeed: [3.0, 1.5, 5, 'Guard pursuit speed in tiles per second.'],

  // Vision
  visionRange: [8, 3, 20, 'Base guard sight range in tiles in full light.'],
  fovPeripheral: [2.1, 0.8, 3.1, 'Full width of the peripheral cone in radians.'],
  fovFocused: [0.7, 0.2, 1.5, 'Full width of the focused cone in radians.'],
  peripheralFactor: [0.3, 0.05, 1, 'Detection strength at the edge of vision relative to focus.'],
  farFactor: [0.35, 0.05, 1, 'Detection strength at maximum range relative to close range.'],
  darkLight: [0.3, 0, 1, 'Detection strength multiplier in complete darkness.'],
  darkRangeScale: [0.45, 0.1, 1, 'Sight range multiplier in complete darkness.'],
  torchRange: [5, 0, 12, 'Range of a guard torch at night, which lights their focused cone.'],
  torchLight: [0.75, 0, 1, 'Light level a torch gives a lit target.'],
  pointBlank: [1.2, 0.5, 2.5, 'Distance in tiles inside which a seen target is detected very fast.'],
  pointBlankTime: [0.6, 0.1, 2, 'Seconds to full detection at point blank. Fast, but it visibly builds.'],
  touchRange: [
    0.45,
    0.1,
    1,
    'Distance at which detection is truly instant: a guard physically touching you.',
  ],
  sneakVisibility: [0.7, 0.2, 1, 'Detection multiplier for a sneaking target.'],
  runVisibility: [1.35, 1, 2.5, 'Detection multiplier for a running target.'],
  coverRadius: [1.5, 1, 2.5, 'A low target this close to cover is hidden from viewers further away.'],
  cameraRange: [9, 3, 18, 'Camera sight range in tiles.'],
  cameraFov: [1.1, 0.4, 2.2, 'Camera field of view in radians.'],
  cameraDetectTime: [1.8, 0.5, 6, 'Seconds of full-strength sight for a camera to flag an intruder.'],

  // Detection and suspicion
  detectTime: [1.2, 0.4, 6, 'Seconds of full-strength sight for a guard to fully spot an intruder.'],
  awarenessDecay: [0.12, 0.02, 1, 'Awareness lost per second when the target is out of sight.'],
  curiousAt: [0.2, 0.05, 0.6, 'Awareness at which a guard stops and looks.'],
  suspiciousAt: [0.5, 0.2, 0.9, 'Awareness at which a guard walks over to investigate.'],
  disguiseRate: [0.25, 0, 1, 'Awareness gain multiplier for a crew member in a valid disguise.'],
  disguiseCap: [0.6, 0.2, 0.95, 'Awareness ceiling for a disguised crew member acting normally.'],
  alertSharpness: [1.6, 1, 3, 'Awareness gain multiplier for guards on alert.'],
  clueNoticeTime: [0.8, 0.1, 4, 'Seconds a clue must stay in view before a guard registers it.'],
  hearSuspicion: [35, 0, 100, 'Suspicion added by a clearly heard noise at full intensity.'],
  suspicionDecay: [1.5, 0, 10, 'Suspicion lost per second while nothing new happens.'],

  hearCurious: [18, 5, 60, 'Suspicion at which a guard stops and turns towards a sound.'],
  hearSuspicious: [45, 15, 90, 'Suspicion at which a guard walks over to investigate a sound.'],
  repeatNoiseEscalate: [
    3,
    2,
    10,
    'Times a guard investigates the same spot before treating it as a real threat.',
  ],

  // Guard behaviour timers
  turnRate: [3.2, 1, 10, 'Radians per second a guard can turn, so cones swing rather than snap.'],
  scanArc: [0.9, 0, 2, 'Half-arc in radians a pausing guard sweeps while looking around.'],
  alarmDelay: [
    6,
    0,
    30,
    'Seconds after spotting an intruder before a guard hits the alarm. The window to silence them.',
  ],
  freeColleagueTime: [4, 1, 20, 'Seconds to revive or untie a colleague.'],
  cameraDarkNotice: [20, 2, 120, 'Seconds before a monitor reports a dead camera feed.'],
  curiousTime: [3, 1, 10, 'Seconds a curious guard looks before relaxing.'],
  searchTime: [25, 5, 120, 'Seconds a guard searches around a spot before giving up.'],
  searchRadius: [6, 2, 15, 'Radius in tiles of a local search.'],
  loseTime: [4, 1, 15, 'Seconds without sight before a pursuing guard switches to searching.'],
  catchRange: [0.9, 0.5, 1.5, 'Distance at which a pursuing guard catches a crew member.'],
  catchTime: [
    1.2,
    0,
    5,
    'Seconds in reach before a pursuing guard has hold of someone. A last chance to act.',
  ],
  stuckTime: [6, 2, 30, 'Seconds of no progress before a guard repaths or gives up a goal.'],
  koDuration: [240, 30, 900, 'Seconds a knocked out guard stays down.'],
  tranqDuration: [420, 60, 1200, 'Seconds a tranquillised guard stays down.'],
  patrolJitter: [0.35, 0, 1, 'Fractional random variation applied to patrol pauses each circuit.'],
  breakDuration: [90, 20, 400, 'Seconds a guard spends on a scheduled break.'],
  shiftHandover: [30, 5, 120, 'Seconds guards spend handing over at a shift change.'],

  // Communication
  radioInterval: [90, 20, 300, 'Seconds between guard radio check-ins.'],
  radioGrace: [20, 5, 90, 'Seconds after a missed check-in before someone is sent to look.'],
  fakeRadioSuspicion: [30, 0, 100, 'Dispatcher suspicion added per faked check-in by an unskilled face.'],
  shareRange: [2.5, 1, 6, 'Distance at which two guards share what they know.'],
  backupCount: [2, 0, 6, 'Guards called to help when one raises the alert.'],
  hotspotDetour: [1, 0.2, 5, 'Hotspot weight at which a guard adds a detour to their patrol.'],

  // Response ladder
  lockdownDelay: [45, 0, 300, 'Seconds from alarm to lockdown.'],
  policeEta: [150, 30, 900, 'Seconds from a police call to police arrival.'],
  policeUnits: [4, 1, 12, 'Police officers who arrive.'],
  alertDecay: [60, 10, 600, 'Seconds of calm for the alert level to drop from 2 to 1 and from 1 to 0.'],

  // Noise radii in tiles
  noiseWalk: [2.2, 0.5, 6, 'Footstep radius when walking on a neutral surface.'],
  noiseSneak: [0.9, 0.2, 3, 'Footstep radius when sneaking.'],
  noiseRun: [5.5, 2, 12, 'Footstep radius when running.'],
  noiseDoor: [3, 0.5, 8, 'Opening or closing a door.'],
  noiseLockpick: [1.5, 0.2, 5, 'Picking a lock.'],
  noiseDrill: [13, 4, 25, 'Drilling a safe or lock.'],
  noiseThermite: [10, 4, 25, 'Thermite burning through a lock.'],
  noiseGlassCut: [2.5, 0.5, 8, 'Cutting glass quietly.'],
  noiseGlassBreak: [14, 5, 25, 'Smashing glass.'],
  noiseKo: [4, 1, 10, 'A takedown scuffle.'],
  noiseDrop: [5, 1, 12, 'Dropping loot or a body.'],
  noiseGun: [30, 10, 60, 'Gunfire. Hard mode only.'],
  noiseDistract: [9, 3, 20, 'A noise-maker going off.'],
  noiseEmp: [6, 1, 15, 'An EMP pulse crackling.'],

  // Noise propagation costs
  doorMuffle: [3, 1, 10, 'Cost of noise crossing a closed door.'],
  wallMuffle: [7, 2, 30, 'Cost of noise crossing a wall tile.'],
  floorMuffle: [3, 1, 15, 'Cost of noise travelling up or down a stairwell.'],
  ceilingMuffle: [9, 3, 40, 'Cost of noise passing through a floor or ceiling.'],
  windowMuffle: [4, 1, 10, 'Cost of noise crossing a closed window.'],

  // Crew actions (seconds at skill 3)
  pickTimePerLevel: [6, 1, 30, 'Seconds per lock level to pick a pin lock at skill 3.'],
  hackTimePerLevel: [8, 1, 40, 'Seconds per security level to hack a reader, camera or panel.'],
  crackTimePerLevel: [14, 3, 60, 'Seconds per level to crack a safe quietly.'],
  drillTime: [35, 10, 120, 'Seconds to drill a safe or lock.'],
  thermiteTime: [12, 3, 60, 'Seconds for thermite to burn through.'],
  koTime: [2.5, 0.5, 8, 'Seconds for a takedown from behind.'],
  tieTime: [4, 1, 15, 'Seconds to tie up an unconscious guard.'],
  grabTime: [2, 0.5, 10, 'Seconds to bag a loot item.'],
  cutTime: [8, 2, 30, 'Seconds to cut a window or display case.'],
  skillTimeScale: [0.22, 0, 0.5, 'Fractional time change per skill point away from 3.'],
  loopDuration: [180, 30, 900, 'Seconds a looped camera feed holds before it glitches.'],
  empDuration: [25, 5, 120, 'Seconds an EMP disables electronics in its radius.'],
  empRadius: [5, 2, 12, 'Radius in tiles of an EMP.'],
  smokeDuration: [30, 5, 120, 'Seconds smoke blocks sight.'],
  smokeRadius: [2.5, 1, 6, 'Radius in tiles of a smoke bomb.'],
  jamDuration: [90, 10, 600, 'Seconds a jammer blocks guard radios.'],
  disguiseTime: [6, 1, 30, 'Seconds to change into a disguise.'],
  breakerOutage: [60, 10, 300, 'Seconds the lights and cameras stay down after pulling a breaker.'],
  climbTime: [9, 2, 40, 'Seconds to climb to an upper window or the roof at climb skill 3.'],
  ventGrateTime: [4, 1, 20, 'Seconds to take the grate off an exterior vent or sewer.'],
  idleEndTime: [45, 10, 300, 'Seconds with the whole crew idle before the sim calls the run over.'],

  crewHearGuard: [
    6,
    2,
    12,
    'Tiles at which crew hear a guard through walls and doors. Shown as a ripple on the map.',
  ],

  // Stress
  stressNearGuard: [2.5, 0, 30, 'Stress per second while a guard is within 4 tiles.'],
  stressSeen: [14, 0, 100, 'Stress per second at full awareness on you.'],
  stressAlarm: [4, 0, 30, 'Stress per second while the alarm is up.'],
  stressRecover: [3, 0, 20, 'Stress recovered per second when nothing is happening.'],
  stressLeaderAura: [0.5, 0, 1, 'Stress gain multiplier within comms of the planner.'],
  freezeAt: [85, 50, 100, 'Stress at which a nervous crew member can freeze.'],
  freezeTime: [4, 1, 15, 'Seconds a frozen crew member stops acting.'],
  bolt: [97, 60, 100, 'Stress at which a low-nerve crew member abandons the plan and runs.'],

  // Campaign
  fenceRate: [0.6, 0.2, 1, 'Fraction of loot value the fence pays.'],
  bossCut: [0.15, 0, 0.5, 'Fraction of the payout taken by the crime boss.'],
  heatPerAlarm: [12, 0, 50, 'Heat gained per alarm raised.'],
  heatPerKo: [3, 0, 20, 'Heat gained per guard knocked out.'],
  heatDecayPerDay: [4, 0, 20, 'Heat lost per day lying low.'],
  violenceHeat: [40, 0, 100, 'Heat gained for violence in hard mode.'],
  repPerJob: [10, 0, 50, 'Reputation gained for a clean job.'],

  // Generator
  guardDensity: [1, 0.2, 3, 'Multiplier on guards per 400 walkable tiles at standard difficulty.'],
  cameraDensity: [1, 0, 3, 'Cameras per corridor segment at difficulty 1.'],
  generatorRetries: [40, 1, 200, 'Seeds tried before giving up on a solvable level.'],

  // Stress test
  stressRuns: [200, 10, 2000, 'Default simulations per stress test.'],
  intelErrorRate: [
    0.15,
    0,
    1,
    'Chance per guard that the stress test shifts their timing as if intel were stale.',
  ],
};

export const TUNABLES = Object.fromEntries(
  Object.entries(DEFS).map(([k, [value, min, max, effect]]) => [k, { value, min, max, effect }]),
);

// Default values as a plain object. The sim reads world.tun, which starts as a copy of this.
export const T = Object.freeze(Object.fromEntries(Object.entries(DEFS).map(([k, [v]]) => [k, v])));

export function makeTunables(overrides = {}) {
  const tun = { ...T };
  for (const [k, v] of Object.entries(overrides)) {
    const meta = TUNABLES[k];
    if (!meta || typeof v !== 'number' || !Number.isFinite(v)) continue;
    tun[k] = Math.min(meta.max, Math.max(meta.min, v));
  }
  return tun;
}
