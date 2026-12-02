"use strict";
// Ember Ridge Rally -- shot staging for screenshots.
// One job: given the live game object and a shot name, freeze one exact
// staged scene so screenshots are reproducible from the seed alone.

// Set up the race clock and lap bookkeeping for a staged mid-race scene.
function stageRaceClock(lap, lapTimes, time) {
  game.state = "racing";
  game.time = time;
  game.lapTimes = lapTimes.slice();
  game.bestLap = Math.min.apply(null, lapTimes);
  game.lapStart = time - lapTimes[lapTimes.length - 1];
  game.cars.forEach((car) => {
    car.lapsDone = lap - 1;
    car.lap = lap;
    car.lapStart = game.lapStart;
    car.personalLapTimes = lapTimes.slice(0, lap - 1);
    car.bestLap = game.bestLap;
  });
}

function stageShot(game, name) {
  const player = game.cars[0];
  const nova = game.cars[1];
  const vex = game.cars[2];
  const juno = game.cars[3];
  if (name === "title") {
    game.state = "title";
    game.time = 0;
    return;
  }
  if (name === "race") {
    // Lap 2, through the top curves: the player chases NOVA, VEX and
    // JUNO trail behind.
    stageRaceClock(2, [41.2], 84.6);
    placeCarAtProgress(player, 0.55, -18);
    player.speed = 430;
    placeCarAtProgress(nova, 0.575, 14);
    nova.speed = 445;
    placeCarAtProgress(vex, 0.52, -14);
    vex.speed = 420;
    placeCarAtProgress(juno, 0.485, 18);
    juno.speed = 405;
    game.message = "";
    return;
  }
  if (name === "finish") {
    // Final lap: the player is about to cross the checkered line with
    // every checkpoint of the lap already passed.
    stageRaceClock(3, [41.2, 40.8], 122.0);
    placeCarAtProgress(player, 0.985, -12);
    player.speed = 520;
    placeCarAtProgress(nova, 0.972, 16);
    nova.speed = 505;
    placeCarAtProgress(vex, 0.94, -16);
    vex.speed = 490;
    placeCarAtProgress(juno, 0.9, 12);
    juno.speed = 470;
    game.message = "FINAL LAP";
    game.messageUntil = 9999;
    return;
  }
  if (name === "results") {
    // Race over, the player wins: every time on the board is filled in.
    game.state = "finished";
    game.time = 123.4;
    game.lapTimes = [41.2, 40.8, 41.4];
    game.bestLap = 40.8;
    game.lapStart = 0;
    game.cars.forEach((car) => {
      car.lapsDone = 3;
      car.lap = 3;
      car.finished = true;
    });
    player.personalLapTimes = [41.2, 40.8, 41.4];
    player.bestLap = 40.8;
    player.finishTime = 123.4;
    nova.personalLapTimes = [42.1, 41.9, 42.3];
    nova.bestLap = 41.9;
    nova.finishTime = 126.3;
    vex.personalLapTimes = [43.0, 42.6, 42.9];
    vex.bestLap = 42.6;
    vex.finishTime = 128.5;
    juno.personalLapTimes = [44.2, 43.8, 44.1];
    juno.bestLap = 43.8;
    juno.finishTime = 132.1;
    placeCarAtProgress(player, 0.03, -12);
    player.speed = 0;
    placeCarAtProgress(nova, 0.015, 16);
    nova.speed = 0;
    placeCarAtProgress(vex, 0.995, -16);
    vex.speed = 0;
    placeCarAtProgress(juno, 0.98, 12);
    juno.speed = 0;
    game.winner = player;
    return;
  }
  game.state = "title";
}
