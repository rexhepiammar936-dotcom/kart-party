// Split-screen layout (no Three.js, testable in Node).
/** Viewport rectangles (CSS px, origin top-left) for n humans. */
export function layoutViewports(n, W, H, twoPlayerStacked) {
  const g = 4; // gap
  if (n <= 1) return { views: [[0, 0, W, H]], spare: null };
  if (n === 2) return twoPlayerStacked
    ? { views: [[0, 0, W, H / 2 - g / 2], [0, H / 2 + g / 2, W, H / 2 - g / 2]], spare: null }
    : { views: [[0, 0, W / 2 - g / 2, H], [W / 2 + g / 2, 0, W / 2 - g / 2, H]], spare: null };
  const w = W / 2 - g / 2, h = H / 2 - g / 2;
  const q = [[0, 0, w, h], [W / 2 + g / 2, 0, w, h], [0, H / 2 + g / 2, w, h], [W / 2 + g / 2, H / 2 + g / 2, w, h]];
  return n === 3 ? { views: q.slice(0, 3), spare: q[3] } : { views: q, spare: null };
}

