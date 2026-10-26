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
