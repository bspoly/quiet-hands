# Progress

Running log. Newest entry at the top. Each entry says what was done and what is next.

## Phase 1: Plan (done)
- Scaffolding: package.json, ESLint (bans Math.random and DOM in sim code), Prettier, fast-check, Playwright.
- DESIGN.md with architecture, data models, perception, suspicion, plan format. Tunables table generated from `src/data/tunables.js` by `npm run docs:tunables`.
- Seeded RNG (`src/sim/rng.js`) with forked streams and a daily seed.
- Next: Phase 2, building generator.
