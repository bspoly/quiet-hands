You are building "Quiet Hands", a deep heist planning game for the browser. The player scouts a procedurally generated target, assembles a crew, builds a detailed plan on a timeline, then watches it play out in real time and adapts when things go wrong. Guards patrol, cameras sweep, alarms trip, and nothing goes exactly to plan. Work autonomously for the whole session. Do not stop to ask me questions. Make sensible decisions, record them in DECISIONS.md, and keep going until every phase is done and verified.

## Tech constraints
- Vanilla JS (ES modules), HTML5 canvas, no frameworks, no external assets or CDNs
- Split into files under /src: sim, buildings, perception, guards, security, crew, planning, solver, render, ui, save, audio, data
- Runs by opening index.html or via a simple static server
- All visuals procedural, all audio synthesised with the Web Audio API
- The simulation must be fully separable from rendering so it can run headless in Node
- Deterministic for a given seed and plan. Use a seeded RNG everywhere, never Math.random in sim code

## The core idea
The fun is in the plan. The player studies a building, spots the gaps in the guards' routines, and builds a clever sequence of actions across several crew members. Then the plan runs, and the pleasure is watching it work, or watching it fall apart and scrambling to save it. The guards must feel smart and fair, and every level must be solvable in more than one way.

## Procedural targets
1. Building generator: floor plans with rooms, corridors, stairs, lifts, vents, roofs, basements, loading docks and utility spaces, with believable layouts per type (bank, museum, casino, mansion, research lab, embassy, warehouse, moving train). Multiple floors.
2. Dressing: furniture, cover, props, windows, locked doors, safes, display cases, server rooms, staff areas, and civilians where it makes sense.
3. Loot: several kinds with value, weight, size and hiding spots (cash, jewels, art, data, prototypes, a person to extract). Carrying heavy loot slows you down.
4. Security design: a generator that places guards, cameras, locks, sensors and alarms in a way that is dense enough to be a challenge and always leaves at least one valid approach.
5. Difficulty tiers and modifiers (night shift, holiday staffing, renovations, a VIP visit, a power outage scheduled for later) that change the layout of the problem, not just the numbers.
6. Seeds: share a heist by seed. Daily seed challenge.

## Security and guard AI
1. Vision: proper vision cones with range, angle, light level, and occlusion by walls, doors and cover. Peripheral vs focused vision, and slower detection at the edge or in shadow.
2. Hearing: footsteps by surface and speed, noise from tools, breaking glass, doors, dropped items, and gunfire. Noise travels and is blocked or muffled by walls.
3. Suspicion model: guards move through states (unaware, curious, suspicious, searching, alert, pursuing, returning to post). Detection builds up over time rather than flipping instantly. Guards notice small things: an open door that should be closed, a missing painting, an unconscious colleague, a camera that went dark.
4. Patrols: routes with waypoints, pauses, shift changes, break times, scheduled tasks, and variation so no two circuits are exactly the same. Guards talk to each other, call for backup, check on missed radio calls, and investigate each other's silence.
5. Response: a believable escalation ladder from local search to lockdown to police arrival, with timers the player can see and plan against. Different guard types (rent-a-cop, private security, specialist response, police, dogs).
6. Security systems: cameras (fixed, sweeping, with blind spots and monitoring guards), motion sensors, laser grids, pressure plates, keycard doors, biometric locks, vault timers, alarm panels, silent alarms, and a security room that can be taken over or looped.
7. Civilians: they notice, panic, call the police, and block routes. They can also be useful (a crowd as cover).
8. Learning: guards remember what they have seen this run and adjust patrols, which means plans that rely on repeating one trick get harder.

## Crew and tools
1. Roles with distinct abilities: the planner/leader, a lockpick or safecracker, a hacker, a face/con artist, muscle, a driver, a climber, an inside person. Each with stats, quirks, costs, loyalty, and a personal history that can matter.
2. Skills that matter in the simulation: lock difficulty vs skill, hacking speed, noise level, disguise quality, carrying capacity, speed, nerves under pressure.
3. Tools and consumables: lockpicks, drills, thermite, EMP, smoke bombs, jammers, cameras to loop, disguises, forged badges, tranquillisers, noise-makers, rope, glass cutters, blueprints, comms. Each with limited uses, noise and time.
4. Non-lethal by default: knockouts, tranqs, tying up, hiding bodies, with real consequences if guards are found. Optional hard mode where violence escalates heat sharply.
5. Crew state: stress, injury, fatigue, trust, and the ability to panic, freeze, go off-plan, or betray under bad enough circumstances.

## The three phases of play
1. **Casing:** gather intel with uncertainty. Walk the street, case windows, bribe staff, hack feeds, study blueprints. Each source reveals parts of the layout and patrols and costs time, money or risk. Intel may be stale, partial or wrong, which the plan has to survive.
2. **Planning:** a timeline editor where each crew member has a lane. Place moves, waits, actions, tool uses and signals, with triggers ("when the guard leaves the corridor", "when the camera faces away", "at 02:14"). Contingency branches ("if spotted, do this"). Ghost previews of each crew member's route against guard patrols, with warnings for clashes. Undo and redo, templates for common moves, and the ability to simulate the plan forward at any speed.
3. **Execution:** the plan runs in real time. The player can pause and issue live orders, call off the heist, trigger a contingency, or improvise. Things go wrong in realistic ways. Then escape, with the heat and the getaway, and the aftermath: payout, split, reputation, injuries, lost crew, and consequences in the next job.

## Plan analysis (the signature feature)
- A "stress test" tool that runs the player's plan hundreds of times with randomised guard timing, noise, bad luck and intel errors, and reports the success rate, the most common failure points, which crew member is most at risk, and which step is the weakest link. It highlights where the plan is fragile on the timeline.
- A "replay and review" view after every run, with the full timeline, camera angles, guard states over time, and an explanation of exactly what gave the crew away.
- A par system: a solver computes the fastest clean route and the quietest route, and the player can compare their plan to it after the run.

## Meta and progression
- A campaign of linked jobs with a growing crew, a safehouse, funds, heat, rivals, a crime boss, and a reputation that unlocks harder and richer targets.
- Hiring pool and crew development between jobs.
- Sandbox mode with free placement of crew and tools, and a level editor where the player can build and share their own targets, which must pass the solver before they can be published.
- Achievements: ghost run, no alarms, no knockouts, solo run, under par, perfect stress-test score.
- Settings: difficulty, colour-blind palette, key remapping, speed control, assist options (show guard cones always, show noise radius).
- Save, load, export and import.

## Feel and polish
- A clean, stylish top-down blueprint look, with fog of war, soft lighting, readable vision cones, and a satisfying tension when a guard turns the corner. A cinematic replay camera.
- Generative audio: ambient tension that rises with suspicion, footsteps by surface, alarms, a heartbeat when you are nearly caught, and a satisfying cue when the plan clicks.
- UI that is dense but legible, with tooltips everywhere, and a tutorial that teaches through small heists.
- Pause-and-think moments never feel punished. Hard decisions must feel earned, not cheap.

## Process (follow in order, commit to git after each phase)
Phase 1, Plan: write DESIGN.md with architecture, data models (building, guard, crew, plan, event), the perception and suspicion models, the timeline format, and a table of every tunable with default, min, max and intended effect. Write TODO.md and keep it current.
Phase 2, Building generator: floor plans, rooms, doors, stairs, vents, loot and security placement, headless, with tests for connectivity, door and key logic, and determinism. Render a debug image per seed.
Phase 3, Perception core: vision cones with occlusion, light, hearing and noise propagation. Node unit tests for line of sight, cone edge cases, noise through walls, and performance on large maps. All must pass.
Phase 4, Guard AI: patrols, suspicion states, investigation, communication, shift changes, response ladder, memory. Write a headless harness that runs guards against scripted intruders and checks behaviour is believable and never gets stuck, loops forever, walks through walls or freezes.
Phase 5, Security and crew: cameras, sensors, locks, alarms, tools, roles, stress, with tests.
Phase 6, Solver: write a planner that searches for valid heists (a path, a timeline and a tool use for each crew member) on any generated building. Every generated level must have at least one clean solution and at least two distinct approaches, or the generator must retry. Record solver stats in SOLVER.md.
Phase 7, Execution engine: run a plan on the sim, with randomness, contingencies, live orders and escape. Write a bot that plays plans from the solver and one that plays deliberately bad plans, and verify that the sim punishes mistakes in a believable way.
Phase 8, Planning UI: timeline editor, ghost previews, triggers, contingencies, undo and redo, templates, the stress test tool.
Phase 9, Casing and campaign: intel gathering, hiring, safehouse, jobs, heat, reputation, aftermath, save and load.
Phase 10, Rendering and polish: lighting, fog of war, vision cones, replay camera, animations, audio.
Phase 11, Balance and fairness: bots play thousands of heists across seeds and difficulty tiers. Check that each difficulty is winnable, that loud, quiet and fast styles are all viable, that no single tool or crew role dominates, and that guard detection feels fair. Look for exploits (a guard that can be baited forever, a door that cannot be seen through, an unfair instant detection) and fix the rules. Record results in BALANCE.md.
Phase 12, Browser playtest: use Playwright (install it if needed) to load the game, follow the tutorial, case a target, build a plan, run the stress test, execute, review the replay, save and load, and screenshot every major screen. Review the screenshots, list every visual or usability problem, fix them all, and repeat until clean. Check the console for errors on every run.
Phase 13, Performance: target 60fps with 60 guards, 30 cameras and large multi-floor maps on a mid-range laptop. Use spatial indexing, cached visibility, incremental updates, typed arrays and level-of-detail rendering. Make the stress test fast enough to run 500 simulations in a few seconds (a Web Worker or batch-stepped sim is fine). Test for memory leaks.
Phase 14, Hardening: fuzz save and load, corrupt plans, impossible timelines, extreme building sizes, rapid time-control abuse, window resize and tab backgrounding.
Phase 15, Review: strict senior-engineer review of your own code. Remove dead code, duplication and magic numbers. Update the README with controls, features, how perception and guard AI work, and how to run it.
Phase 16, Stretch: with remaining time add the best extras you can think of, such as a moving-train heist, a co-op planning mode where two people each control half the crew, a ghost mode that lets you share plans and race them, a live-wire mode with a rival crew racing you to the same target, a fully voiced-in-text crew with banter driven by events, or a daily challenge board. Each needs tests and a balance check.

## Rules
- Never leave the game in a broken state. After every change, run the tests and load the game.
- Debug properly rather than working around failures.
- Prefer many small verified steps over big untested rewrites.
- Keep PROGRESS.md updated so work can resume cleanly if interrupted.
- Do not finish until Phase 15 is complete and the game has been played end to end without console errors. Then give me a short summary of what exists, the cleverest plan you or the solver found, and what you would build next.
