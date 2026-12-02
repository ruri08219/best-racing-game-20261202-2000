// track.js — the Cinder Loop circuit: its shape, its sampling, and the
// distance queries the cars, the AI and the HUD all use.
//
// The circuit is one closed Catmull-Rom spline through hand-placed control
// points: a long bottom straight, a tight right hairpin, an S-curve across
// the top, a top straight, a left hairpin, and a second S-curve back to the
// start. The spline is sampled into a dense polyline once; everything else
// (nearest point, curvature, off-track checks) reads those samples.

export const WORLD_W = 1280;
export const WORLD_H = 720;

// Control points, in order around the loop. Sample 0 (the start/finish
// line) sits on the long bottom straight.
const CONTROL = [
  [380, 602], [620, 600], [900, 598], [1090, 585],
  [1195, 520], [1205, 430], [1150, 360], [1060, 320],
  [970, 305], [905, 360], [835, 300], [720, 272],
  [540, 248], [380, 255], [265, 295], [195, 370],
  [188, 460], [255, 520], [350, 470], [430, 530],
  [540, 560], [300, 590],
];

const SUBDIVISIONS = 20; // samples per spline segment
export const HALF_WIDTH = 42; // half the asphalt width, in px
export const WALL_MARGIN = 16; // how far past the asphalt edge the wall sits

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildPoints(direction) {
  const pts = [];
  const n = CONTROL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let s = 0; s < SUBDIVISIONS; s++) {
      pts.push(catmullRom(p0, p1, p2, p3, s / SUBDIVISIONS));
    }
  }
  if (direction < 0) pts.reverse();
  return pts;
}

// One sampled point of the centreline, with its tangent and curvature.
function enrich(points) {
  const n = points.length;
  const samples = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = points[(i - 1 + n) % n];
    const b = points[(i + 1) % n];
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    samples[i] = { x: points[i][0], y: points[i][1], tx, ty, angle: Math.atan2(ty, tx), curv: 0 };
  }
  // Curvature: how fast the tangent turns, smoothed over neighbours.
  for (let i = 0; i < n; i++) {
    let turn = 0;
    for (let k = -2; k <= 2; k++) {
      const a1 = samples[(i + k + n) % n].angle;
      const a2 = samples[(i + k + 1 + n) % n].angle;
      let d = a2 - a1;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      turn += Math.abs(d);
    }
    samples[i].curv = turn / 5;
  }
  return samples;
}

export class Track {
  constructor(direction = 1) {
    this.direction = direction;
    this.samples = enrich(buildPoints(direction));
    this.count = this.samples.length;
    // Total centreline length, for the minimap and for lap distance.
    let total = 0;
    for (let i = 0; i < this.count; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % this.count];
      total += Math.hypot(b.x - a.x, b.y - a.y);
    }
    this.length = total;
  }

  at(i) {
    return this.samples[((i % this.count) + this.count) % this.count];
  }

  // Nearest centreline sample to (x, y). `hint` is the last known index;
  // the search stays in a window around it and only falls back to a full
  // scan when the car is far from its hint (teleports, shot setups).
  nearest(x, y, hint) {
    const n = this.count;
    const scan = (from, to) => {
      let best = -1;
      let bestD = Infinity;
      for (let k = from; k <= to; k++) {
        const s = this.samples[((k % n) + n) % n];
        const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
        if (d < bestD) {
          bestD = d;
          best = ((k % n) + n) % n;
        }
      }
      return { index: best, dist: Math.sqrt(bestD) };
    };
    if (hint === undefined || hint === null) return scan(0, n - 1);
    const near = scan(hint - 64, hint + 64);
    if (near.dist < 220) return near;
    return scan(0, n - 1);
  }

  // Signed lateral offset from the centreline at sample `index`:
  // positive is to the left of the driving direction.
  lateral(x, y, index) {
    const s = this.at(index);
    return (x - s.x) * -s.ty + (y - s.y) * s.tx;
  }

  // Grid slot for a car starting `row` rows behind the line, `side` -1/0/1.
  gridSpot(row, side) {
    const idx = (this.count - 14 - row * 26 + this.count) % this.count;
    const s = this.at(idx);
    const lat = side * 20;
    return {
      x: s.x - s.ty * lat,
      y: s.y + s.tx * lat,
      angle: s.angle,
      index: idx,
    };
  }
}
