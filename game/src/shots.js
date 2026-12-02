// shots.js — deterministic states for the screenshots.
//
// ?shot=start  — the cars on the grid, first countdown light lit.
// ?shot=race   — lap 2, the field bunched through the right hairpin, the
//                player mid-drift with skid marks behind it.
// ?shot=corner — lap 2, the field bunched through the left hairpin.
// ?shot=finish — the player crossing the line to win, results on screen.
//
// Every shot is built from a fixed seed and a fixed number of simulated
// steps, then frozen, so the same URL renders the same frame every time.

// Put every car on the circuit at `centreIndex`, staggered back along the
// track and across it, all on lap `lap` (1-based), and give the race clock
// and best lap fixed values so the HUD reads the same every render.
function bunchCars(game, centreIndex, lap, raceTimeMs, bestLapMs) {
  const n = game.track.count;
  game.cars.forEach((car, i) => {
    const idx = (centreIndex - i * 16 + n * 4) % n;
    const s = game.track.at(idx);
    const lat = (i % 2 === 0 ? -1 : 1) * (10 + (i % 3) * 9);
    car.x = s.x - s.ty * lat;
    car.y = s.y + s.tx * lat;
    car.angle = s.angle;
    car.vx = Math.cos(s.angle) * 200;
    car.vy = Math.sin(s.angle) * 200;
    car.fSpeed = 200;
    car.lSpeed = 0;
    car.trackIdx = idx;
    car.total = (lap - 1) * n + idx;
    car.crossings = lap - 1;
    car.lap = lap;
    car.finished = false;
    car.finishTime = null;
    car.bestLap = bestLapMs + i * 370; // each driver has its own best lap
    car.lapStart = raceTimeMs - 11000; // the current lap began ~one lap ago
    car.prevX = car.x;
    car.prevY = car.y;
  });
  game.raceTime = raceTimeMs;
  game.order = [...game.cars].sort((a, b) => b.total - a.total);
}

export function applyShot(game, name) {
  if (name === 'start') {
    game.resetRace();
    game.state = 'countdown';
    game.countdownT = 2.25; // first red light lit
    game.frozen = true;
    game.hud.setLights(1, false);
    game.hud.hideTitle();
    return true;
  }

  if (name === 'race' || name === 'corner') {
    game.resetRace();
    // The right hairpin for `race`, the top S-curve for `corner`: two
    // very different pieces of road.
    const spot = name === 'race' ? [1195, 430] : [905, 360];
    const hairpin = game.track.nearest(spot[0], spot[1]).index;
    bunchCars(game, hairpin, 2, 17400, 10800);
    game.state = 'racing';
    // Let the field sort itself out for a second and a half, all drivers
    // on AI (including the player) so the frame is repeatable.
    game.simulate(1.5, true);
    // The player is mid-drift through the corner: handbrake smoke + marks.
    const player = game.cars[game.playerIndex];
    player.drifting = true;
    game.spawnDriftMarks(player, 10);
    game.frozen = true;
    game.hud.hideTitle();
    game.hud.hideResults();
    return true;
  }

  if (name === 'finish') {
    game.resetRace();
    const n = game.track.count;
    // On lap 3, the field charging down the straight at the line — the
    // player a clear nose ahead, so it takes the flag first.
    bunchCars(game, n - 95, 3, 33200, 10400);
    const player = game.cars[game.playerIndex];
    player.total += 72;
    // Put the player car physically where its total says it is: a nose
    // ahead of the pack, about to take the flag.
    const pIdx = ((player.total % n) + n) % n;
    const ps = game.track.at(pIdx);
    player.x = ps.x - ps.ty * 10;
    player.y = ps.y + ps.tx * 10;
    player.angle = ps.angle;
    player.vx = Math.cos(ps.angle) * 320;
    player.vy = Math.sin(ps.angle) * 320;
    player.fSpeed = 320;
    player.trackIdx = pIdx;
    player.prevX = player.x;
    player.prevY = player.y;
    game.state = 'racing';
    // Run until the player takes the flag (a few seconds at most).
    for (let i = 0; i < 60 * 8; i++) {
      game.simulateStep(1 / 60, true);
      if (game.cars[game.playerIndex].finished) break;
    }
    game.state = 'finished';
    game.frozen = true;
    game.hud.hideTitle();
    game.hud.showResults(game);
    return true;
  }

  return false;
}
