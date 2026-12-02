// hud.js — the interface that stays off the road.
//
// DOM panels for lap, position, timer, speed and the mini track map, plus
// the title screen, the countdown lights and the results table. The canvas
// draws the race; this file draws everything the player reads.

import { kmh } from './cars.js';

function fmtTime(ms) {
  if (ms === null || ms === undefined) return '--:--.--';
  const total = Math.max(0, ms);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const cs = Math.floor((total % 1000) / 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export class Hud {
  constructor() {
    this.el = {
      lap: document.getElementById('hud-lap'),
      pos: document.getElementById('hud-pos'),
      time: document.getElementById('hud-time'),
      best: document.getElementById('hud-best'),
      speed: document.getElementById('hud-speed-num'),
      speedBar: document.getElementById('hud-speedbar'),
      msg: document.getElementById('hud-msg'),
      lights: document.getElementById('hud-lights'),
      title: document.getElementById('screen-title'),
      results: document.getElementById('screen-results'),
      resultsBody: document.getElementById('results-body'),
      resultsHead: document.getElementById('results-head'),
      map: document.getElementById('minimap'),
    };
    this.mapCtx = this.el.map.getContext('2d');
    this.trackPath = null;
    this.lastMsg = '';
  }

  // Cache the track outline once, scaled into the minimap box.
  setTrack(track) {
    const pts = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < track.count; i += 2) {
      const s = track.at(i);
      pts.push([s.x, s.y]);
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x);
      maxY = Math.max(maxY, s.y);
    }
    const w = 172, h = 96;
    const scale = Math.min(w / (maxX - minX), h / (maxY - minY)) * 0.92;
    const ox = (w - (maxX - minX) * scale) / 2;
    const oy = (h - (maxY - minY) * scale) / 2;
    this.trackCount = track.count;
    this.trackPath = pts.map(([x, y]) => [ox + (x - minX) * scale, oy + (y - minY) * scale]);
  }

  drawMap(cars, playerIndex) {
    const g = this.mapCtx;
    g.clearRect(0, 0, 180, 104);
    if (!this.trackPath) return;
    g.beginPath();
    g.moveTo(this.trackPath[0][0], this.trackPath[0][1]);
    for (const [x, y] of this.trackPath) g.lineTo(x, y);
    g.closePath();
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 5;
    g.stroke();
    g.strokeStyle = '#4a4a52';
    g.lineWidth = 2.5;
    g.stroke();
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const p = this.trackPath[Math.round((car.trackIdx / this.trackCount) * (this.trackPath.length - 1)) % this.trackPath.length];
      // The dot sits on the track outline, not the car's exact pixel:
      // the map is a position read, not a second camera.
      const gx = p ? p[0] : 90;
      const gy = p ? p[1] : 52;
      g.fillStyle = i === playerIndex ? '#ffd60a' : car.def.color;
      g.beginPath();
      g.arc(gx, gy, i === playerIndex ? 5 : 3.5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      g.lineWidth = 1;
      g.stroke();
    }
  }

  update(game) {
    const player = game.cars[game.playerIndex];
    const order = game.order;
    const pos = order.indexOf(player) + 1;
    this.el.lap.textContent = `LAP ${Math.min(player.lap, 3)}/3`;
    this.el.pos.textContent = `P${pos}/6`;
    this.el.time.textContent = fmtTime(game.raceTime);
    this.el.best.textContent = player.bestLap === null ? 'BEST --:--.--' : `BEST ${fmtTime(player.bestLap)}`;
    this.el.speed.textContent = String(kmh(player.fSpeed));
    this.el.speedBar.style.width = `${Math.min(100, Math.abs(player.fSpeed) / player.def.top * 100)}%`;
    this.drawMap(game.cars, game.playerIndex);
  }

  showMessage(text, ms = 1800) {
    this.el.msg.textContent = text;
    this.el.msg.classList.remove('hidden');
    this.lastMsg = text;
    if (ms > 0) {
      window.setTimeout(() => {
        if (this.lastMsg === text) this.el.msg.classList.add('hidden');
      }, ms);
    }
  }

  hideMessage() {
    this.el.msg.classList.add('hidden');
  }

  // Countdown lights: 0..3 lit red, then all green on GO.
  setLights(lit, go) {
    const lights = this.el.lights.querySelectorAll('.light');
    lights.forEach((el, i) => {
      el.classList.toggle('on', i < lit);
      el.classList.toggle('go', !!go);
    });
    this.el.lights.classList.toggle('hidden', lit === 0 && !go);
  }

  showTitle() {
    this.el.title.classList.remove('hidden');
    this.el.results.classList.add('hidden');
  }

  hideTitle() {
    this.el.title.classList.add('hidden');
  }

  showResults(game) {
    const order = game.order;
    const player = game.cars[game.playerIndex];
    this.el.resultsHead.textContent = `P${order.indexOf(player) + 1} — ${player.finished ? 'RACE COMPLETE' : 'RACE OVER'}`;
    const rows = order.map((car, i) => {
      const t = car.finished ? fmtTime(car.finishTime) : `LAP ${Math.min(car.lap, 3)}/3`;
      const best = car.bestLap === null ? '--' : fmtTime(car.bestLap);
      const you = car === player ? ' <span class="you">YOU</span>' : '';
      return `<tr class="${car === player ? 'me' : ''}"><td>P${i + 1}</td><td><span class="dot" style="background:${car.def.color}"></span>${car.def.name}${you}</td><td>${t}</td><td>${best}</td></tr>`;
    }).join('');
    this.el.resultsBody.innerHTML = rows;
    this.el.results.classList.remove('hidden');
  }

  hideResults() {
    this.el.results.classList.add('hidden');
  }
}
