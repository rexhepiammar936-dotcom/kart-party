// Track centre line as a closed spline, sampled by arc length. Pure JS (no Three.js) so physics,
// AI and race rules can be tested headlessly in Node.
import { TRACK } from './tuning.js';
import { buildCourse } from './pieces.js';

// Tracks are chains of modular pieces from the 3dassets.dev Grand Prix pack (see pieces.js).
// Layouts were found with a closure solver: each one closes exactly and keeps separate parts of
// the track at least 52 m apart. "S:x" = a 10 m straight stretched to x metres to make it close.
export const TRACKS = {
  meadow: {
    name: 'Meadow GP',
    theme: { ground: '#4f9a3e', grassA: '#5fae4c', grassB: '#58a346', bank: '#57a044', sky: 0x9fd3ff, trees: 260 },
    pieces: ["SF", "S20", "S20", "S20", "S20", "S20", "S20", "S:22", "L90", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S:12", "L90", "S20", "S20", "S:10", "L90", "S20", "S20", "S20", "R90", "S20", "S20", "S20", "L90", "S20", "S20", "S20", "L90"],
  },
  dunes: {
    name: 'Sunset Dunes',
    theme: { ground: '#d9b26a', grassA: '#e3c27e', grassB: '#dbb873', bank: '#cfa760', sky: 0xffc996, trees: 40 },
    pieces: ["SF", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S:14", "LH", "S20", "S:10", "R90", "S20", "S20", "L90", "S20", "S20", "R90", "S20", "S20", "L90", "S20", "S20", "L90", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S:24", "L90"],
  },
  alpine: {
    name: 'Alpine Twist',
    theme: { ground: '#eef3f7', grassA: '#f6f9fb', grassB: '#e6edf2', bank: '#e9eff4', sky: 0xbfd8ee, trees: 320 },
    pieces: ["SF", "S20", "L90", "S20", "S:10", "L45", "S:10", "R45", "S20", "S20", "L45", "S:10", "R45", "S20", "L90", "S20", "S20", "S:17.397", "LH", "S:10", "R90", "S20", "S20", "S20", "S20", "S20", "S:25.681", "L90"],
  },
  woods: {
    name: 'Autumn Woods',
    theme: { ground: '#7c7a34', grassA: '#8f8a3a', grassB: '#868134', bank: '#837f36', sky: 0xf3d6a6, trees: 460, treeTint: 0xff9a3c, fx: 'leaves' },
    pieces: ["SF", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S:16.142", "L90", "S20", "S20", "S:10", "L45", "S20", "S20", "R45", "S20", "S:10", "L90", "S20", "S20", "S20", "R90", "S20", "S20", "S20", "L90", "S20", "S20", "S:10", "L90", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S:16.142", "L45", "S20", "R45", "S20", "S:10", "L90"],
  },
  volcano: {
    name: 'Volcano Ridge',
    theme: { ground: '#3d3532', grassA: '#4b413d', grassB: '#433a36', bank: '#463c38', sky: 0xe89a6a, trees: 50, treeTint: 0x6a5a40, sea: { color: 0xff5a14, emissive: 0xff3a00, rim: 0x2a2220 }, fx: 'lava' },
    pieces: ["SF", "S20", "S20", "S:24.017", "L45", "S20", "S20", "L45", "S20", "S:10", "L90", "S20", "S20", "R90", "S20", "S20", "R90", "S:10", "L90", "S20", "S20", "S20", "L90", "S20", "S20", "S20", "L90", "S20", "S:10", "R45", "S:10", "L45", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S:28.444", "L90"],
  },
  lagoon: {
    name: 'Lagoon Coast',
    theme: { ground: '#e9d9a6', grassA: '#8ed36c', grassB: '#86ca65', bank: '#e3d29c', sky: 0x7fd6f2, trees: 140, treeTint: 0x9cff8a, sea: { color: 0x1fa6c9, rim: 0xf3e6bd }, fx: 'boats' },
    pieces: ["SF", "S20", "S:10", "L90", "S20", "S20", "S:10", "R45", "S20", "S20", "S:10", "R45", "S20", "S20", "S20", "L90", "S20", "S20", "S:10", "L90", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S:19.355", "LH", "S:10", "R90", "S20", "S20", "S20", "S20", "S20", "S20", "S:15.355", "L90"],
  },
  city: {
    name: 'City Circuit',
    theme: { ground: '#9a9ea5', grassA: '#6f7a66', grassB: '#68725f', bank: '#8d9198', sky: 0xb9cfe3, trees: 24, fx: 'city' },
    pieces: ["SF", "S20", "S20", "L90", "S:10", "R90", "S:10", "L90", "S20", "S20", "S20", "S20", "S20", "S:10", "L90", "S20", "S20", "S20", "L90", "S20", "S20", "S20", "R90", "S:10", "L90", "S20", "S20", "S20", "L90"],
  },
  snow: {
    name: 'Snow Peak',
    theme: { ground: '#e6ecf3', grassA: '#f2f6fb', grassB: '#e9eff7', bank: '#dde5ef', sky: 0xd3e5f5, trees: 320, treeTint: 0xdbeeff, fx: 'snow', grip: 0.92 },
    pieces: ["SF", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S20", "S:26.426", "LH", "S:10", "R45", "S20", "S20", "S20", "R45", "S20", "S20", "S20", "L90", "S20", "S20", "S:10", "L90", "S20", "S20", "R90", "S20", "S20", "S20", "L90", "S20", "S20", "S:22.426", "L90"],
  },
};

function catmull(p0, p1, p2, p3, t) {
  // Centripetal Catmull-Rom (alpha 0.5) for one coordinate set.
  const d = (a, b) => Math.max(1e-6, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])));
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const a1 = ((t1 - u) * p0[k] + (u - t0) * p1[k]) / (t1 - t0);
    const a2 = ((t2 - u) * p1[k] + (u - t1) * p2[k]) / (t2 - t1);
    const a3 = ((t3 - u) * p2[k] + (u - t2) * p3[k]) / (t3 - t2);
    const b1 = ((t2 - u) * a1 + (u - t0) * a2) / (t2 - t0);
    const b2 = ((t3 - u) * a2 + (u - t1) * a3) / (t3 - t1);
    out[k] = ((t2 - u) * b1 + (u - t1) * b2) / (t2 - t1);
  }
  return out;
}

export class TrackPath {
  constructor(def = TRACKS.meadow, n = TRACK.samples) {
    this.def = def;
    this.startS = 0;
    // 1. Dense raw sampling of the closed centre line: from track pieces, or from a spline.
    let raw = [];
    let startS = def.startS || 0;
    if (def.pieces) {
      this.course = buildCourse(def.pieces);
      raw = this.course.points.map((p) => [p.x, p.z, p.y]);
      startS = this.course.sfS; // the start/finish line is the middle of the start-finish piece
    } else {
      const P = def.points;
      const m = P.length;
      const per = 80;
      for (let i = 0; i < m; i++) {
        const p0 = P[(i - 1 + m) % m], p1 = P[i], p2 = P[(i + 1) % m], p3 = P[(i + 2) % m];
        for (let j = 0; j < per; j++) raw.push(catmull(p0, p1, p2, p3, j / per));
      }
    }
    const cum = [0];
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1], b = raw[i % raw.length];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const L = cum[cum.length - 1];
    this.length = L;
    this.n = n;
    this.ds = L / n;
    // 2. Resample uniformly by arc length, starting at the start line.
    this.x = new Float64Array(n); this.z = new Float64Array(n); this.y = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = (startS + i * this.ds) % L;
      if (s < cum[j]) j = 0;
      while (cum[j + 1] < s) j++;
      const f = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
      const a = raw[j], b = raw[(j + 1) % raw.length];
      this.x[i] = a[0] + (b[0] - a[0]) * f;
      this.z[i] = a[1] + (b[1] - a[1]) * f;
      this.y[i] = Math.max(0, a[2] + (b[2] - a[2]) * f); // never below the ground (spline overshoot)
    }
    // 3. Tangents, curvature (signed: + = turning left), slope.
    this.tx = new Float64Array(n); this.tz = new Float64Array(n); this.k = new Float64Array(n); this.slope = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 2 + n) % n, b = (i + 2) % n;
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l;
      this.slope[i] = (this.y[b] - this.y[a]) / l;
    }
    const w = 6;
    for (let i = 0; i < n; i++) {
      const a = (i - w + n) % n, b = (i + w) % n;
      const ha = Math.atan2(this.tx[a], this.tz[a]), hb = Math.atan2(this.tx[b], this.tz[b]);
      let dh = hb - ha;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      this.k[i] = dh / (2 * w * this.ds);
    }
  }

  idx(s) { return ((Math.round(s / this.ds) % this.n) + this.n) % this.n; }
  wrapS(s) { return ((s % this.length) + this.length) % this.length; }

  /** Point on the centre line at distance s, shifted sideways by `lat` (+ = right of travel direction). */
  pointAt(s, lat = 0) {
    const i = this.idx(s);
    const rx = -this.tz[i], rz = this.tx[i];
    return { x: this.x[i] + rx * lat, z: this.z[i] + rz * lat, y: this.y[i], tx: this.tx[i], tz: this.tz[i], i };
  }

  /** Nearest centre-line sample to (x, z). Searches near `hint` when given (fast), else everywhere. */
  nearest(x, z, hint = -1) {
    const n = this.n;
    let best = -1, bestD = Infinity;
    const scan = (from, count) => {
      for (let c = 0; c < count; c++) {
        const i = (from + c + n) % n;
        const dx = x - this.x[i], dz = z - this.z[i];
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
    };
    if (hint >= 0) scan(hint - 80, 161);
    if (hint < 0 || bestD > 30 * 30) scan(0, n);
    const i = best;
    const dx = x - this.x[i], dz = z - this.z[i];
    // Lateral offset: + = right of travel direction. Right vector = (-tz, tx).
    const lat = dx * -this.tz[i] + dz * this.tx[i];
    const along = dx * this.tx[i] + dz * this.tz[i];
    return { i, s: this.wrapS(i * this.ds + along), lat, y: this.y[i], tx: this.tx[i], tz: this.tz[i], slope: this.slope[i] };
  }
}
