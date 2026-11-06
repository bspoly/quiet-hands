# Quiet Hands: Design

This document describes the architecture, the data models, the perception and suspicion models, the plan timeline format, and every tunable. It is the source of truth for how the simulation is meant to behave. When code and this file disagree, fix one of them.

## 1. Architecture

```
            +-------------------- browser only --------------------+
            |  ui/  (DOM screens, timeline editor, HUD, tutorial)    |
            |  render/ (canvas blueprint renderer, replay camera)    |
            |  audio/  (Web Audio synthesis)                         |
            +---------------------------+---------------------------+
                                        | reads world state, sends orders
            +---------------------------v---------------------------+
            |                headless, deterministic core           |
            |  sim/        world, tick loop, rng, pathfinding        |
            |  buildings/  generator, tiles, dressing, security gen  |
            |  loot/       loot tables, containers                   |
            |  perception/ line of sight, vision, light, hearing     |
            |  guards/     patrols, suspicion, AI states, response   |
            |  security/   cameras, sensors, locks, alarms           |
            |  crew/       roles, members, tools, stress, executor   |
            |  planning/   plan format, triggers, validation, ghosts |
            |  solver/     route search, plan synthesis, par         |
            |  analysis/   stress test, replay review, explanations  |
            |  campaign/   jobs, casing, hiring, heat, aftermath     |
            |  save/       serialise, validate, migrate              |
            |  data/       tunables, building types, guard and tool  |
            |              tables, names                             |
            +-------------------------------------------------------+
```

Rules:

- Nothing in the core touches the DOM, timers or `Math.random`. ESLint enforces this.
- The sim advances in fixed ticks of `TICK` seconds (0.1 s). Rendering interpolates between ticks. Speed control changes how many ticks run per animation frame, never the tick length, so pausing or fast-forwarding cannot change an outcome.
- All randomness comes from `createRng(seed)` streams. Each subsystem forks its own named stream (`rng.fork('guards')`) so adding a random draw in one system does not shift the others.
- Replays are re-simulations. A run is fully described by `{ levelSeed, plan, crew, variationSeed, orders[] }`. The replay view re-runs it and records frames.

## 2. Data models

### 2.1 Building

```js
Building = {
  seed, type, difficulty, modifiers: [id],
  width, height,                       // tiles per floor, identical for every floor
  floors: [Floor],                     // index 0 is the lowest floor (basement if present)
  groundFloor,                         // index of street level
  rooms: [Room], doors: [Door], windows: [Window],
  stairs: [{ id, x, y, floors: [f...] }],
  vents: [{ id, f, tiles: [[x, y]], ends: [roomA, roomB] }],
  entries: [Entry], exitZone: { f, x, y, w, h },
  loot: [Loot], containers: [Container],
  guards: [GuardSpec], cameras: [Camera], sensors: [Sensor], panels: [Panel],
  civilians: [CivSpec], keys: [KeyItem],
  securityRoom: roomId, schedule: Schedule,
}
Floor = {
  z,                                   // building storey, ground is 0
  tiles:   Uint8Array(W*H),            // TILE enum
  room:    Int16Array(W*H),            // room id or -1
  light:   Float32Array(W*H),          // 0 dark .. 1 bright, base lighting
  surface: Uint8Array(W*H),            // SURFACE enum, drives footstep noise
}
Room = { id, f, kind, x, y, w, h, security: 0..4, public: bool, lit: 0..1, staffOnly }
Door = { id, f, x, y, rooms: [a, b], lock: Lock, open, normallyClosed, exterior }
Lock = { type: 'none'|'pin'|'keycard'|'biometric'|'vault', level: 0..5, keyId }
Entry = { id, kind: 'front'|'loading'|'staff'|'window'|'roof'|'vent'|'sewer', f, x, y, requires: [capability] }
Loot = { id, kind, value, weight, size, f, x, y, containerId, observable, target }
Container = { id, kind: 'safe'|'case'|'drawer'|'crate'|'server', f, x, y, lock: Lock, alarmed, open }
```

### 2.2 Guard

```js
GuardSpec = { id, type, route: [Waypoint], post, shift, breaks }
Waypoint = { f, x, y, pause, look }   // look: facing during the pause
Guard (runtime) = {
  id, type, f, x, y, dir, state, stateTime, path,
  routeIdx, suspicion: 0..100,
  awareness: { [crewId]: 0..1 },        // detection progress per crew member
  stimulus: { kind, f, x, y, t } | null, // what the guard is reacting to
  memory: { clues: Set, hotspots: [{f, x, y, weight}], lastSeen: {...} },
  radio: { nextCheckIn, missed }, disabled: null | { kind, until },
  carriesKeycard: level, alertness: 0..1,
}
```

### 2.3 Crew

```js
Member = {
  id, name, role, stats: { stealth, lockpick, hack, strength, speed, nerve, disguise, climb, drive } (1..5),
  quirks: [id], history: { text, effect }, cost, cut, loyalty: 0..100,
  stress: 0..100, injury: 0..3, fatigue: 0..100, trust: 0..100,
  loadout: [{ tool, uses }],
}
CrewAgent (runtime) = { ...positional state, carrying: [lootId], posture, disguised, lane, panic }
```

### 2.4 Plan

See section 5.

### 2.5 Event

Every notable thing the sim does is appended to `world.log`:

```js
Event = { t, tick, type, actor, target, f, x, y, detail }
```

Types include `noise`, `spotted`, `awareness`, `clue`, `stateChange`, `alarm`, `doorOpen`, `lockPicked`, `ko`, `lootTaken`, `radioMissed`, `policeCalled`, `escape`, `captured`, `panic`. The replay review reads this log to explain exactly what gave the crew away.

## 3. Perception

### 3.1 Line of sight

Tiles are opaque if they are walls, closed doors, vents (inside walls) or smoke. Windows and open doors are transparent. Line of sight walks a supercover line between the two points. If the line passes exactly through a tile corner, both neighbouring tiles are tested and either one blocks (conservative). The segment is always traversed from the lexicographically smaller endpoint, so `los(a, b) === los(b, a)` exactly.

Cover (desks, crates, shelves) is low. It blocks sight of a target that is crouched or sneaking when the cover tile is within 1.5 tiles of the target and not within 1.5 tiles of the viewer. A viewer standing over the cover sees past it. This is the only asymmetry, and it is deliberate: hiding is something the target does.

### 3.2 Vision cones

Each viewer has a focused cone (narrow, full strength) and a peripheral cone (wide, weak). For a target inside range with line of sight:

```
factor = angleFactor * distanceFactor * lightFactor * postureFactor * disguiseFactor
angleFactor    = 1 in focus, peripheralFactor in periphery, 0 outside
distanceFactor = lerp(1, farFactor, d / effectiveRange)
lightFactor    = lerp(darkLight, 1, light)   (torch light counts in a guard's focus at night)
effectiveRange = range * lerp(darkRangeScale, 1, light)
```

Point-blank: a target within `pointBlank` tiles inside the cone is detected very fast, over `pointBlankTime` seconds, but it still visibly builds. Only a guard physically touching you, within `touchRange`, is instant. Being spotted is also not being caught: a guard needs `catchTime` seconds in reach to get hold of someone.

Crew hear guards through walls and doors within `crewHearGuard` tiles. Cautious crew treat a guard's predicted footsteps as a threat even with no line of sight, and the map draws a ripple for any guard heard but not seen, so the player gets the same warning. See BALANCE.md for why this exists.

### 3.3 Hearing

A noise has a loudness expressed as a radius in tiles. Propagation is a bounded Dijkstra flood from the source tile with step costs: open floor 1 (diagonal 1.41), open door 1, closed door `doorMuffle`, wall `wallMuffle`, between storeys `floorMuffle` at stairs and `ceilingMuffle` elsewhere. A listener hears the noise if the path cost to their tile is at most the radius, with intensity `1 - cost / radius`. Because every step costs at least 1, a noise never travels further than its radius. Walls muffle consistently because the cost depends only on tile types.

### 3.4 Light

Each room has a base light level from its kind and the modifiers (night shift dims offices, a power outage drops everything to emergency lighting). Corridors are lit, store rooms are dark. Smoke reduces light to zero and blocks sight. Guards carry torches at night, which light their focused cone up to `torchRange`.

## 4. Suspicion and guard AI

### 4.1 Awareness

Every guard tracks awareness per crew member, from 0 to 1. While a crew member is visible with factor `f`:

```
awareness += f * dt / detectTime * alertnessBoost * guardType.sharpness
```

When not visible it decays by `awarenessDecay` per second. Disguised crew in an area their disguise allows accumulate at `disguiseRate` and cap at `disguiseCap`, unless they do something suspicious (pick a lock, carry loot, run, stand in a restricted area).

Thresholds turn awareness into behaviour:

| Awareness | Effect |
|---|---|
| >= curiousAt (0.2) | CURIOUS: stop and turn towards the target |
| >= suspiciousAt (0.5) | SUSPICIOUS: walk to the last seen position |
| >= 1 | Spotted: ALERT or PURSUING, radio the alarm |

### 4.2 States

| State | Enter | Exit |
|---|---|---|
| PATROL | default, follows route | stimulus, break, shift change |
| POST | stationary route (one waypoint) | stimulus, break |
| BREAK | scheduled break | timer, any stimulus above curious |
| CURIOUS | weak stimulus | timer (back), awareness rises (SUSPICIOUS) |
| SUSPICIOUS | medium stimulus, clue, radio request | reach spot and look (SEARCHING or RETURNING) |
| SEARCHING | arrived at stimulus, still unresolved | timer (RETURNING), spotted (PURSUING) |
| ALERT | spotted or strong clue | reach last known spot (SEARCHING), sees target (PURSUING) |
| PURSUING | target visible after spotting | target lost for `loseTime` (SEARCHING), catch (crew captured) |
| RETURNING | done investigating | back on route (PATROL or POST) |
| DISABLED | knocked out, tranquillised, tied | KO wakes after `koDuration` (ALERT), tied needs a colleague to free |

Every state has a timer or a reachable goal, and every movement goal has a repath and a give-up fallback, so a guard can never freeze or loop. The harness in `tools/guardHarness.mjs` checks this.

### 4.3 Noticing things

Clues are world objects that guards can see: an open door that is normally closed, a missing loot item that was observable, a body (knocked out guard), a dark or looped camera feed (noticed in the security room), broken glass, a cut window, scorched thermite. Each clue has a severity. Guards remember clues they have already reacted to. Severe clues (body, missing painting) go straight to ALERT.

### 4.4 Communication

- Radio check-ins every `radioInterval` seconds. A disabled guard misses the call. After `radioGrace`, the dispatcher sends the nearest guard to the missing guard's last known position. A crew member holding a stolen radio with the face role answers instead, at the cost of `fakeRadioSuspicion * (1 - disguise/5)` dispatcher suspicion per call.
- Guards within `shareRange` of each other share known clues and part of their suspicion.
- An ALERT guard calls the nearest `backupCount` guards to the last known position.

### 4.5 Learning

When a guard reacts to something, the location is added to their memory as a hotspot. Patrol routes splice in detours to hotspots with weight above `hotspotDetour`, so a trick that works once gets harder the second time.

### 4.6 Response ladder

| Level | Name | Trigger | Consequence |
|---|---|---|---|
| 0 | Calm | default | normal routines |
| 1 | Uneasy | any guard SUSPICIOUS | that guard investigates |
| 2 | Alerted | intruder spotted, body found | guards radio, sensitivity up, backup |
| 3 | Alarm | alarm panel, sensor, guard raises alarm | police called, lockdown timer starts |
| 4 | Lockdown | `lockdownDelay` after alarm | keycard doors lock, vault seals |
| 5 | Police | `policeEta` after call | police units arrive at entrances |

A silent alarm (sensors wired to a silent panel) skips straight to the police call without alerting guards. Timers are visible to the player if they have comms intel or a police scanner.

## 5. Plan timeline format

```js
Plan = { version: 1, level, crew: [memberId], lanes: { [memberId]: Lane } }
Lane = {
  steps: [Step], branches: { [name]: [Step] }, contingencies: [Contingency],
  start: { f, x, y },                    // sandbox only: free placement
}
Step = {
  id, kind: 'move'|'wait'|'action'|'signal'|'follow'|'exit'|'enter',
  target: { f, x, y } | { ref: 'door:3' | 'guard:2' | 'camera:1' | 'loot:4' | 'panel:0' | 'container:2' | 'key:ring' },
  action: 'open'|'pick'|'hack'|'crack'|'drill'|'thermite'|'cut'|'smash'|'keycard'|'badge'|'key'|
          'grab'|'takeKey'|'takeKeycard'|'takeRadio'|'ko'|'tranq'|'tie'|'hide'|'loop'|'disarm'|'loopAll'|
          'breaker'|'emp'|'smoke'|'jam'|'distract'|'disguise'|'drop',
  entry,                                 // for kind 'enter': index into the building's entries
  member, until,                         // for kind 'follow': who to follow, and until which signal
  seconds,                               // for kind 'wait', after the trigger fires
  mode: 'sneak'|'walk'|'run', cautious: bool, autoOpen: bool,
  trigger: { kind: 'now'|'at'|'signal'|'clear'|'guardLeaves'|'cameraAway'|'after', value, guard, camera, room, tile },
  timeout,                               // patience: seconds to wait for a clear moment before committing
  onFail: branchName | 'abort',
  signal,                                // for kind 'signal'
}
Contingency = { on: 'spotted'|'alarm'|'police'|'teammateDown'|'stepFailed', branch }
```

A lane is a list of steps executed in order. A step first waits for its trigger, then performs its action. A move with `autoOpen` deals with locked doors in its way, using the quietest method its crew member has, or waits for a follower who can do it silently. Contingencies interrupt the lane and jump to a named branch, once each. Live orders during execution are recorded as `{ tick, type, member, ... }` and replayed exactly. `sanitizePlan` makes any input safe to run, dropping what it cannot understand with a warning.

## 6. Tunables

All tunables live in `src/data/tunables.js` with a default, a minimum, a maximum and the intended effect. The table below is generated by `npm run docs:tunables`.

<!-- TUNABLES:START -->
| Tunable | Default | Min | Max | Intended effect |
|---|---|---|---|---|
| `tick` | 0.1 | 0.05 | 0.25 | Seconds per simulation tick. Fixed per run; speed control never changes it. |
| `heistStart` | 7200 | 0 | 86000 | In-world start time in seconds after midnight (02:00 by default). |
| `maxHeistTime` | 1500 | 300 | 3600 | Hard cap on run length in seconds before the job is called off. |
| `walkSpeed` | 1.6 | 0.5 | 4 | Tiles per second when walking. |
| `sneakSpeed` | 0.9 | 0.3 | 2 | Tiles per second when sneaking. Quiet and low profile. |
| `runSpeed` | 3.2 | 1.5 | 6 | Tiles per second when running. Loud and very visible. |
| `staminaTime` | 25 | 5 | 120 | Seconds of running before a crew member tires and guards can run them down. |
| `tiredRunScale` | 0.78 | 0.4 | 1 | Run speed multiplier once tired. |
| `ventSpeedScale` | 0.45 | 0.2 | 1 | Speed multiplier while crawling through a vent. |
| `carrySlowPerKg` | 0.012 | 0 | 0.05 | Fractional speed lost per kilogram carried above the free allowance. |
| `carryFreeKg` | 8 | 0 | 30 | Kilograms a crew member can carry without slowing down. |
| `minCarrySpeedScale` | 0.35 | 0.1 | 1 | Heavy loot never slows a crew member below this fraction of speed. |
| `guardWalkSpeed` | 1.3 | 0.5 | 3 | Guard patrol speed in tiles per second. |
| `guardRunSpeed` | 3 | 1.5 | 5 | Guard pursuit speed in tiles per second. |
| `visionRange` | 8 | 3 | 20 | Base guard sight range in tiles in full light. |
| `fovPeripheral` | 2.1 | 0.8 | 3.1 | Full width of the peripheral cone in radians. |
| `fovFocused` | 0.7 | 0.2 | 1.5 | Full width of the focused cone in radians. |
| `peripheralFactor` | 0.3 | 0.05 | 1 | Detection strength at the edge of vision relative to focus. |
| `farFactor` | 0.35 | 0.05 | 1 | Detection strength at maximum range relative to close range. |
| `darkLight` | 0.3 | 0 | 1 | Detection strength multiplier in complete darkness. |
| `darkRangeScale` | 0.45 | 0.1 | 1 | Sight range multiplier in complete darkness. |
| `torchRange` | 5 | 0 | 12 | Range of a guard torch at night, which lights their focused cone. |
| `torchLight` | 0.75 | 0 | 1 | Light level a torch gives a lit target. |
| `pointBlank` | 1.2 | 0.5 | 2.5 | Distance in tiles inside which a seen target is detected very fast. |
| `pointBlankTime` | 0.6 | 0.1 | 2 | Seconds to full detection at point blank. Fast, but it visibly builds. |
| `touchRange` | 0.45 | 0.1 | 1 | Distance at which detection is truly instant: a guard physically touching you. |
| `sneakVisibility` | 0.7 | 0.2 | 1 | Detection multiplier for a sneaking target. |
| `runVisibility` | 1.35 | 1 | 2.5 | Detection multiplier for a running target. |
| `coverRadius` | 1.5 | 1 | 2.5 | A low target this close to cover is hidden from viewers further away. |
| `cameraRange` | 9 | 3 | 18 | Camera sight range in tiles. |
| `cameraFov` | 1.1 | 0.4 | 2.2 | Camera field of view in radians. |
| `cameraDetectTime` | 1.8 | 0.5 | 6 | Seconds of full-strength sight for a camera to flag an intruder. |
| `detectTime` | 1.2 | 0.4 | 6 | Seconds of full-strength sight for a guard to fully spot an intruder. |
| `awarenessDecay` | 0.12 | 0.02 | 1 | Awareness lost per second when the target is out of sight. |
| `curiousAt` | 0.2 | 0.05 | 0.6 | Awareness at which a guard stops and looks. |
| `suspiciousAt` | 0.5 | 0.2 | 0.9 | Awareness at which a guard walks over to investigate. |
| `disguiseRate` | 0.25 | 0 | 1 | Awareness gain multiplier for a crew member in a valid disguise. |
| `disguiseCap` | 0.6 | 0.2 | 0.95 | Awareness ceiling for a disguised crew member acting normally. |
| `alertSharpness` | 1.6 | 1 | 3 | Awareness gain multiplier for guards on alert. |
| `clueNoticeTime` | 0.8 | 0.1 | 4 | Seconds a clue must stay in view before a guard registers it. |
| `hearSuspicion` | 35 | 0 | 100 | Suspicion added by a clearly heard noise at full intensity. |
| `suspicionDecay` | 1.5 | 0 | 10 | Suspicion lost per second while nothing new happens. |
| `hearCurious` | 18 | 5 | 60 | Suspicion at which a guard stops and turns towards a sound. |
| `hearSuspicious` | 45 | 15 | 90 | Suspicion at which a guard walks over to investigate a sound. |
| `repeatNoiseEscalate` | 3 | 2 | 10 | Times a guard investigates the same spot before treating it as a real threat. |
| `turnRate` | 3.2 | 1 | 10 | Radians per second a guard can turn, so cones swing rather than snap. |
| `scanArc` | 0.9 | 0 | 2 | Half-arc in radians a pausing guard sweeps while looking around. |
| `alarmDelay` | 6 | 0 | 30 | Seconds after spotting an intruder before a guard hits the alarm. The window to silence them. |
| `freeColleagueTime` | 4 | 1 | 20 | Seconds to revive or untie a colleague. |
| `cameraDarkNotice` | 20 | 2 | 120 | Seconds before a monitor reports a dead camera feed. |
| `curiousTime` | 3 | 1 | 10 | Seconds a curious guard looks before relaxing. |
| `searchTime` | 25 | 5 | 120 | Seconds a guard searches around a spot before giving up. |
| `searchRadius` | 6 | 2 | 15 | Radius in tiles of a local search. |
| `loseTime` | 4 | 1 | 15 | Seconds without sight before a pursuing guard switches to searching. |
| `catchRange` | 0.9 | 0.5 | 1.5 | Distance at which a pursuing guard catches a crew member. |
| `catchTime` | 1.2 | 0 | 5 | Seconds in reach before a pursuing guard has hold of someone. A last chance to act. |
| `stuckTime` | 6 | 2 | 30 | Seconds of no progress before a guard repaths or gives up a goal. |
| `koDuration` | 240 | 30 | 900 | Seconds a knocked out guard stays down. |
| `tranqDuration` | 420 | 60 | 1200 | Seconds a tranquillised guard stays down. |
| `patrolJitter` | 0.35 | 0 | 1 | Fractional random variation applied to patrol pauses each circuit. |
| `breakDuration` | 90 | 20 | 400 | Seconds a guard spends on a scheduled break. |
| `shiftHandover` | 30 | 5 | 120 | Seconds guards spend handing over at a shift change. |
| `radioInterval` | 90 | 20 | 300 | Seconds between guard radio check-ins. |
| `radioGrace` | 20 | 5 | 90 | Seconds after a missed check-in before someone is sent to look. |
| `fakeRadioSuspicion` | 30 | 0 | 100 | Dispatcher suspicion added per faked check-in by an unskilled face. |
| `shareRange` | 2.5 | 1 | 6 | Distance at which two guards share what they know. |
| `backupCount` | 2 | 0 | 6 | Guards called to help when one raises the alert. |
| `hotspotDetour` | 1 | 0.2 | 5 | Hotspot weight at which a guard adds a detour to their patrol. |
| `lockdownDelay` | 45 | 0 | 300 | Seconds from alarm to lockdown. |
| `policeEta` | 150 | 30 | 900 | Seconds from a police call to police arrival. |
| `policeUnits` | 4 | 1 | 12 | Police officers who arrive. |
| `alertDecay` | 60 | 10 | 600 | Seconds of calm for the alert level to drop from 2 to 1 and from 1 to 0. |
| `noiseWalk` | 2.2 | 0.5 | 6 | Footstep radius when walking on a neutral surface. |
| `noiseSneak` | 0.9 | 0.2 | 3 | Footstep radius when sneaking. |
| `noiseRun` | 5.5 | 2 | 12 | Footstep radius when running. |
| `noiseDoor` | 3 | 0.5 | 8 | Opening or closing a door. |
| `noiseLockpick` | 1.5 | 0.2 | 5 | Picking a lock. |
| `noiseDrill` | 13 | 4 | 25 | Drilling a safe or lock. |
| `noiseThermite` | 10 | 4 | 25 | Thermite burning through a lock. |
| `noiseGlassCut` | 2.5 | 0.5 | 8 | Cutting glass quietly. |
| `noiseGlassBreak` | 14 | 5 | 25 | Smashing glass. |
| `noiseKo` | 4 | 1 | 10 | A takedown scuffle. |
| `noiseDrop` | 5 | 1 | 12 | Dropping loot or a body. |
| `noiseGun` | 30 | 10 | 60 | Gunfire. Hard mode only. |
| `noiseDistract` | 9 | 3 | 20 | A noise-maker going off. |
| `noiseEmp` | 6 | 1 | 15 | An EMP pulse crackling. |
| `doorMuffle` | 3 | 1 | 10 | Cost of noise crossing a closed door. |
| `wallMuffle` | 7 | 2 | 30 | Cost of noise crossing a wall tile. |
| `floorMuffle` | 3 | 1 | 15 | Cost of noise travelling up or down a stairwell. |
| `ceilingMuffle` | 9 | 3 | 40 | Cost of noise passing through a floor or ceiling. |
| `windowMuffle` | 4 | 1 | 10 | Cost of noise crossing a closed window. |
| `pickTimePerLevel` | 6 | 1 | 30 | Seconds per lock level to pick a pin lock at skill 3. |
| `hackTimePerLevel` | 8 | 1 | 40 | Seconds per security level to hack a reader, camera or panel. |
| `crackTimePerLevel` | 14 | 3 | 60 | Seconds per level to crack a safe quietly. |
| `drillTime` | 35 | 10 | 120 | Seconds to drill a safe or lock. |
| `thermiteTime` | 12 | 3 | 60 | Seconds for thermite to burn through. |
| `koTime` | 2.5 | 0.5 | 8 | Seconds for a takedown from behind. |
| `tieTime` | 4 | 1 | 15 | Seconds to tie up an unconscious guard. |
| `grabTime` | 2 | 0.5 | 10 | Seconds to bag a loot item. |
| `cutTime` | 8 | 2 | 30 | Seconds to cut a window or display case. |
| `skillTimeScale` | 0.22 | 0 | 0.5 | Fractional time change per skill point away from 3. |
| `loopDuration` | 180 | 30 | 900 | Seconds a looped camera feed holds before it glitches. |
| `empDuration` | 25 | 5 | 120 | Seconds an EMP disables electronics in its radius. |
| `empRadius` | 5 | 2 | 12 | Radius in tiles of an EMP. |
| `smokeDuration` | 30 | 5 | 120 | Seconds smoke blocks sight. |
| `smokeRadius` | 2.5 | 1 | 6 | Radius in tiles of a smoke bomb. |
| `jamDuration` | 90 | 10 | 600 | Seconds a jammer blocks guard radios. |
| `disguiseTime` | 6 | 1 | 30 | Seconds to change into a disguise. |
| `breakerOutage` | 60 | 10 | 300 | Seconds the lights and cameras stay down after pulling a breaker. |
| `climbTime` | 9 | 2 | 40 | Seconds to climb to an upper window or the roof at climb skill 3. |
| `ventGrateTime` | 4 | 1 | 20 | Seconds to take the grate off an exterior vent or sewer. |
| `idleEndTime` | 45 | 10 | 300 | Seconds with the whole crew idle before the sim calls the run over. |
| `crewHearGuard` | 6 | 2 | 12 | Tiles at which crew hear a guard through walls and doors. Shown as a ripple on the map. |
| `stressNearGuard` | 2.5 | 0 | 30 | Stress per second while a guard is within 4 tiles. |
| `stressSeen` | 14 | 0 | 100 | Stress per second at full awareness on you. |
| `stressAlarm` | 4 | 0 | 30 | Stress per second while the alarm is up. |
| `stressRecover` | 3 | 0 | 20 | Stress recovered per second when nothing is happening. |
| `stressLeaderAura` | 0.5 | 0 | 1 | Stress gain multiplier within comms of the planner. |
| `freezeAt` | 85 | 50 | 100 | Stress at which a nervous crew member can freeze. |
| `freezeTime` | 4 | 1 | 15 | Seconds a frozen crew member stops acting. |
| `bolt` | 97 | 60 | 100 | Stress at which a low-nerve crew member abandons the plan and runs. |
| `fenceRate` | 0.6 | 0.2 | 1 | Fraction of loot value the fence pays. |
| `bossCut` | 0.15 | 0 | 0.5 | Fraction of the payout taken by the crime boss. |
| `heatPerAlarm` | 12 | 0 | 50 | Heat gained per alarm raised. |
| `heatPerKo` | 3 | 0 | 20 | Heat gained per guard knocked out. |
| `heatDecayPerDay` | 4 | 0 | 20 | Heat lost per day lying low. |
| `violenceHeat` | 40 | 0 | 100 | Heat gained for violence in hard mode. |
| `repPerJob` | 10 | 0 | 50 | Reputation gained for a clean job. |
| `guardDensity` | 1 | 0.2 | 3 | Multiplier on guards per 400 walkable tiles at standard difficulty. |
| `cameraDensity` | 1 | 0 | 3 | Cameras per corridor segment at difficulty 1. |
| `generatorRetries` | 40 | 1 | 200 | Seeds tried before giving up on a solvable level. |
| `stressRuns` | 200 | 10 | 2000 | Default simulations per stress test. |
| `intelErrorRate` | 0.15 | 0 | 1 | Chance per guard that the stress test shifts their timing as if intel were stale. |
<!-- TUNABLES:END -->
