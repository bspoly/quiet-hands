# Quiet Hands

A deep heist planning game for the browser. Case a procedurally generated target, assemble a crew, build the plan on a timeline, then watch it play out in real time and adapt when it goes wrong.

Vanilla JavaScript and canvas, no frameworks, no external assets. All visuals are procedural and all audio is synthesised.

## Run it

Either of these:

- Open `quiet-hands.html` directly: the whole game in one file. Stress tests and level generation run on the page rather than on worker threads, so they take longer.
- Or run a local server for the full version:

```bash
npm install
```

```bash
npm start
```

Then go to http://localhost:8080.

## How to play

1. **Start with the Tutorial.** Three small heists teach the planner.
2. **Case.** In a campaign, spend days, money and heat on intel. Everything dark on the map is unknown, and intel can be stale or wrong.
3. **Plan.** Pick a crew. Select someone and click the map to give them steps. Each step can wait on a trigger: a time, a signal, a guard moving off, a camera looking away, or nobody watching. Every edit re-simulates, so the timeline, routes and warnings are always the sim's own answer. It only knows what you know.
4. **Stress test.** Runs the plan hundreds of times with shifted guards, unlucky locks and stale intel, then tells you the success rate, what goes wrong first, who is most at risk and which step is the weakest link.
5. **Run.** Pause whenever you like. Click the map to give a live order, trigger a contingency, or call it off.
6. **Review.** A full replay, what gave you away, guard states over time, how you compare with the solver's par, and the payout.

### Controls

| Key or mouse | Does |
|---|---|
| Space | Pause a run; play the preview or replay |
| `=` and `-` | Faster and slower |
| `e` and `q` | Up and down a floor |
| Ctrl+Z, Ctrl+Y | Undo and redo in the planner |
| Delete | Delete the selected step |
| Click the map | Actions at that spot |
| Drag, wheel | Pan and zoom |
| Hover | Explains almost anything |

Keys can be remapped in Settings, along with the colour-blind palettes and assists.

### Modes

- **Campaign:** linked jobs, hiring, a safehouse, funds, heat, rivals, a crime boss, and reputation that unlocks harder and richer targets.
- **Daily challenge:** the same seed for everyone each day, with a local best-times board.
- **Sandbox:** any target, any crew, any tool, free placement.
- **Level editor:** edit a target and share it as a code. The solver has to beat it before you can publish.
- **Plan sharing:** send a plan code for a seed. Same seed and same plan play out the same way.

Targets: bank, museum, casino, mansion, research lab, embassy, warehouse and moving train, across four difficulty tiers and five modifiers.

## How the simulation works

The sim is a headless, deterministic core that runs the same in Node and in the browser. It advances in fixed 0.1 s ticks. Speed only changes how many ticks run per frame, so pausing and fast-forward can never change an outcome. All randomness comes from seeded streams. A replay is just a re-simulation of the seed, plan and recorded orders.

### Perception

- **Line of sight** walks the tiles between two points, always from the same end, so it is exactly symmetric. A line through a corner is blocked if either neighbour blocks, so sight cannot slip between diagonal walls.
- **Vision** has a focused cone and a weak peripheral one. Strength depends on angle, distance, light and posture. Sneaking behind low cover hides you from anyone further away than the cover.
- **Hearing** floods outward from the noise. Walls, doors and floors add cost, and every step costs at least its length, so a noise never travels past its radius.
- **Detection builds.** Awareness fills over time and shows above the guard's head. Point blank is fast but visible. Only touching is instant, and being seen is not yet being caught.

### Guard AI

Guards move through patrol, post, break, curious, suspicious, searching, alert, pursuing and returning. Every state has a timer or reachable goal, with a repath and give-up fallback, so nobody freezes or loops.

They notice real clues: open doors, missing loot, bodies, dead camera feeds, cut windows. They radio in, and a missed check-in sends someone to look. They share what they know when they meet, call backup, and remember: places that fooled them get added to their patrol, and the same trick works less each time.

The response ladder runs Calm, Uneasy, Alerted, Alarm, Lockdown, Police, with visible timers. Cameras only matter if someone is at the monitors; otherwise they record evidence that becomes heat later. Shift changes reverse the routes you learned.

### The solver

The solver writes real plans in the same format a player does and runs them through the full sim, so it cannot disagree with the game. Every shipped level has at least one clean solution and at least two distinct ways in, or the generator retries, thinning security if it must. It also sets par: the fastest and quietest clean runs. See [SOLVER.md](SOLVER.md).

## Development

```bash
npm test
```

| Command | Does |
|---|---|
| `npm run lint` | ESLint and Prettier. ESLint bans `Math.random` and the DOM in sim code |
| `npm run guards` | Guard harness against scripted intruders |
| `npm run levels` | Solves many levels and writes SOLVER.md |
| `npm run stress` | Stress tests sample plans |
| `npm run bots` | Good and deliberately bad plans across seeds |
| `npm run balance` | The balance sweep, which writes BALANCE.md |
| `npm run perf` | Sim performance at 60 guards and 30 cameras |
| `npm run perf:render` | Tick plus draw cost in a real browser at the same load |
| `npm run fuzz` | Hostile plans and corrupted files |
| `npm run playtest` | Plays the real game in Chromium, with screenshots in `playtest-out/` |
| `npm run bundle` | Rebuilds `quiet-hands.html` |
| `npm run debug-images` | A floor plan image per seed |

The playtest needs a browser, kept inside the repo rather than installed globally. Set the environment variable `PLAYWRIGHT_BROWSERS_PATH` to `0`, then run:

```bash
npx playwright install chromium
```

Keep the variable set when you run `npm run playtest`.

Docs: [DESIGN.md](DESIGN.md) for models and every tunable, [DECISIONS.md](DECISIONS.md) for judgement calls, [BALANCE.md](BALANCE.md) for results and known limits, [PROGRESS.md](PROGRESS.md) for the log.
