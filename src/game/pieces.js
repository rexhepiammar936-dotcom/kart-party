// Modular track pieces from 3dassets.dev "Formula Race Cars and Grand Prix Circuit" (CC0).
// Every piece starts at its local origin heading +Z; corners turn toward +X (a LEFT turn in our
// convention, where steering right lowers the heading). A right turn is the same model mirrored on X.
// Measured from the models: road 12 m wide (13.2 m with kerbs), corner centre-line radius 26 m.
// Pure JS: builds both the physics centre line and the list of 3D placements.

export const PIECE_RADIUS = 26;

export const PIECES = {
  S10: { file: 'straight-10m', length: 10, centred: true },
  S20: { file: 'straight-20m', length: 20, centred: true },
  SF: { file: 'start-finish-straight', length: 20, centred: true },
  L90: { file: 'corner-90', turn: 90 },
  R90: { file: 'corner-90', turn: -90 },
  L45: { file: 'corner-45', turn: 45 },
  R45: { file: 'corner-45', turn: -45 },
  LH: { file: 'hairpin-180', turn: 180 },
  RH: { file: 'hairpin-180', turn: -180 },
};

export const PIECE_FILES = [...new Set(Object.values(PIECES).map((p) => p.file))];

/**
 * Walk a list of piece names from (0,0) heading +Z.
 * Returns { points: [{x,z,y}] every ~0.5 m, placements: [{file, x, z, yaw, mirror}], end: {x,z,h}, sfS }.
 * yaw is the Three.js rotation.y of the piece (our heading h: forward = (sin h, cos h)).
 */
export function buildCourse(seq, step = 0.5) {
  let x = 0, z = 0, h = 0;
  const points = [{ x, z, y: 0 }];
  const placements = [];
  let dist = 0, sfS = null;
  for (const name of seq) {
    // "S:12.5" = a 10 m straight stretched to 12.5 m, used to make a course close exactly.
    const p = name.startsWith('S:') ? { file: 'straight-10m', length: +name.slice(2), centred: true, stretch: +name.slice(2) / 10 } : PIECES[name];
    if (!p || !(p.length > 0 || p.turn)) throw new Error('unknown piece ' + name);
    if (p.length) {
      const fx = Math.sin(h), fz = Math.cos(h);
      // Centred pieces have their origin in the middle of their length.
      placements.push({ file: p.file, x: x + fx * p.length / 2, z: z + fz * p.length / 2, yaw: h, mirror: false, name, stretch: p.stretch || 1 });
      if (name === 'SF' && sfS == null) sfS = dist + p.length / 2;
      const n = Math.round(p.length / step);
      for (let i = 1; i <= n; i++) points.push({ x: x + fx * i * step * (p.length / (n * step)), z: z + fz * i * step * (p.length / (n * step)), y: 0 });
      x += fx * p.length; z += fz * p.length; dist += p.length;
    } else {
      const dir = Math.sign(p.turn);        // +1 left, -1 right
      const ang = Math.abs(p.turn) * Math.PI / 180;
      placements.push({ file: p.file, x, z, yaw: h, mirror: dir < 0, name });
      // Arc centre is to the left (or right) of the current position.
      const lx = Math.cos(h), lz = -Math.sin(h); // left vector
      const cx = x + lx * PIECE_RADIUS * dir, cz = z + lz * PIECE_RADIUS * dir;
      const len = PIECE_RADIUS * ang;
      const n = Math.round(len / step);
      const h0 = h;
      for (let i = 1; i <= n; i++) {
        const hh = h0 + dir * ang * (i / n);
        const llx = Math.cos(hh), llz = -Math.sin(hh);
        points.push({ x: cx - llx * PIECE_RADIUS * dir, z: cz - llz * PIECE_RADIUS * dir, y: 0 });
      }
      h = h0 + dir * ang;
      x = cx - Math.cos(h) * PIECE_RADIUS * dir; z = cz + Math.sin(h) * PIECE_RADIUS * dir;
      dist += len;
    }
  }
  points.pop(); // the last point equals the first one on a closed course
  return { points, placements, end: { x, z, h }, length: dist, sfS: sfS ?? 0 };
}

/** How far the course is from closing (metres, degrees). */
export function closureError(seq) {
  const c = buildCourse(seq);
  const dh = (((c.end.h * 180 / Math.PI) % 360) + 540) % 360 - 180;
  return { gap: Math.hypot(c.end.x, c.end.z), dh };
}
