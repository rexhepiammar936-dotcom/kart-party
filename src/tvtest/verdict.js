// What the numbers mean, in plain words. Kept apart from the page so it can be tested.

/** Pixels or frame preparation? Fit work = base + pixels × cost to the 540p and 1080p (or 720p) races. */
export function bottleneck(r) {
  const PX = { m540: 0.52, m720: 0.92, m1080: 2.07 };
  const big = r.m1080 ? 'm1080' : 'm720';
  if (!r.m540 || !r[big]) return 'Unknown';
  const cost = Math.max(0, (r[big].work - r.m540.work) / (PX[big] - PX.m540));
  const pixels = Math.min(1, cost * PX.m720 / Math.max(0.1, r.m720.work));
  const p = Math.round(pixels * 100);
  return p >= 60 ? `Pixels (${p} % of the work)` : p <= 40 ? `Preparing frames (${100 - p} % of the work)` : `Both: ${p} % pixels, ${100 - p} % preparing`;
}

export function verdict(r, modern) {
  const PHOTO = ' Please send a photo of this screen.';
  const old = modern ? '' : ' Its browser is too old for the game as it is now, so TV mode must also support older browsers.';
  const light = Math.max(r.m540?.fps || 0, r.m720?.fps || 0), two = r.two?.fps || 0, city = r.city?.fps || 0, full = r.full?.fps || 0;
  if (full >= 50) return { title: 'This screen runs the full game smoothly', text: 'Four players on the heaviest track with full graphics is no problem.' + old + PHOTO };
  if (two >= 50 && city >= 50) return { title: 'Smooth with Low graphics', text: 'Set Graphics to Low in the lobby. Full graphics with four players is too heavy here.' + old + PHOTO };
  if (light >= 25) return { title: 'This screen needs TV mode', text: 'It is quick enough for one or two players with a lighter picture.' + old + PHOTO };
  if (light >= 12) return { title: 'Slow, but TV mode might make it playable', text: 'Even the lightest race is slow today. A much simpler picture could bring it to a steady 30 frames/s, for one player.' + old + PHOTO };
  return { title: 'Too slow for Kart Party', text: 'A lighter picture is unlikely to be enough here. A laptop connected with HDMI will work much better.' + PHOTO };
}
