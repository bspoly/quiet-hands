# Decisions

Every judgement call, with the reason. Newest at the bottom.

1. **Git from GitHub Desktop.** `git` is not on PATH on this machine. The repo uses the git bundled with GitHub Desktop by full path. Nothing global was installed.
2. **Node's built-in test runner.** `node --test` needs no dependency and is fast. fast-check is the only test dependency, for property tests.
3. **Grid world with tile-centre positions.** A tile grid makes walls, doors, vents, noise propagation and line of sight exact and testable. Agents still move with float positions for smooth motion; tile centres are at `x + 0.5`.
4. **Fixed 0.1 s tick.** 10 Hz is plenty for top-down stealth timing and keeps 500-run stress tests cheap. Rendering interpolates.
5. **Vents are wall tiles.** A vent is a wall tile crew can crawl through but guards cannot path through and nobody can see through. This avoids a separate layer while keeping vents meaningful.
6. **Replays are re-simulations.** Recording `{ seed, plan, orders }` is tiny and exact, and it doubles as a determinism check.
7. **Cover concealment is the one deliberate LOS asymmetry.** Hiding behind a desk is something the target does, so it depends on the target's posture and position. Walls and doors stay strictly symmetric.
8. **Cautious movement is reactive.** A crew member in cautious mode watches guards and cameras they can see and waits or backs off when the next tile would be exposed. Plans built from this survive timing noise, which is what makes the stress test meaningful: plans that rely on fixed times are fragile, plans that rely on observation are robust.
9. **Static server for ES modules.** Browsers block ES module imports from `file://`. The game runs from `npm start` (a dependency-free Node static server). A bundler in `tools/bundle.mjs` produces a single classic-script HTML file that opens directly from disk.
10. **Playtest browser lives in node_modules.** `PLAYWRIGHT_BROWSERS_PATH=0` keeps Chromium inside the repo, since the rules forbid global installs.
11. **Plans run against belief.** Ghost previews and stress tests switch off anything intel has not found, so planning cannot leak hidden guards. The cost is that a stress test can look better than reality on a poorly cased target; the intel error rate rises with what is unknown to compensate, and the planner says so.
12. **Real runs use their own timing variation.** A preview is not a promise. Offering the same variation would make every run a replay of the preview and remove the tension the brief asks for. The stress test is what tells you how sturdy a plan is.
13. **The offered solver plan is the sturdiest of the clean ones,** picked by a small stress test, because a clean run only proves it survived one set of timings.
14. **Thinning guarantees solvability at some cost to the difficulty curve.** The brief requires every level to be solvable, so the generator thins security until the solver wins. Expert therefore does not have many more guards than Hard. Recorded in BALANCE.md as a known limit rather than hidden.
15. **The solver uses templates, not search over every action.** It chooses routes, crew and pace, and writes plans with follow, signals and camera loops. It does not use takedowns or disguises. So its results are a floor on what a player can do, and par is beatable.
16. **The moving train does not literally move.** It is a line of cars with a walkable roof, and the crew works from a rail speeder alongside. Motion would add nothing to the planning.
17. **Trust and fatigue are light.** Fatigue, injury, loyalty and betrayal all have consequences. Trust is tracked but has little effect yet.
18. **Civilians do not physically block routes, which falls short of the brief.** They notice, panic, call police and give crowd cover, but agents pass through each other. I expected blocking to risk deadlocks in single-width doors and did not build it. This was not tried and measured.
19. **Audio is unverified by ear.** It runs without errors under test, but nobody has listened to it.