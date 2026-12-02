// main.js — the game loop and the race states.
//
// States: title → countdown → racing → finished. The loop steps the
// physics at a clamped delta, draws the circuit, the cars and the particles,
// and keeps the HUD and the sound in step. Shots (?shot=...) freeze the
// simulation after a deterministic setup so screenshots are repeatable.

import { Track } from './track.js';
import {
  CAR_DEFS, LAP_COUNT, makeCar, stepCar, makeDriver, aiInput, raceOrder,
} from './cars.js';
import {
  paintCircuit, drawCar, makeParticles, spawnSmoke, spawnSparks, addSkid,
  stepParticles, drawParticles, drawSpeedLines,
} from './render.js';
import { RaceAudio } from './audio.js';
import { installKeyboard, driveInput } from './input.js';
import { Hud } from './hud.js';
import { applyShot } from './shots.js';

const SHOT_SEED = 20261202;

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.direction = 1;
    this.playerDef = 0;
    this.track = new Track(this.direction);
    this.circuit = paintCircuit(this.track);
    this.hud = new Hud();
    this.hud.setTrack(this.track);
    this.audio = new RaceAudio();
    this.particles = makeParticles();
    this.state = 'title';
    this.frozen = false;
    this.raceTime = 0; // ms, runs only while racing
    this.countdownT = 0;
    this.countdownLit = 0;
    this.time = 0;
    this.order = [];
    this.cars = [];
    this.playerIndex = 0;
    this.drivers = [];
    this.shake = 0;
    this.lastTs = 0;
    this.buildTitle();
    installKeyboard((code, down) => this.onKey(code, down));
    this.resetRace();
    this.state = 'title';
    this.hud.showTitle();

    // A shot in the URL freezes the game into a staged frame; ?demo=1
    // starts a race with every car (including the player) on AI, so the
    // whole race can be watched or soaked without touching the keyboard.
    const params = new URLSearchParams(window.location.search);
    this.demo = params.get('demo') === '1';
    const shot = params.get('shot');
    if (shot) {
      this.hud.hideTitle();
      if (applyShot(this, shot)) {
        this.render();
        this.hud.update(this);
      }
    } else if (this.demo) {
      this.startRace();
    }
    // ?soak=N runs N seconds of the race synchronously (every car on AI)
    // and renders the result: a deterministic end-to-end check that a full
    // 3-lap race actually completes.
    const soak = parseFloat(params.get('soak') || '0');
    if (soak > 0 && !shot) {
      this.resetRace();
      this.state = 'racing';
      this.hud.hideTitle();
      this.simulate(soak, true);
      this.render();
      this.hud.update(this);
    }
  }

  // --- title screen -------------------------------------------------------

  buildTitle() {
    const pick = document.getElementById('car-pick');
    pick.innerHTML = '';
    CAR_DEFS.forEach((def, i) => {
      const b = document.createElement('button');
      b.className = 'car-card' + (i === this.playerDef ? ' selected' : '');
      b.innerHTML = `<span class="swatch" style="background:${def.color}"></span>${def.name}<small>TOP ${Math.round(def.top * 0.55)} km/h</small>`;
      b.addEventListener('click', () => {
        this.audio.ensure();
        this.playerDef = i;
        pick.querySelectorAll('.car-card').forEach((el, j) => el.classList.toggle('selected', j === i));
      });
      pick.appendChild(b);
    });
    const setVariant = (dir) => {
      this.direction = dir;
      document.getElementById('variant-normal').classList.toggle('selected', dir === 1);
      document.getElementById('variant-reverse').classList.toggle('selected', dir === -1);
      this.track = new Track(dir);
      this.circuit = paintCircuit(this.track);
      this.hud.setTrack(this.track);
      this.resetRace();
      this.state = 'title';
    };
    document.getElementById('variant-normal').addEventListener('click', () => setVariant(1));
    document.getElementById('variant-reverse').addEventListener('click', () => setVariant(-1));
    document.getElementById('btn-start').addEventListener('click', () => this.startRace());
    document.getElementById('btn-again').addEventListener('click', () => this.startRace());
    document.getElementById('btn-change').addEventListener('click', () => {
      this.hud.hideResults();
      this.state = 'title';
      this.hud.showTitle();
    });
  }

  onKey(code, down) {
    if (!down) return;
    this.audio.ensure();
    if (code === 'Enter' && this.state === 'title') this.startRace();
    if (code === 'KeyR' && (this.state === 'racing' || this.state === 'finished')) this.startRace();
    if (code === 'KeyM') {
      const muted = this.audio.toggleMute();
      this.hud.showMessage(muted ? 'SOUND OFF (M to turn on)' : 'SOUND ON', 1200);
    }
  }

  // --- race setup ---------------------------------------------------------

  resetRace() {
    this.cars = CAR_DEFS.map((def, i) => makeCar(def, i));
    this.playerIndex = this.playerDef;
    this.drivers = CAR_DEFS.map((def, i) => makeDriver(def, SHOT_SEED + i * 7919));
    // Grid: two cars a row, player swapped into the middle of the pack.
    const order = [...this.cars];
    const pi = order.findIndex((c) => c.index === this.playerDef);
    [order[2], order[pi]] = [order[pi], order[2]];
    order.forEach((car, i) => {
      const row = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const spot = this.track.gridSpot(row, side);
      car.x = spot.x;
      car.y = spot.y;
      car.angle = spot.angle;
      car.trackIdx = spot.index;
      car.total = spot.index - this.track.count; // behind the line
      car.crossings = -1;
      car.lap = 1;
      car.lapStart = 0;
      car.prevX = car.x;
      car.prevY = car.y;
    });
    this.cars = order;
    this.playerIndex = this.cars.findIndex((c) => c.index === this.playerDef);
    this.particles = makeParticles();
    this.raceTime = 0;
    this.countdownT = 3.2;
    this.countdownLit = 0;
    this.order = raceOrder(this.cars);
    this.shake = 0;
  }

  startRace() {
    this.audio.ensure();
    this.resetRace();
    this.state = 'countdown';
    this.hud.hideTitle();
    this.hud.hideResults();
    this.hud.setLights(0, false);
  }

  // --- simulation ---------------------------------------------------------

  // One fixed step of the race. `autoPlayer` drives the player car with its
  // AI driver too — used by the deterministic shot setups.
  simulateStep(dt, autoPlayer = false) {
    const player = this.cars[this.playerIndex];
    if (this.state === 'racing') this.raceTime += dt * 1000;
    this.time += dt;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (car.finished) continue;
      let input;
      if (i === this.playerIndex && !autoPlayer) {
        input = driveInput();
      } else {
        input = aiInput(car, this.drivers[car.index], this.track, player.total, this.time, dt);
      }
      const ev = stepCar(car, input, this.track, dt);
      this.afterCarStep(car, ev, dt);
      this.updateLap(car);
    }
    this.order = raceOrder(this.cars);
    stepParticles(this.particles, dt);
  }

  simulate(seconds, autoPlayer = false) {
    const steps = Math.round(seconds * 60);
    for (let i = 0; i < steps; i++) this.simulateStep(1 / 60, autoPlayer);
  }

  afterCarStep(car, ev, dt) {
    // Drift smoke from the rear wheels, dust off-track, sparks on the wall.
    if (ev.drifting || ev.offTrack) {
      car.smoke += dt * (ev.drifting ? 26 : 14);
      while (car.smoke > 1) {
        car.smoke -= 1;
        const bx = car.x - Math.cos(car.angle) * 10;
        const by = car.y - Math.sin(car.angle) * 10;
        spawnSmoke(this.particles, bx, by, ev.offTrack);
      }
    }
    if (ev.drifting) {
      addSkid(this.particles, car.prevX, car.prevY, car.x, car.y);
    }
    if (ev.wallHit) {
      spawnSparks(this.particles, car.x, car.y);
      if (car === this.cars[this.playerIndex]) this.shake = Math.max(this.shake, 7);
    }
  }

  updateLap(car) {
    const crossings = Math.floor(car.total / this.track.count);
    if (crossings <= car.crossings) return;
    const prev = car.crossings;
    car.crossings = crossings;
    if (prev < 0) {
      car.lapStart = this.raceTime; // crossed the line: lap 1 starts
      return;
    }
    const lapMs = this.raceTime - car.lapStart;
    car.lastLap = lapMs;
    if (car.bestLap === null || lapMs < car.bestLap) car.bestLap = lapMs;
    car.lapStart = this.raceTime;
    car.lap = Math.min(crossings + 1, LAP_COUNT);
    if (crossings >= LAP_COUNT) {
      car.finished = true;
      car.finishTime = this.raceTime;
      if (car === this.cars[this.playerIndex]) {
        this.state = 'finished';
        this.hud.showResults(this);
        this.audio.goBeep();
      }
    } else if (car === this.cars[this.playerIndex]) {
      this.hud.showMessage(crossings + 1 === LAP_COUNT ? 'FINAL LAP — MAKE IT COUNT' : `LAP ${crossings + 1}`, 1600);
    }
  }

  // A short fan of skid marks behind a car (used by the race shot).
  spawnDriftMarks(car, n) {
    for (let k = 1; k <= n; k++) {
      const d = k * 9;
      const wob = Math.sin(k * 0.7) * 3;
      const x = car.x - Math.cos(car.angle) * d - Math.sin(car.angle) * wob;
      const y = car.y - Math.sin(car.angle) * d + Math.cos(car.angle) * wob;
      const px = car.x - Math.cos(car.angle) * (d - 9) - Math.sin(car.angle) * Math.sin((k - 1) * 0.7) * 3;
      const py = car.y - Math.sin(car.angle) * (d - 9) + Math.cos(car.angle) * Math.sin((k - 1) * 0.7) * 3;
      addSkid(this.particles, px, py, x, y);
      if (k % 2 === 0) spawnSmoke(this.particles, x, y, false);
    }
  }

  // --- frame --------------------------------------------------------------

  step(dt) {
    if (this.state === 'countdown') {
      const prev = this.countdownT;
      this.countdownT -= dt;
      const lit = this.countdownT > 2.2 ? 1 : this.countdownT > 1.2 ? 2 : this.countdownT > 0.2 ? 3 : 0;
      if (lit !== this.countdownLit) {
        this.countdownLit = lit;
        if (lit > 0) this.audio.countdownBeep();
      }
      this.hud.setLights(lit, false);
      if (this.countdownT <= 0) {
        this.state = 'racing';
        this.hud.setLights(0, true);
        this.audio.goBeep();
        this.hud.showMessage('GO!', 900);
        window.setTimeout(() => this.hud.setLights(0, false), 600);
      }
      return;
    }
    if (this.state === 'racing') this.simulateStep(dt, this.demo);
  }

  render() {
    const g = this.ctx;
    const player = this.cars[this.playerIndex];
    g.save();
    g.clearRect(0, 0, 1280, 720);
    // Screen shake: grows with speed, spikes on a wall hit.
    const speedRatio = Math.abs(player.fSpeed) / player.def.top;
    const mag = Math.min(3.5, speedRatio * 2.2) + this.shake;
    if (mag > 0.2) {
      g.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }
    if (this.shake > 0) this.shake *= 0.86;
    g.drawImage(this.circuit, 0, 0);
    drawParticles(g, this.particles);
    for (const car of this.cars) drawCar(g, car, car === player);
    drawSpeedLines(g, speedRatio, this.time);
    g.restore();
  }

  frame(ts) {
    const dt = Math.min(1 / 30, Math.max(0.0001, (ts - this.lastTs) / 1000 || 1 / 60));
    this.lastTs = ts;
    if (!this.frozen) this.step(dt);
    this.render();
    this.hud.update(this);
    const player = this.cars[this.playerIndex];
    const speedRatio = Math.abs(player.fSpeed) / player.def.top;
    this.audio.update(speedRatio, player.drifting, player.offTrack, this.state === 'racing');
    requestAnimationFrame((t) => this.frame(t));
  }

  start() {
    requestAnimationFrame((t) => {
      this.lastTs = t;
      this.frame(t);
    });
  }
}

const game = new Game(document.getElementById('game'));
game.start();
