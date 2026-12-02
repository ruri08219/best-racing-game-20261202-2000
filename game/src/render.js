// render.js — everything drawn on the canvas.
//
// The circuit itself (grass, asphalt, kerbs, tyre walls, grandstands, the
// start gantry) is painted once onto an offscreen canvas and blitted each
// frame. Skid marks, smoke, sparks, the cars and the speed lines are drawn
// live on top of it.

// Seeded random, so the grass and the crowd look the same every load.
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GRASS_A = '#3f9e4d';
const GRASS_B = '#379146';
const ASPHALT = '#4a4a52';
const ASPHALT_EDGE = '#33333a';

// Paint the static circuit: grass with mowing stripes, the asphalt ribbon
// with red/white kerbs, tyre walls on the hairpins, grandstands along the
// straights, and the checkered start gantry.
export function paintCircuit(track) {
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 720;
  const g = c.getContext('2d');
  const rnd = mulberry32(20261202);

  // Grass + mowing stripes.
  g.fillStyle = GRASS_A;
  g.fillRect(0, 0, 1280, 720);
  g.fillStyle = GRASS_B;
  for (let x = -720; x < 2000; x += 96) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 48, 0);
    g.lineTo(x + 48 - 720, 720);
    g.lineTo(x - 720, 720);
    g.closePath();
    g.fill();
  }
  // Grass speckle.
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)';
    g.fillRect(rnd() * 1280, rnd() * 720, 3, 3);
  }

  const path = () => {
    g.beginPath();
    const n = track.count;
    g.moveTo(track.at(0).x, track.at(0).y);
    for (let i = 1; i <= n; i++) g.lineTo(track.at(i).x, track.at(i).y);
    g.closePath();
  };

  // Runoff ring, then kerbs, then asphalt.
  g.lineJoin = 'round';
  g.lineCap = 'round';
  path();
  g.strokeStyle = '#c8b06a'; // gravel runoff
  g.lineWidth = 42 * 2 + 34;
  g.stroke();
  // Red/white kerb dashes along both edges.
  for (const [offset, phase] of [[-44, 0], [44, 22]]) {
    path();
    g.strokeStyle = '#d23c2e';
    g.lineWidth = 10;
    g.setLineDash([22, 22]);
    g.lineDashOffset = phase;
    g.stroke();
    path();
    g.strokeStyle = '#f2f2f2';
    g.lineWidth = 10;
    g.setLineDash([22, 22]);
    g.lineDashOffset = phase + 22;
    g.stroke();
  }
  g.setLineDash([]);
  path();
  g.strokeStyle = ASPHALT;
  g.lineWidth = 42 * 2;
  g.stroke();
  // Edge lines + centre dashes.
  path();
  g.strokeStyle = ASPHALT_EDGE;
  g.lineWidth = 84;
  g.globalAlpha = 0.25;
  g.stroke();
  g.globalAlpha = 1;
  path();
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = 2;
  g.setLineDash([16, 22]);
  g.stroke();
  g.setLineDash([]);

  // Tyre walls: stacks of dark rings on the outside of the two hairpins.
  // Placed by the track itself: away from the circuit's middle, past the
  // asphalt and the kerb, so none of them ever sits on the racing line.
  const middle = [700, 425];
  const hairpins = [track.nearest(1205, 430).index, track.nearest(195, 400).index];
  for (const spotIdx of hairpins) {
    for (let i = -2; i <= 2; i++) {
      const s = track.at(spotIdx + i * 7);
      let dx = s.x - middle[0];
      let dy = s.y - middle[1];
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      const r = 64 + rnd() * 10;
      const x = s.x + dx * r;
      const y = s.y + dy * r;
      g.fillStyle = '#222228';
      g.beginPath();
      g.arc(x, y, 9, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#3a3a42';
      g.beginPath();
      g.arc(x, y, 5, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Grandstands along the two straights: stepped rows with a crowd.
  const stands = [
    { x: 480, y: 648, w: 420, h: 34 },
    { x: 560, y: 196, w: 380, h: 30 },
  ];
  for (const s of stands) {
    g.fillStyle = '#8d99ae';
    g.fillRect(s.x, s.y, s.w, s.h);
    g.fillStyle = '#6c7a92';
    for (let row = 0; row < 3; row++) {
      g.fillRect(s.x + 4, s.y + 4 + row * 9, s.w - 8, 5);
    }
    const cols = ['#e63946', '#ffd60a', '#2774e0', '#f4a900', '#ffffff', '#2a9d6b'];
    for (let i = 0; i < 130; i++) {
      g.fillStyle = cols[Math.floor(rnd() * cols.length)];
      g.fillRect(s.x + 6 + rnd() * (s.w - 12), s.y + 5 + rnd() * (s.h - 10), 3, 3);
    }
  }

  // Start/finish: checkered line across the asphalt + gantry posts + banner.
  const s0 = track.at(0);
  const nx = -s0.ty;
  const ny = s0.tx;
  for (let k = -5; k < 5; k++) {
    for (let j = -1; j <= 1; j++) {
      g.fillStyle = (k + j) % 2 === 0 ? '#111111' : '#ffffff';
      g.fillRect(s0.x + nx * k * 8.4 - 4, s0.y + ny * k * 8.4 - 4 + j * 8, 8.4, 8);
    }
  }
  // Start gantry: a dark strip across the road just past the line, the
  // circuit's name running along it. It sits on the static layer, so cars
  // draw over it as they pass underneath.
  g.save();
  g.translate(s0.x + s0.tx * 16, s0.y + s0.ty * 16);
  g.rotate(s0.angle + Math.PI / 2); // local x now runs across the track
  g.fillStyle = '#111827';
  g.fillRect(-56, -11, 112, 22);
  g.fillStyle = '#ffd60a';
  g.font = 'bold 13px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('CINDER LOOP', 0, 1);
  g.restore();
  return c;
}

// --- car bodies: one silhouette per car, drawn nose-up in local space ---

function bodyPath(g, shape) {
  g.beginPath();
  if (shape === 'dart') {
    g.moveTo(0, -15); g.lineTo(9, -6); g.lineTo(10, 6); g.lineTo(6, 13);
    g.lineTo(-6, 13); g.lineTo(-10, 6); g.lineTo(-9, -6);
  } else if (shape === 'wedge') {
    g.moveTo(0, -16); g.lineTo(11, -2); g.lineTo(9, 12); g.lineTo(-9, 12); g.lineTo(-11, -2);
  } else if (shape === 'longtail') {
    g.moveTo(0, -14); g.lineTo(8, -8); g.lineTo(8, 8); g.lineTo(12, 14);
    g.lineTo(-12, 14); g.lineTo(-8, 8); g.lineTo(-8, -8);
  } else if (shape === 'openwheel') {
    g.moveTo(0, -13); g.lineTo(6, -8); g.lineTo(6, 8); g.lineTo(10, 13);
    g.lineTo(-10, 13); g.lineTo(-6, 8); g.lineTo(-6, -8);
  } else if (shape === 'compact') {
    g.moveTo(-8, -13); g.lineTo(8, -13); g.lineTo(10, 0); g.lineTo(8, 13); g.lineTo(-8, 13); g.lineTo(-10, 0);
  } else { // box
    g.moveTo(-9, -14); g.lineTo(9, -14); g.lineTo(9, 14); g.lineTo(-9, 14);
  }
  g.closePath();
}

export function drawCar(g, car, isPlayer) {
  g.save();
  g.translate(car.x, car.y);
  // Shadow.
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.beginPath();
  g.ellipse(2, 3, 13, 9, car.angle, 0, Math.PI * 2);
  g.fill();
  g.rotate(car.angle + Math.PI / 2); // body paths are nose-up
  // Wheels.
  g.fillStyle = '#141414';
  const wheels = [[-10, -8], [10, -8], [-10, 8], [10, 8]];
  for (const [wx, wy] of wheels) g.fillRect(wx - 2.5, wy - 5, 5, 10);
  // Body.
  bodyPath(g, car.def.shape);
  g.fillStyle = car.def.color;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.stroke();
  // Cockpit + nose stripe.
  g.fillStyle = car.def.accent;
  g.beginPath();
  g.ellipse(0, -1, 4.5, 6, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(-1.5, -14, 3, 5);
  // Player marker: a small gold chevron above the car.
  if (isPlayer) {
    g.fillStyle = '#ffd60a';
    g.beginPath();
    g.moveTo(0, -22);
    g.lineTo(6, -16);
    g.lineTo(0, -18.5);
    g.lineTo(-6, -16);
    g.closePath();
    g.fill();
  }
  g.restore();
  // Wall-scrape flash: a brief glow, never an opaque disc.
  if (car.wallHit > 0) {
    g.save();
    g.globalAlpha = (car.wallHit / 6) * 0.55;
    g.fillStyle = '#ffd60a';
    g.beginPath();
    g.arc(car.x, car.y, 16, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

// --- particles ------------------------------------------------------------

export function makeParticles() {
  return { smoke: [], sparks: [], skids: [] };
}

export function spawnSmoke(p, x, y, big) {
  if (p.smoke.length > 160) p.smoke.shift();
  p.smoke.push({ x, y, r: big ? 7 : 5, life: 1 });
}

export function spawnSparks(p, x, y) {
  for (let i = 0; i < 6; i++) {
    if (p.sparks.length > 120) p.sparks.shift();
    const a = Math.random() * Math.PI * 2;
    const sp = 90 + Math.random() * 160;
    p.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 });
  }
}

export function addSkid(p, x1, y1, x2, y2) {
  if (p.skids.length > 420) p.skids.shift();
  p.skids.push({ x1, y1, x2, y2, life: 1 });
}

export function stepParticles(p, dt) {
  for (const s of p.smoke) {
    s.life -= dt * 1.4;
    s.r += dt * 16;
  }
  p.smoke = p.smoke.filter((s) => s.life > 0);
  for (const s of p.sparks) {
    s.life -= dt * 2.2;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
  }
  p.sparks = p.sparks.filter((s) => s.life > 0);
  for (const s of p.skids) s.life -= dt * 0.03;
  p.skids = p.skids.filter((s) => s.life > 0.05);
}

export function drawParticles(g, p) {
  // Skid marks under everything dynamic.
  g.lineCap = 'round';
  for (const s of p.skids) {
    g.strokeStyle = `rgba(20,20,24,${0.5 * s.life})`;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(s.x1, s.y1);
    g.lineTo(s.x2, s.y2);
    g.stroke();
  }
  for (const s of p.smoke) {
    g.fillStyle = `rgba(220,220,220,${0.34 * s.life})`;
    g.beginPath();
    g.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    g.fill();
  }
  for (const s of p.sparks) {
    g.strokeStyle = `rgba(255,214,10,${s.life * 2})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(s.x, s.y);
    g.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03);
    g.stroke();
  }
}

// Speed lines at the frame edges when the player is flat out.
export function drawSpeedLines(g, speedRatio, time) {
  if (speedRatio < 0.62) return;
  const n = Math.floor((speedRatio - 0.6) * 26);
  g.save();
  g.strokeStyle = `rgba(255,255,255,${0.25 + speedRatio * 0.3})`;
  g.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const y = ((i * 97 + time * 900) % 720);
    const left = i % 2 === 0;
    const x = left ? 8 + (i % 3) * 14 : 1280 - 8 - (i % 3) * 14;
    const len = 26 + speedRatio * 60;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y + len);
    g.stroke();
  }
  g.restore();
}
