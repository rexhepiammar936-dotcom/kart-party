import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bendCornerVertex, cornerSegmentOf } from '../src/game/track-mesh.js';
import { buildCourse, closureError } from '../src/game/pieces.js';
import { TRACK } from '../src/game/tuning.js';
const W = TRACK.widen || 1;
import { TRACKS } from '../src/game/track.js';

const R = 26, SEG = Math.PI / 12;
// A point of the original polygonal corner: segment k, along-chord position t, lateral offset off.
function polyPoint(k, t, off) {
  const phi = (k + 0.5) * SEG;
  const d = R * Math.cos(SEG / 2) + off;
  // centre (R, 0); radial unit at angle a = (-cos a, sin a); tangent = (sin a, cos a)
  return [R + d * -Math.cos(phi) + t * Math.sin(phi), d * Math.sin(phi) + t * Math.cos(phi)];
}

for (const [name, turn] of [['90°', Math.PI / 2], ['45°', Math.PI / 4], ['hairpin', Math.PI]]) {
  test(`${name} corner: polygon segments are wrapped onto the true 26 m arc`, () => {
    const n = Math.round(turn / SEG);
    const half = R * Math.sin(SEG / 2);
    // Each segment of the model is a rectangle (2 triangles) spanning the whole chord, like the real road mesh.
    for (let k = 0; k < n; k++) {
      const quad = [polyPoint(k, -half, -6.6), polyPoint(k, half, -6.6), polyPoint(k, half, 6.6), polyPoint(k, -half, 6.6)];
      for (const tri of [[quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]]) {
        const seg = cornerSegmentOf(tri, turn);
        assert.equal(seg, k, 'triangle assigned to its own segment (even where rectangles overlap inside the bend)');
        for (const p of tri) {
          const [x, z] = bendCornerVertex(p[0], p[1], turn, seg);
          const off = p === quad[0] || p === quad[1] ? -6.6 : 6.6;
          assert.ok(Math.abs(Math.hypot(x - R, z) - (R + off * W)) < 1e-6, 'constant (widened) lateral offset = smooth arc');
        }
      }
    }
    // The entry edge lands exactly on z = 0 (meets the straight square-on), the exit on the end line.
    for (const off of [-6.6, -3, 0, 3, 6.6]) {
      const [, z] = bendCornerVertex(...polyPoint(0, -half, off), turn, 0);
      assert.ok(Math.abs(z) < 1e-9);
      const [x2, z2] = bendCornerVertex(...polyPoint(n - 1, half, off), turn, n - 1);
      assert.ok(Math.abs(Math.atan2(z2, -(x2 - R)) - turn) < 1e-9 || Math.abs(Math.atan2(z2, -(x2 - R)) + Math.PI - turn + Math.PI) < 1e-6);
    }
    // Lips past either end fold onto the end lines.
    const [, zLip] = bendCornerVertex(...polyPoint(0, -half - 1, 0), turn, 0);
    assert.ok(Math.abs(zLip) < 1e-9);
  });
}

test('all three circuits close exactly', () => {
  for (const def of Object.values(TRACKS)) {
    const e = closureError(def.pieces);
    assert.ok(e.gap < 0.01 && Math.abs(e.dh) < 0.01, `${def.name}: gap ${e.gap}, heading ${e.dh}`);
    assert.ok(buildCourse(def.pieces).length > 600);
  }
});
