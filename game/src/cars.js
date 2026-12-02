// cars.js — car physics and the AI drivers.
import { HALF_WIDTH, WALL_MARGIN } from './track.js';
//
// Physics is a simple arcade model: forward speed along the car's nose,
// a lateral speed that the tyres scrub away (slowly while drifting), and a
// yaw rate that is tight at low speed and gentle flat out. Off-track the
// car drags and throws dust; the wall clamps the car back onto the asphalt
// and costs speed on a hard hit.
//
// Each AI driver chases a lookahead point on the centreline, brakes for
// corners by reading the curvature ahead, and rubber-bands to the player so
// the field stays close for a whole race.

// The six cars of the Cinder Loop Grand Prix. Same class, different
// character: top speed, acceleration, grip, and a silhouette each.
export const CAR_DEFS = [
  { name: 'Ember Dart', color: '#e63946', accent: '#ffd60a', top: 432, accel: 305, grip: 8.6, shape: 'dart' },
  { name: 'Cobalt Comet', color: '#2774e0', accent: '#e8f1ff', top: 428, accel: 298, grip: 9.0, shape: 'wedge' },
  { name: 'Jade Falcon', color: '#2a9d6b', accent: '#d8f3dc', top: 424, accel: 312, grip: 8.2, shape: 'longtail' },
  { name: 'Solar Wasp', color: '#f4a900', accent: '#222222', top: 436, accel: 288, grip: 8.0, shape: 'openwheel' },
  { name: 'Violet Viper', color: '#7b2fbe', accent: '#e0aaff', top: 420, accel: 318, grip: 8.8, shape: 'compact' },
  { name: 'Ivory Ghost', color: '#e8e8e8', accent: '#e63946', top: 430, accel: 300, grip: 8.4, shape: 'box' },
];

export const LAP_COUNT = 3;

// km/h shown on the HUD for a forward speed in px/s.
export function kmh(speed) {
  return Math.round(Math.abs(speed) * 0.55);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function makeCar(def, index) {
  return {
    def,
    index,
    x: 0, y: 0, angle: 0,
    vx: 0, vy: 0,
    fSpeed: 0, // forward speed along the nose, px/s
    lSpeed: 0, // lateral speed, px/s (what drifting is made of)
    trackIdx: 0,
    total: 0, // centreline samples covered, signed (lap distance)
    lap: 1,
    lapStart: 0, // race clock when the current lap began
    bestLap: null,
    lastLap: null,
    finished: false,
    finishTime: null,
    offTrack: false,
    drifting: false,
    wallHit: 0, // frames of wall-contact flash left
    wallCd: 0, // seconds until the next wall hit can cost speed again
    smoke: 0, // smoke spawn accumulator
    prevX: 0, prevY: 0,
  };
}

// One physics step. `input` is { throttle 0..1, brake 0..1, steer -1..1,
// handbrake bool }. Returns events the renderer/sound read: drift,
// off-track, wall hit.
export function stepCar(car, input, track, dt) {
  const def = car.def;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  // Split the velocity into forward and lateral parts.
  let f = car.vx * fx + car.vy * fy;
  let l = car.vx * -fy + car.vy * fx;

  // Engine and brakes.
  f += input.throttle * def.accel * dt;
  if (input.brake > 0) {
    if (f > 8) f -= 520 * input.brake * dt;
    else f -= 190 * input.brake * dt; // reverse, capped below
  }
  if (f < -70) f = -70;
  // Drag + rolling resistance.
  f -= f * 0.22 * dt;
  f -= Math.sign(f) * 14 * dt;

  // Off-track drag: grass and gravel eat speed.
  const near = track.nearest(car.x, car.y, car.trackIdx);
  const dist = near.dist;
  const offTrack = dist > HALF_WIDTH + 6;
  if (offTrack) f -= f * 1.35 * dt;

  // Steering: the yaw rate is high at low speed (tight hairpins) and
  // gentle flat out (stable straights); the handbrake lets the tail out.
  const speedRatio = clamp(f / def.top, -1, 1);
  const speedFactor = clamp(Math.abs(f) / 60, 0, 1);
  const turnRate = (2.9 - 1.7 * Math.abs(speedRatio)) * (input.handbrake ? 1.45 : 1);
  car.angle += input.steer * turnRate * speedFactor * dt * (f < 0 ? -1 : 1);

  // Tyres scrub lateral speed away — slowly while the handbrake is held,
  // which is what makes a drift slide instead of grip.
  const grip = input.handbrake ? 1.4 : def.grip;
  l *= Math.exp(-grip * dt);
  if (input.handbrake && Math.abs(f) > 120) {
    l += input.steer * 90 * dt; // the tail steps out under the handbrake
  }

  // Rebuild the velocity from the (possibly new) nose direction.
  const nx = Math.cos(car.angle);
  const ny = Math.sin(car.angle);
  car.vx = nx * f - ny * l;
  car.vy = ny * f + nx * l;
  car.fSpeed = f;
  car.lSpeed = l;
  car.prevX = car.x;
  car.prevY = car.y;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Wall: clamp back onto the asphalt. A hard hit costs speed and throws
  // sparks, but only once per half second — sliding along the wall must
  // not drain the car to a standstill and trap it there.
  const after = track.nearest(car.x, car.y, near.index);
  const limit = HALF_WIDTH + WALL_MARGIN;
  let wallHit = false;
  car.wallCd = Math.max(0, (car.wallCd || 0) - dt);
  if (after.dist > limit) {
    const s = track.at(after.index);
    const dx = car.x - s.x;
    const dy = car.y - s.y;
    const d = Math.hypot(dx, dy) || 1;
    car.x = s.x + (dx / d) * limit;
    car.y = s.y + (dy / d) * limit;
    // Kill the velocity pointing into the wall; the rest (along the wall)
    // survives, so a scrape slides instead of stopping the car.
    const into = (car.vx * dx + car.vy * dy) / d;
    if (into > 0) {
      car.vx -= (dx / d) * into * 1.4;
      car.vy -= (dy / d) * into * 1.4;
    }
    if (into > 80 && car.wallCd <= 0) {
      car.vx *= 0.7;
      car.vy *= 0.7;
      car.wallCd = 0.5;
      car.wallHit = 6;
      wallHit = true;
    }
  }
  if (car.wallHit > 0) car.wallHit--;

  // Lap progress: wrapped index delta, signed by driving direction.
  let delta = after.index - car.trackIdx;
  const half = track.count / 2;
  if (delta > half) delta -= track.count;
  if (delta < -half) delta += track.count;
  car.total += delta * track.direction;
  car.trackIdx = after.index;
  car.offTrack = offTrack;
  car.drifting = input.handbrake && Math.abs(f) > 120 && Math.abs(l) > 40;
  return { offTrack, wallHit, drifting: car.drifting };
}

// --- AI drivers -----------------------------------------------------------

// One AI's personality: how fast it is flat-out, how late it brakes, how
// much it wobbles on the straight. Seeded per race so shots are repeatable.
export function makeDriver(def, seed) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return {
    topMul: 0.93 + rnd() * 0.09, // 0.93..1.02 of the car's top speed
    brakeMul: 0.85 + rnd() * 0.25, // later braking when higher
    wobble: rnd() * 6.283,
    wobbleAmp: 0.02 + rnd() * 0.05,
    stuckT: 0, // seconds barely moving while trying to drive
    reverseT: 0, // seconds of reversing left (anti-stuck recovery)
  };
}

// The AI's control input for this step. `playerTotal` is the player's lap
// distance, for rubber-banding: cars behind the player get faster, cars
// ahead get slower, so the field never strings out.
export function aiInput(car, driver, track, playerTotal, time, dt = 1 / 60) {
  // Anti-stuck: barely moving while trying to drive means pinned on a
  // wall — back straight up for a moment, then drive on.
  if (driver.reverseT > 0) {
    driver.reverseT -= dt;
    return { throttle: 0, brake: 1, steer: 0, handbrake: false };
  }
  if (Math.abs(car.fSpeed) < 25) driver.stuckT += dt;
  else driver.stuckT = 0;
  if (driver.stuckT > 1.2) {
    driver.stuckT = 0;
    driver.reverseT = 0.7;
    return { throttle: 0, brake: 1, steer: 0, handbrake: false };
  }

  const look = 10 + Math.abs(car.fSpeed) * 0.055;
  const target = track.at(Math.round(car.trackIdx + look * track.direction));
  // Aim slightly inside the corner: pull the target toward the centreline
  // when the road ahead bends.
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  let diff = desired - car.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  // A little wobble so the AI reads as a driver, not a train.
  diff += Math.sin(time * 0.9 + driver.wobble) * driver.wobbleAmp;
  const steer = clamp(diff * 2.4, -1, 1);

  // Corner speed: read the worst curvature ahead and brake for it. The
  // hairpins need ~150 px/s: any faster and the car's turning circle is
  // wider than the corner, so it runs into the wall.
  let worst = 0;
  for (let k = 4; k < 46; k += 4) {
    const c = track.at(Math.round(car.trackIdx + k * track.direction)).curv;
    if (c > worst) worst = c;
  }
  let top = car.def.top * driver.topMul;
  top *= 1 - clamp(worst * 4.2 * driver.brakeMul, 0, 0.62);

  // Rubber-band: up to +12% when far behind, -10% when far ahead.
  const gap = (playerTotal - car.total) / track.count; // laps behind
  top *= 1 + clamp(gap * 0.35, -0.10, 0.12);

  const throttle = car.fSpeed < top ? 1 : 0;
  const brake = car.fSpeed > top + 26 ? 0.85 : 0;
  return { throttle, brake, steer, handbrake: false };
}

// Race order: finished cars by finish time, then by lap distance.
export function raceOrder(cars) {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.total - a.total;
  });
}
