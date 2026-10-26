# Quiet Hands

A heist planning game for the browser. The player scouts a procedurally generated target, builds a crew, designs a plan on a timeline, then watches it play out in real time and adapts when it goes wrong. Guards patrol, cameras sweep, and nothing goes exactly to plan.

Read this file at the start of every session. Then read PROGRESS.md, TODO.md and DESIGN.md before touching code.

## Session start checklist

1. Read PROGRESS.md to see what was last done and what is in flight.
2. Read TODO.md for the current phase and the next unchecked item.
3. Skim DESIGN.md (data models, perception and suspicion models, timeline format, tunables) if the task touches the sim.
4. Run `npm test` to confirm the repo is green before you change anything. If it is red, fix that first.

## Tech constraints

- Vanilla JS with ES modules. HTML5 canvas. No frameworks.
- No external assets, fonts, or CDNs. All visuals are procedural. All audio is synthesised with the Web Audio API.
- The simulation must stay fully separable from rendering. It must run headless in Node with no DOM access.
- Must run by opening index.html or from a simple static server.
- Deterministic per seed and plan. Use the seeded RNG everywhere. Never call Math.random in sim code.

## Project layout

```
/src
  sim/          main loop, time, scheduling, seeded RNG
  buildings/    floor plan generator, rooms, doors, stairs, vents, dressing
  loot/         loot types, weight, hiding spots, extraction
  perception/   vision cones, light, occlusion, hearing, noise propagation
  guards/       patrols, suspicion states, investigation, comms, response ladder
  security/     cameras, sensors, locks, alarms, security rooms
  crew/         roles, skills, stress, tools, consumables
  planning/     timeline format, triggers, contingencies, ghost previews
  solver/       heist planner, par calculation, level validation
  analysis/     stress test, replay review, failure explanations
  campaign/     jobs, hiring, safehouse, heat, reputation, aftermath
  render/       blueprint look, lighting, fog of war, replay camera
  ui/           timeline editor, HUD, casing screens, menus, tutorial
  save/         serialise, load, export, import
  audio/        generative audio and effects
  data/         building templates, guard types, tool tables, tunables
/test           unit, property-based, perception, AI and solver tests
/tools          headless runners, bots, balance sims, playtest scripts
```

Keep to this layout. If you need a new top-level folder, record why in DECISIONS.md.

## Commands

- `npm test` runs all unit and property tests. Must pass before every commit.
- `npm run lint` runs ESLint and Prettier checks.
- `npm run levels` generates many seeded levels and runs the solver on each (slow).
- `npm run guards` runs the guard AI harness against scripted intruders.
- `npm run stress` runs the plan stress test on sample plans.
- `npm run bots` runs the plan-executing bots across seeds and difficulties (slow).
- `npm run playtest` runs the Playwright browser playtest and writes screenshots to /playtest-out.
- `npm start` serves the game locally.

If a command does not exist yet, create it and add it to this list.

## Rules that matter most

- **Never leave the game broken.** After every meaningful change, run the tests and load the game. A green repo is the default state.
- **Debug properly.** Find the root cause. Do not paper over a failure with a special case or a clamp unless you understand why it was needed.
- **Small verified steps.** Prefer many small changes that are each tested over one big untested rewrite.
- **Commit after each phase and after each working system.** Use clear messages in plain English.
- **Do not stop to ask questions.** Make a sensible call, write it in DECISIONS.md with the reason, and keep going.
- **Keep PROGRESS.md current.** Update it at every commit so work can resume cleanly if the session is cut off.

## Simulation invariants

These must always hold. Write property-based tests for them (fast-check) and fix the code if they fail.

- Every generated level is solvable. The solver must find at least one clean solution and at least two distinct approaches, or the generator retries. A level that fails this check never ships.
- Every room, door, key, lock and loot item is reachable through some valid route given the right tools. No sealed rooms, no keys locked behind their own doors.
- Line of sight and vision are symmetric where they should be and never pass through walls, closed doors or solid cover.
- Noise is blocked or muffled by walls in a consistent way and never travels further than its defined radius.
- Guards never walk through walls, get stuck in loops, freeze, or stand on top of each other. Every guard state has a defined exit.
- Detection builds up over time. No instant detection except in clearly defined cases (a guard physically touching you, a point-blank sighting).
- Positions, timers, stress values and meters are always finite and inside their valid ranges.
- A removed guard, camera, body or item is fully gone from every list, AI state and render pass.
- Same seed, same plan and same inputs always produce the same outcome, byte for byte.
- Pausing, stepping and fast-forwarding never change the outcome of a deterministic run.

## Design principles

- **The plan is the game.** The reward is a clever plan that works. Tools and crew exist to make plans interesting, not to replace them.
- **Fair and readable.** The player must be able to see why they were caught. No hidden instant failures. Every detection has a visible cause that appears in the replay.
- **Multiple valid approaches.** Quiet, fast, loud, clever and brute-force routes should all be possible. No single tool or crew role makes every plan trivial.
- **Guards are smart but not omniscient.** They notice real clues, share what they know, and learn within a run, but they do not read the player's mind.
- **Things go wrong in believable ways.** Failures come from the sim (a guard coming back early, a lock taking longer, a civilian wandering in), never from arbitrary dice.
- **Pause, plan, adapt.** Thinking time is always available. Pressure comes from the clock inside the world, not from rushing the player.

## Performance targets

- 60fps with 60 guards, 30 cameras and large multi-floor maps on a mid-range laptop.
- Cache visibility, update incrementally, use spatial indexing and typed arrays, and cull rendering to the visible area.
- The stress test must run 500 simulations of a plan in a few seconds. Use a batch-stepped sim or a Web Worker.
- Profile before optimising. Record findings, not guesses.
- Check long sessions and repeated runs for memory leaks.

## Testing expectations

- Unit tests for line of sight, cone edge cases, noise propagation, suspicion transitions, patrol timing, lock logic, tool effects, and save/load.
- Property-based tests for the invariants above.
- The level solver over many seeds and difficulties, with a regression test for every unsolvable level it ever found.
- The guard harness against scripted intruders, including the bad cases (hiding in a corner, standing still, running in circles).
- Balance and fairness results from the bots recorded in BALANCE.md, solver stats in SOLVER.md.
- Browser playtests with screenshots. Look at every screenshot, list the problems you find, fix them, and repeat until clean. Always check the browser console for errors.
- New feature means new tests. A bug fix means a regression test.

## Code style

- Small, focused modules with clear names. No magic numbers: put tunables in /src/data.
- Comment the why, not the what. Explain non-obvious modelling choices.
- No dead code, no commented-out blocks, no duplicated logic. Refactor as you go.
- Prefer pure functions in the sim where practical, since they are easier to test.
- Do not use em dashes in docs or in any in-game text. Prefer commas, colons or new sentences.

## Docs to maintain

- DESIGN.md: architecture, data models, perception and suspicion models, timeline format, tunables.
- DECISIONS.md: every judgement call, with the reason.
- PROGRESS.md: running log of what was done and what is next.
- TODO.md: phase checklist.
- SOLVER.md, BALANCE.md: results from the long runs and reviews.
- README.md: controls, features, how perception and guard AI work, how to run it.

## Safety and scope

- Work only inside this repository. Do not touch files outside it.
- Do not install anything global. Dev dependencies go in package.json.
- Do not add network calls or telemetry to the game.
- Do not delete saves, seeds, plans or docs without recording why in DECISIONS.md.

## Definition of done

A task is done when the code is written, tests and lint pass, the solver and guard harness are clean, the game loads in the browser with no console errors, the relevant docs are updated, and the work is committed. The project is done when every phase in TODO.md is complete and a full heist has been planned, executed and reviewed end to end without errors.
