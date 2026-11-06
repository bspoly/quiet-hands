# TODO

## Phase 1: Plan
- [x] DESIGN.md with architecture, data models, perception, suspicion, timeline format
- [x] Tunables table generated from src/data/tunables.js
- [x] TODO.md, DECISIONS.md, PROGRESS.md

## Phase 2: Building generator
- [x] Seeded RNG with forked streams
- [x] Tile model and floor arrays
- [x] Floor plan generator per building type, multi-floor, stairs, lifts, vents
- [x] Doors, windows, locks, keys (never behind their own door)
- [x] Dressing: furniture, cover, light, surfaces
- [x] Loot and containers
- [x] Security placement: guards, routes, cameras, sensors, panels
- [x] Modifiers that change the layout of the problem
- [x] Tests: connectivity, door and key logic, determinism
- [x] Debug image per seed

## Phase 3: Perception core
- [x] Symmetric line of sight with corner rule
- [x] Vision cones with light, range, focus, cover
- [x] Vision polygon for rendering
- [x] Noise propagation with muffling
- [x] Tests: LOS, cone edges, noise through walls, performance

## Phase 4: Guard AI
- [x] Pathfinding across floors
- [x] Patrols with pauses, variation, breaks, shift changes
- [x] Suspicion and awareness, all states with exits
- [x] Clue noticing and memory, learning hotspots
- [x] Radio, sharing, backup, dispatch
- [x] Response ladder with timers, police
- [x] Guard harness with scripted intruders

## Phase 5: Security and crew
- [x] Cameras, monitoring, loops
- [x] Motion sensors, lasers, pressure plates, alarm panels, silent alarms
- [x] Locks, keycards, biometrics, vault timers, safes
- [x] Roles, members, quirks, histories
- [x] Tools and consumables
- [x] Stress, panic, freeze, bolt
- [x] Tests

## Phase 6: Solver
- [x] Threat map from patrol simulation
- [x] Route search with lock and tool handling
- [x] Plan synthesis with follow and signals
- [x] Sim validation, distinct approaches, generator retry
- [x] Par: fastest and quietest
- [x] SOLVER.md

## Phase 7: Execution engine
- [x] Plan executor with triggers, contingencies
- [x] Live orders recorded and replayed
- [x] Escape and getaway
- [x] Good bot and bad bot, punishment checks

## Phase 8: Planning UI
- [x] Timeline editor with lanes
- [x] Triggers, contingencies, templates
- [x] Ghost previews and clash warnings
- [x] Undo and redo
- [x] Stress test tool with fragility highlights

## Phase 9: Casing and campaign
- [x] Intel sources with uncertainty
- [x] Hiring, safehouse, jobs, heat, reputation, rivals, boss
- [x] Aftermath
- [x] Save, load, export, import

## Phase 10: Rendering and polish
- [x] Blueprint renderer, lighting, fog of war, cones
- [x] Replay camera, animations
- [x] Generative audio

## Phase 11: Balance
- [x] Bots across seeds and tiers
- [x] Style viability, tool and role dominance, fairness
- [x] Exploit hunt and fixes
- [x] BALANCE.md

## Phase 12: Browser playtest
- [x] Playwright script through every screen
- [x] Review screenshots, fix, repeat

## Phase 13: Performance
- [x] 60 guards, 30 cameras benchmark
- [x] 500-run stress test in a few seconds
- [x] Memory leak check

## Phase 14: Hardening
- [x] Fuzz save/load, corrupt plans, impossible timelines, extreme sizes
- [x] Time-control abuse, resize, tab backgrounding

## Phase 15: Review
- [x] Self review, dead code, duplication, magic numbers
- [x] README

## Phase 16: Stretch
- [x] Moving train target
- [x] Daily challenge board
- [x] Event-driven crew banter
- [x] Shareable plan codes for a seed
- [ ] Co-op planning, two people each controlling half the crew
- [ ] Live ghost racing against a shared plan
- [ ] Live-wire mode: a rival crew racing you to the same target
