# TODO

## Phase 1: Plan
- [x] DESIGN.md with architecture, data models, perception, suspicion, timeline format
- [x] Tunables table generated from src/data/tunables.js
- [x] TODO.md, DECISIONS.md, PROGRESS.md

## Phase 2: Building generator
- [ ] Seeded RNG with forked streams
- [ ] Tile model and floor arrays
- [ ] Floor plan generator per building type, multi-floor, stairs, lifts, vents
- [ ] Doors, windows, locks, keys (never behind their own door)
- [ ] Dressing: furniture, cover, light, surfaces
- [ ] Loot and containers
- [ ] Security placement: guards, routes, cameras, sensors, panels
- [ ] Modifiers that change the layout of the problem
- [ ] Tests: connectivity, door and key logic, determinism
- [ ] Debug image per seed

## Phase 3: Perception core
- [ ] Symmetric line of sight with corner rule
- [ ] Vision cones with light, range, focus, cover
- [ ] Vision polygon for rendering
- [ ] Noise propagation with muffling
- [ ] Tests: LOS, cone edges, noise through walls, performance

## Phase 4: Guard AI
- [ ] Pathfinding across floors
- [ ] Patrols with pauses, variation, breaks, shift changes
- [ ] Suspicion and awareness, all states with exits
- [ ] Clue noticing and memory, learning hotspots
- [ ] Radio, sharing, backup, dispatch
- [ ] Response ladder with timers, police
- [ ] Guard harness with scripted intruders

## Phase 5: Security and crew
- [ ] Cameras, monitoring, loops
- [ ] Motion sensors, lasers, pressure plates, alarm panels, silent alarms
- [ ] Locks, keycards, biometrics, vault timers, safes
- [ ] Roles, members, quirks, histories
- [ ] Tools and consumables
- [ ] Stress, panic, freeze, bolt
- [ ] Tests

## Phase 6: Solver
- [ ] Threat map from patrol simulation
- [ ] Route search with lock and tool handling
- [ ] Plan synthesis with follow and signals
- [ ] Sim validation, distinct approaches, generator retry
- [ ] Par: fastest and quietest
- [ ] SOLVER.md

## Phase 7: Execution engine
- [ ] Plan executor with triggers, contingencies
- [ ] Live orders recorded and replayed
- [ ] Escape and getaway
- [ ] Good bot and bad bot, punishment checks

## Phase 8: Planning UI
- [ ] Timeline editor with lanes
- [ ] Triggers, contingencies, templates
- [ ] Ghost previews and clash warnings
- [ ] Undo and redo
- [ ] Stress test tool with fragility highlights

## Phase 9: Casing and campaign
- [ ] Intel sources with uncertainty
- [ ] Hiring, safehouse, jobs, heat, reputation, rivals, boss
- [ ] Aftermath
- [ ] Save, load, export, import

## Phase 10: Rendering and polish
- [ ] Blueprint renderer, lighting, fog of war, cones
- [ ] Replay camera, animations
- [ ] Generative audio

## Phase 11: Balance
- [ ] Bots across seeds and tiers
- [ ] Style viability, tool and role dominance, fairness
- [ ] Exploit hunt and fixes
- [ ] BALANCE.md

## Phase 12: Browser playtest
- [ ] Playwright script through every screen
- [ ] Review screenshots, fix, repeat

## Phase 13: Performance
- [ ] 60 guards, 30 cameras benchmark
- [ ] 500-run stress test in a few seconds
- [ ] Memory leak check

## Phase 14: Hardening
- [ ] Fuzz save/load, corrupt plans, impossible timelines, extreme sizes
- [ ] Time-control abuse, resize, tab backgrounding

## Phase 15: Review
- [ ] Self review, dead code, duplication, magic numbers
- [ ] README

## Phase 16: Stretch
- [ ] Moving train heist polish
- [ ] Daily challenge board
- [ ] Event-driven crew banter
