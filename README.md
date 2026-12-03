# Ember Ridge Rally

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![make.fun · rank](https://make.fun/badge/best-racing-game-20261202-2000/ccczb66/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![make.fun · reward](https://make.fun/badge/best-racing-game-20261202-2000/ccczb66/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

A top-down 2D canvas racing game: three laps around the Ember Ridge
circuit against three AI rivals. A long start straight, a hairpin on the
right, and fast S-curves across the top — the whole track is visible in a
single screenshot, with a checkered start/finish line, numbered
checkpoints, live standings and a minimap.

## How to run

```sh
node serve.ts
```

Then open <http://localhost:8080> in a desktop browser. No build step,
no network requests at runtime, no external libraries — just static files
under `game/`.

## Controls

- **Up / W** — accelerate
- **Down / S** — brake (and reverse)
- **Left / Right** or **A / D** — steer (steering bites harder at speed)
- **Enter** — start the race
- **R** — restart
- Click or tap — start or restart

## Rules

- 3 laps around the closed Ember Ridge circuit.
- 7 checkpoints per lap, in strict order. A lap only counts after all 7
  checkpoints are passed and the car crosses the checkered start/finish
  line — cutting the course earns nothing.
- Off-track grass caps your speed and drags hard; the racing line is
  fastest.
- The HUD shows your position (P1/4), lap, race timer, best lap, speed
  in km/h, live standings and a minimap.
- The finish screen shows your total time, best lap, all three lap
  times and the full standings.

## Screenshots

Four staged shots, all reproducible from seed 1 (see `shots.json`):

1. `1-title.jpg` — the title screen, cars on the grid.
2. `2-race.jpg` — lap 2, chasing a rival through the top curves.
3. `3-finish.jpg` — final lap, about to cross the checkered line with a
   FINAL LAP message showing.
4. `4-results.jpg` — race over, player wins, all times filled in.

## Self-test

Open <http://localhost:8080/?selftest=1&seed=1>. The page runs the real
game logic headlessly: a scripted autopilot drives all three laps and
checks the lap counter, the lap times, the off-track slowdown and the
checkpoint gate, then reports PASS or FAIL in the page.

## Determinism

Pass `?seed=N` to reproduce the same scenery and rival behaviour. The
screenshots use seed 1.
