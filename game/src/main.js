"use strict";
// Ember Ridge Rally -- game loop, driving, race rules, rendering and HUD.
// One job: run the race. Track geometry lives in track.js, shot staging
// in shots.js and the headless checks in selftest.js.

const CANVAS_WIDTH = 1280;
const CANVAS_HEIGHT = 800;
const VIEW_SCALE = 0.8;
const TOTAL_LAPS = 3;
const MAX_SPEED = 540;
const GRASS_MAX_SPEED = 175;
const ACCELERATION = 470;
const BRAKE_FORCE = 820;
const CHECKPOINT_RADIUS = 85;

const params = new URLSearchParams(window.location.search);
const seed = parseInt(params.get("seed") || "1", 10) || 1;

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const selftestBox = document.getElementById("selftest-result");

// The four cars of the race. The player is ember orange; the rivals are
// teal, violet and amber, each with its own target pace.
const CAR_DEFS = [
  { name: "YOU", color: "#ff6a1a", dark: "#c24e08", isPlayer: true, pace: 0 },
  { name: "NOVA", color: "#19b8a6", dark: "#0e7d70", isPlayer: false, pace: 468 },
  { name: "VEX", color: "#8b5cf6", dark: "#5b32b8", isPlayer: false, pace: 452 },
  { name: "JUNO", color: "#f5c542", dark: "#b8931d", isPlayer: false, pace: 436 },
];

const game = {
  seed,
  track: buildTrack(seed),
  state: "title", // title | countdown | racing | finished
  countdown: 0,
  countdownShown: 3,
  time: 0,
  lapStart: 0,
  lapTimes: [],
  bestLap: null,
  cars: [],
  keys: {},
  message: "",
  messageUntil: 0,
  winner: null,
};

function makeCar(def, slot) {
  return {
    name: def.name,
    color: def.color,
    dark: def.dark,
    isPlayer: def.isPlayer,
    pace: def.pace,
    slot,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    sampleIndex: 0,
    lastIndex: undefined,
    continuous: 0,
    lap: 1,
    lapsDone: 0,
    nextCheckpoint: 0,
    offTrack: false,
    finished: false,
    finishTime: null,
    lapStart: 0,
    personalLapTimes: [],
    bestLap: null,
  };
}

// Place a car at a progress fraction around the loop, facing the racing
// line. Checkpoints before that progress count as already passed.
function placeCarAtProgress(car, progress, lateral) {
  const track = game.track;
  const point = pointAtProgress(track, progress);
  const angle = tangentAtProgress(track, progress);
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  car.x = point[0] + nx * (lateral || 0);
  car.y = point[1] + ny * (lateral || 0);
  car.angle = angle;
  car.speed = 0;
  const near = nearestOnTrack(track, car.x, car.y, -1);
  car.sampleIndex = near.index;
  car.lastIndex = near.index;
  car.continuous = progress;
  car.nextCheckpoint = 0;
  for (let i = 0; i < CHECKPOINT_COUNT; i++) {
    if ((i + 1) / (CHECKPOINT_COUNT + 1) < progress) car.nextCheckpoint = i + 1;
  }
}

function resetRace() {
  game.cars = CAR_DEFS.map((def, i) => makeCar(def, i));
  game.cars.forEach((car) => {
    const pose = gridPose(game.track, car.slot);
    car.x = pose.x;
    car.y = pose.y;
    car.angle = pose.angle;
    car.continuous = pose.progress;
    const near = nearestOnTrack(game.track, car.x, car.y, -1);
    car.sampleIndex = near.index;
    car.lastIndex = near.index;
    car.lapStart = 0;
  });
  game.state = "countdown";
  game.countdown = 2.4;
  game.countdownShown = 3;
  game.time = 0;
  game.lapStart = 0;
  game.lapTimes = [];
  game.bestLap = null;
  game.winner = null;
  game.message = "";
  game.messageUntil = 0;
}

function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds)) return "--:--.-";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return minutes + ":" + rest.toFixed(1).padStart(4, "0");
}

function angleDifference(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// One physics step for one car from a driving input:
// { up, down, steer } with steer in -1 (left) to 1 (right).
function driveCar(car, input, dt) {
  const maxSpeed = car.offTrack ? GRASS_MAX_SPEED : MAX_SPEED;
  if (input.up) car.speed += ACCELERATION * dt;
  if (input.down) car.speed -= (car.speed > 0 ? BRAKE_FORCE : 320) * dt;
  if (!input.up && !input.down) car.speed -= car.speed * 0.22 * dt;
  if (car.offTrack) car.speed -= car.speed * 1.7 * dt;
  if (car.speed > maxSpeed) car.speed = maxSpeed;
  if (car.speed < -130) car.speed = -130;
  const grip = Math.min(1, Math.abs(car.speed) / 170);
  const direction = car.speed >= 0 ? 1 : -1;
  car.angle += input.steer * 2.5 * grip * dt * direction;
  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;
}

// The autopilot every rival uses, and the self-test drives the player
// with too: chase a point a little way ahead on the racing line.
function autopilotInput(car, dt) {
  const track = game.track;
  const lookAhead = pointAtProgress(track, car.continuous + 0.035);
  const desired = Math.atan2(lookAhead[1] - car.y, lookAhead[0] - car.x);
  const diff = angleDifference(desired, car.angle);
  let pace = car.pace;
  // Rubber band: a rival far behind the player finds a little extra pace.
  const player = game.cars[0];
  if (!car.isPlayer && player && player.continuous - car.continuous > 0.06) pace += 26;
  if (!car.isPlayer && player && car.continuous - player.continuous > 0.08) pace -= 20;
  const up = car.speed < pace;
  const down = Math.abs(diff) > 0.9 && car.speed > 300;
  return { up, down, steer: Math.max(-1, Math.min(1, diff * 2.4)) };
}

function playerInput() {
  const k = game.keys;
  const up = !!(k["ArrowUp"] || k["w"] || k["W"]);
  const down = !!(k["ArrowDown"] || k["s"] || k["S"]);
  const left = !!(k["ArrowLeft"] || k["a"] || k["A"]);
  const right = !!(k["ArrowRight"] || k["d"] || k["D"]);
  return { up, down, steer: (right ? 1 : 0) - (left ? 1 : 0) };
}

// Advance one car's race state: progress, checkpoints, laps, finish.
function updateRaceState(car, dt) {
  const track = game.track;
  const near = nearestOnTrack(track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = near.index;
  car.offTrack = near.distance > track.halfWidth;
  let delta = 0;
  if (car.lastIndex !== undefined) {
    delta = near.index - car.lastIndex;
    if (delta > track.count / 2) delta -= track.count;
    if (delta < -track.count / 2) delta += track.count;
  }
  car.lastIndex = near.index;
  const before = Math.floor(car.continuous);
  car.continuous += delta / track.count;
  // A checkpoint counts only in strict order, one at a time.
  if (car.nextCheckpoint < CHECKPOINT_COUNT) {
    const cp = track.checkpoints[car.nextCheckpoint];
    const dx = car.x - cp.x;
    const dy = car.y - cp.y;
    if (dx * dx + dy * dy < CHECKPOINT_RADIUS * CHECKPOINT_RADIUS) {
      car.nextCheckpoint++;
    }
  }
  // Crossing the start/finish line only counts as a lap when every
  // checkpoint of the lap was passed first; cutting the course earns
  // nothing.
  if (Math.floor(car.continuous) > before && !car.finished) {
    if (car.nextCheckpoint >= CHECKPOINT_COUNT) {
      const lapTime = game.time - car.lapStart;
      car.personalLapTimes.push(lapTime);
      if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapsDone++;
      car.nextCheckpoint = 0;
      car.lapStart = game.time;
      if (car.isPlayer) {
        game.lapTimes.push(lapTime);
        if (game.bestLap === null || lapTime < game.bestLap) game.bestLap = lapTime;
        game.lapStart = game.time;
        if (car.lapsDone === TOTAL_LAPS) {
          car.finished = true;
          car.finishTime = game.time;
          finishRace();
        } else if (car.lapsDone === TOTAL_LAPS - 1) {
          game.message = "FINAL LAP";
          game.messageUntil = game.time + 2.5;
        }
      } else if (car.lapsDone === TOTAL_LAPS) {
        car.finished = true;
        car.finishTime = game.time;
      }
    }
  }
  car.lap = Math.min(TOTAL_LAPS, car.lapsDone + 1);
}

function finishRace() {
  game.state = "finished";
  const sorted = standings();
  game.winner = sorted[0];
}

function standings() {
  return game.cars.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.continuous - a.continuous;
  });
}

function playerCar() {
  return game.cars[0];
}

function step(dt) {
  if (game.state === "countdown") {
    game.countdown -= dt;
    const shown = Math.ceil(game.countdown / 0.8);
    game.countdownShown = shown > 0 ? shown : 0;
    if (game.countdown <= 0) {
      game.state = "racing";
      game.time = 0;
      game.lapStart = 0;
      game.cars.forEach((car) => {
        car.lapStart = 0;
      });
      game.message = "GO!";
      game.messageUntil = 0.8;
    }
    return;
  }
  if (game.state !== "racing") return;
  game.time += dt;
  game.cars.forEach((car) => {
    const input = car.isPlayer ? playerInput() : autopilotInput(car, dt);
    driveCar(car, input, dt);
    updateRaceState(car, dt);
  });
}

// ---------------------------------------------------------------- drawing

function drawTrack() {
  const track = game.track;
  ctx.save();
  ctx.fillStyle = "#57a05e";
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  // Mowing stripes across the grass.
  ctx.fillStyle = "rgba(0,0,0,0.05)";
  for (let y = 0; y < WORLD_HEIGHT; y += 160) {
    ctx.fillRect(0, y, WORLD_WIDTH, 80);
  }
  // Pine trees, seeded so the scenery matches the seed.
  track.trees.forEach((tree) => {
    ctx.fillStyle = "#2e6b34";
    ctx.beginPath();
    ctx.arc(tree.x, tree.y, tree.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3c8a44";
    ctx.beginPath();
    ctx.arc(tree.x - tree.r * 0.2, tree.y - tree.r * 0.2, tree.r * 0.62, 0, Math.PI * 2);
    ctx.fill();
  });
  // Asphalt with a white edge: a wider white stroke underneath.
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  track.points.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p[0], p[1]);
    else ctx.lineTo(p[0], p[1]);
  });
  ctx.closePath();
  ctx.strokeStyle = "#f2f2e8";
  ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 8;
  ctx.stroke();
  ctx.strokeStyle = "#41454f";
  ctx.lineWidth = TRACK_HALF_WIDTH * 2;
  ctx.stroke();
  // Centre dashes down the racing line.
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 30]);
  ctx.stroke();
  ctx.setLineDash([]);
  drawCurbs();
  drawStartLine();
  drawCheckpoints();
  ctx.restore();
}

function drawCurbs() {
  const track = game.track;
  // Red and white curbs on the outside of the hairpin and the S-curves.
  const zones = [
    [0.26, 0.34, 1],
    [0.52, 0.58, -1],
    [0.66, 0.72, 1],
  ];
  zones.forEach(([from, to, side]) => {
    let flip = false;
    for (let p = from; p < to; p += 0.008) {
      const point = pointAtProgress(track, p);
      const angle = tangentAtProgress(track, p);
      const nx = -Math.sin(angle) * side;
      const ny = Math.cos(angle) * side;
      ctx.fillStyle = flip ? "#e23b3b" : "#f5f5f0";
      flip = !flip;
      ctx.save();
      ctx.translate(point[0] + nx * (TRACK_HALF_WIDTH + 4), point[1] + ny * (TRACK_HALF_WIDTH + 4));
      ctx.rotate(angle);
      ctx.fillRect(-14, -8, 28, 16);
      ctx.restore();
    }
  });
}

function drawStartLine() {
  const track = game.track;
  const point = pointAtProgress(track, 0);
  const angle = tangentAtProgress(track, 0);
  ctx.save();
  ctx.translate(point[0], point[1]);
  ctx.rotate(angle);
  const cols = 10;
  const rows = 2;
  const cell = (TRACK_HALF_WIDTH * 2) / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? "#111111" : "#f8f8f8";
      ctx.fillRect(-8 + r * 8, -TRACK_HALF_WIDTH + c * cell, 8, cell);
    }
  }
  ctx.restore();
}

function drawCheckpoints() {
  const track = game.track;
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  track.checkpoints.forEach((cp, i) => {
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath();
    ctx.arc(cp.x, cp.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#222222";
    ctx.fillText(String(i + 1), cp.x, cp.y + 0.5);
  });
}

function drawCar(car) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Shadow.
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(-17, -8, 38, 22);
  // Body.
  ctx.fillStyle = car.color;
  ctx.beginPath();
  ctx.roundRect(-19, -10, 38, 20, 6);
  ctx.fill();
  ctx.strokeStyle = car.dark;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Windshield and rear window.
  ctx.fillStyle = "#1c2733";
  ctx.fillRect(2, -7, 8, 14);
  ctx.fillRect(-14, -7, 5, 14);
  // Headlights.
  ctx.fillStyle = "#fff8c0";
  ctx.fillRect(17, -8, 3, 4);
  ctx.fillRect(17, 4, 3, 4);
  // Number on the roof.
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(car.isPlayer ? "1" : String(car.slot + 1), -4, 0);
  ctx.restore();
  // Name tag above the car.
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(car.name, car.x, car.y - 24);
}

function drawHud() {
  const player = playerCar();
  const order = standings();
  const position = order.indexOf(player) + 1;
  ctx.save();
  ctx.resetTransform();
  // Top bar.
  ctx.fillStyle = "rgba(12,16,22,0.82)";
  ctx.fillRect(0, 0, CANVAS_WIDTH, 56);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 22px sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("P" + position + "/4", 20, 29);
  ctx.fillText("LAP " + player.lap + "/" + TOTAL_LAPS, 150, 29);
  ctx.fillText(formatTime(game.time), 330, 29);
  ctx.font = "bold 16px sans-serif";
  ctx.fillStyle = "#ffd166";
  ctx.fillText("BEST " + formatTime(game.bestLap), 520, 29);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 22px sans-serif";
  ctx.textAlign = "right";
  const kmh = Math.round(Math.abs(player.speed) * 0.36);
  ctx.fillText(kmh + " km/h", CANVAS_WIDTH - 20, 29);
  if (player.offTrack && game.state === "racing") {
    ctx.fillStyle = "#ffb020";
    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("OFF TRACK -- SLOW DOWN", CANVAS_WIDTH / 2, 82);
  }
  // Live standings, top right under the bar.
  ctx.textAlign = "left";
  ctx.font = "bold 16px sans-serif";
  order.forEach((car, i) => {
    const y = 88 + i * 26;
    ctx.fillStyle = "rgba(12,16,22,0.7)";
    ctx.fillRect(CANVAS_WIDTH - 190, y - 13, 170, 22);
    ctx.fillStyle = car.color;
    ctx.fillRect(CANVAS_WIDTH - 186, y - 8, 12, 12);
    ctx.fillStyle = "#ffffff";
    ctx.fillText((i + 1) + ". " + car.name + (car.finished ? "  " + formatTime(car.finishTime) : ""), CANVAS_WIDTH - 168, y);
  });
  drawMinimap();
  // Countdown and messages.
  if (game.state === "countdown") {
    ctx.fillStyle = "rgba(12,16,22,0.55)";
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 120px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(game.countdownShown > 0 ? String(game.countdownShown) : "GO!", CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
  } else if (game.state === "racing" && game.message && game.time < game.messageUntil) {
    ctx.fillStyle = game.message === "GO!" ? "#7CFC00" : "#ffd166";
    ctx.font = "bold 64px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(game.message, CANVAS_WIDTH / 2, 150);
  }
  ctx.restore();
}

function drawMinimap() {
  const track = game.track;
  const mw = 220;
  const mh = 138;
  const ox = CANVAS_WIDTH - mw - 16;
  const oy = CANVAS_HEIGHT - mh - 16;
  ctx.fillStyle = "rgba(12,16,22,0.7)";
  ctx.fillRect(ox - 8, oy - 8, mw + 16, mh + 16);
  const sx = mw / WORLD_WIDTH;
  const sy = mh / WORLD_HEIGHT;
  ctx.strokeStyle = "#e8e8e8";
  ctx.lineWidth = 5;
  ctx.beginPath();
  track.points.forEach((p, i) => {
    const x = ox + p[0] * sx;
    const y = oy + p[1] * sy;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
  game.cars.forEach((car) => {
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(ox + car.x * sx, oy + car.y * sy, car.isPlayer ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawTitle() {
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = "rgba(10,14,20,0.62)";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ff6a1a";
  ctx.font = "bold 84px sans-serif";
  ctx.fillText("EMBER RIDGE", CANVAS_WIDTH / 2, 250);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 84px sans-serif";
  ctx.fillText("RALLY", CANVAS_WIDTH / 2, 340);
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 24px sans-serif";
  ctx.fillText("Three laps. Seven checkpoints. One ridge.", CANVAS_WIDTH / 2, 400);
  ctx.fillStyle = "#ffffff";
  ctx.font = "20px sans-serif";
  ctx.fillText("Arrows or WASD to drive -- Up accelerate, Down brake, Left / Right steer", CANVAS_WIDTH / 2, 470);
  ctx.fillText("Enter to start -- R to restart -- click or tap works too", CANVAS_WIDTH / 2, 502);
  ctx.fillStyle = "#7CFC00";
  ctx.font = "bold 28px sans-serif";
  ctx.fillText("PRESS ENTER OR CLICK TO START", CANVAS_WIDTH / 2, 570);
  ctx.restore();
}

function drawResults() {
  const player = playerCar();
  const order = standings();
  const position = order.indexOf(player) + 1;
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = "rgba(10,14,20,0.72)";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  const pw = 620;
  const ph = 480;
  const px = (CANVAS_WIDTH - pw) / 2;
  const py = (CANVAS_HEIGHT - ph) / 2;
  ctx.fillStyle = "#141a22";
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 16);
  ctx.fill();
  ctx.strokeStyle = "#ff6a1a";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = position === 1 ? "#ffd166" : "#ffffff";
  ctx.font = "bold 52px sans-serif";
  ctx.fillText(position === 1 ? "YOU WIN!" : "RACE OVER", CANVAS_WIDTH / 2, py + 70);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 24px sans-serif";
  ctx.fillText("You finished P" + position + " of 4", CANVAS_WIDTH / 2, py + 112);
  ctx.textAlign = "left";
  ctx.font = "20px sans-serif";
  const lines = [
    "Total time:  " + formatTime(game.time),
    "Best lap:  " + formatTime(game.bestLap),
    "Lap 1:  " + formatTime(game.lapTimes[0]),
    "Lap 2:  " + formatTime(game.lapTimes[1]),
    "Lap 3:  " + formatTime(game.lapTimes[2]),
  ];
  lines.forEach((line, i) => {
    ctx.fillText(line, px + 60, py + 160 + i * 34);
  });
  ctx.fillStyle = "#ffd166";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("Standings", px + 60, py + 350);
  ctx.fillStyle = "#ffffff";
  ctx.font = "20px sans-serif";
  order.forEach((car, i) => {
    const when = car.finished ? formatTime(car.finishTime) : "not finished";
    ctx.fillText((i + 1) + ". " + car.name + "   " + when, px + 60, py + 382 + i * 30);
  });
  ctx.restore();
}

function render() {
  ctx.setTransform(VIEW_SCALE, 0, 0, VIEW_SCALE, 0, 0);
  drawTrack();
  game.cars.forEach(drawCar);
  drawHud();
  if (game.state === "title") drawTitle();
  if (game.state === "finished") drawResults();
}

// ---------------------------------------------------------------- input

function startFromTitle() {
  if (game.state === "title" || game.state === "finished") resetRace();
}

window.addEventListener("keydown", (event) => {
  game.keys[event.key] = true;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(event.key)) {
    event.preventDefault();
  }
  if (event.key === "Enter") startFromTitle();
  if (event.key === "r" || event.key === "R") {
    if (game.state !== "title") resetRace();
  }
});
window.addEventListener("keyup", (event) => {
  game.keys[event.key] = false;
});
canvas.addEventListener("pointerdown", () => {
  startFromTitle();
});

// ---------------------------------------------------------------- boot

function boot() {
  resetRace();
  game.state = "title";
  game.cars.forEach((car) => {
    const pose = gridPose(game.track, car.slot);
    car.x = pose.x;
    car.y = pose.y;
    car.angle = pose.angle;
    car.continuous = pose.progress;
  });
  if (params.has("shot")) {
    stageShot(game, params.get("shot") || "title");
    render();
    return;
  }
  if (params.has("selftest")) {
    const result = runSelfTest(game);
    if (selftestBox) selftestBox.textContent = result;
    document.title = result;
    render();
    return;
  }
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(dt);
    render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

window.addEventListener("DOMContentLoaded", boot);
