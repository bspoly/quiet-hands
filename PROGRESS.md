# Progress

Running log. Newest entry at the top. Each entry says what was done and what is next.

## Phase 16: Stretch (done in part)
- Done, with tests: moving-train target, daily challenge with a local board, event-driven crew banter, shareable plan codes for a seed (a lightweight form of ghost mode).
- Not built: co-op planning, racing a ghost live, and a live rival crew on the same target. Rivals exist only as an abstract campaign pressure.

## Phase 15: Review (done)
- Dead-code scan of every export, Prettier over everything, README, DESIGN brought back in line with the code.
- Gaps against the brief closed at this point: inside person now starts inside, vault time locks added, schedule intel now shown in the planner.

## Phase 14: Hardening (done)
- `npm run fuzz`: hostile plans on all target types, and byte-flipped saves and level codes. Found and fixed a move step with an empty target that crashed the pathfinder.
- Circular signal waits now end the run rather than waiting out the 25-minute cap.
- Extreme sizes generate validly or refuse cleanly. Playtest hammers time controls, resizes mid-run and hides the tab.

## Phase 13: Performance (done)
- `npm run perf` and `npm run perf:render`, measured at 60 guards and 30 cameras on an expert casino.
- Sim tick: mean 0.19 ms, p99 1.37 ms, worst 7.82 ms.
- Tick plus canvas draw, flushed each frame, in headless Chromium with software rendering: mean 5.7 ms, p95 6.4 ms, worst 22.5 ms, against 16.7 ms for a 60 fps frame. Only the guards on the visible floor are drawn. Not measured on a real mid-range laptop.
- Stress test, 500 runs: 16.6 s on one thread, 5.5 s on workers in the browser. The profile is flat, with no single hotspot, so no optimisation was attempted.
- Memory: heap stays at 9 to 10 MB over 900 runs.

## Phase 12: Browser playtest (done)
- `npm run playtest` plays the real game through every screen and fails on any console error. Found and fixed: stray text in the sidebar, the HUD rebuilding under the pointer and eating clicks, squashed guard lanes, the cinematic camera moving when nothing was playing, undo not restoring the crew.

## Phase 11: Balance (done)
- `npm run balance`. Findings and the rule changes they caused are in BALANCE.md.

## Phases 8 to 10: UI, campaign, rendering (done)
- Planner, casing, execution, review, tutorial, sandbox, editor, safehouse, settings, renderer, audio.

## Phases 5 to 7: Crew, solver, execution (done)
- Tools, stress, executor, solver with sim validation, stress test, explanations, good and bad bots.

## Phases 2 to 4: Generator, perception, guards (done)

## Phase 1: Plan (done)

## What is next
See TODO.md, Phase 16 and the known limits in BALANCE.md. The largest open question is how it feels to a person: no human has played it yet.
