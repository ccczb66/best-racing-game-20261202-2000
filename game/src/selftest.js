"use strict";
// Ember Ridge Rally -- headless self-test.
// One job: drive the real game logic with a scripted autopilot and report
// PASS or FAIL in the page, so the race rules can be checked without a
// human playing. Runs when the page is opened with ?selftest=1.

const SELFTEST_DT = 1 / 60;

function runSelfTest(game) {
  const failures = [];
  const check = (label, ok) => {
    if (!ok) failures.push(label);
  };

  // --- Test 1: a full race. The autopilot drives all three laps and the
  // race ends with three lap times on the board.
  resetRace();
  game.state = "racing";
  game.time = 0;
  game.cars.forEach((car) => {
    car.lapStart = 0;
  });
  // The player needs a racing pace, so give the autopilot a target speed.
  game.cars[0].pace = 500;
  let guard = 0;
  while (game.state !== "finished" && guard < 60 * 300) {
    game.cars.forEach((car) => {
      const input = autopilotInput(car, SELFTEST_DT);
      driveCar(car, input, SELFTEST_DT);
    });
    game.time += SELFTEST_DT;
    game.cars.forEach((car) => updateRaceState(car, SELFTEST_DT));
    guard++;
  }
  // Keep the loop honest: the autopilot above steps time itself, so the
  // shared step() helper is not used here; the checks below read the
  // same state it writes.
  check("race finishes within 300s", game.state === "finished");
  check("player completes 3 laps", game.cars[0].lapsDone === 3);
  check("three lap times recorded", game.lapTimes.length === 3);
  check("every lap time is positive", game.lapTimes.every((t) => t > 0));
  check("best lap is the fastest lap", game.bestLap === Math.min.apply(null, game.lapTimes));
  check("total time equals the lap times", Math.abs(game.time - (game.lapTimes[0] + game.lapTimes[1] + game.lapTimes[2])) < 0.5);

  // --- Test 2: the checkpoint gate. Crossing the start/finish line with
  // checkpoints unpassed must not count a lap.
  resetRace();
  game.state = "racing";
  game.time = 0;
  const player = game.cars[0];
  placeCarAtProgress(player, 0.995, 0);
  player.speed = 300;
  player.nextCheckpoint = 0;
  player.lapsDone = 0;
  player.continuous = 0.995;
  player.lastIndex = player.sampleIndex;
  for (let i = 0; i < 120; i++) {
    driveCar(player, { up: true, down: false, steer: 0 }, SELFTEST_DT);
    game.time += SELFTEST_DT;
    updateRaceState(player, SELFTEST_DT);
  }
  check("crossing the line without checkpoints counts no lap", player.lapsDone === 0);

  // --- Test 3: off-track slowdown. A car on the grass cannot hold speed.
  resetRace();
  game.state = "racing";
  const grassCar = game.cars[0];
  const far = pointAtProgress(game.track, 0.2);
  grassCar.x = far[0] + 320;
  grassCar.y = far[1] + 320;
  grassCar.angle = tangentAtProgress(game.track, 0.2);
  grassCar.speed = 420;
  grassCar.sampleIndex = nearestOnTrack(game.track, grassCar.x, grassCar.y, -1).index;
  grassCar.lastIndex = grassCar.sampleIndex;
  updateRaceState(grassCar, SELFTEST_DT);
  check("car far from the line is off track", grassCar.offTrack === true);
  for (let i = 0; i < 120; i++) {
    driveCar(grassCar, { up: true, down: false, steer: 0 }, SELFTEST_DT);
    updateRaceState(grassCar, SELFTEST_DT);
  }
  check("grass caps speed well below road speed", grassCar.speed < 250);

  // --- Test 4: checkpoint order. Passing checkpoint 3 before 2 leaves
  // the gate where it was.
  resetRace();
  const ordered = game.cars[0];
  const third = game.track.checkpoints[2];
  ordered.x = third.x;
  ordered.y = third.y;
  ordered.nextCheckpoint = 0;
  updateRaceState(ordered, SELFTEST_DT);
  check("checkpoint 3 does not count before checkpoint 2", ordered.nextCheckpoint === 0);
  const second = game.track.checkpoints[1];
  ordered.x = second.x;
  ordered.y = second.y;
  ordered.nextCheckpoint = 1;
  updateRaceState(ordered, SELFTEST_DT);
  check("checkpoint 2 counts when it is next", ordered.nextCheckpoint === 2);

  if (failures.length === 0) return "SELFTEST PASS";
  return "SELFTEST FAIL: " + failures.join("; ");
}
