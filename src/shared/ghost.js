// Ghost laps: checks the room runs before a record lap's recording is stored. Shared by the Worker and
// the tests. A ghost is {slot, t: lap time (s), s: [x*10, z*10, heading*100, ...] every GHOST_DT s}.
// The check replays it against the real track: every sample on the track, no jumps faster than a car
// can go, one full lap of distance, and as many samples as the lap time needs.
import { TrackPath, TRACKS } from '../game/track.js';
import { TRACK, GHOST_DT } from '../game/tuning.js';
import { MAX_AVG_SPEED } from './results.js';

const paths = new Map();
const pathFor = (id) => {
  if (!paths.has(id)) paths.set(id, new TrackPath(TRACKS[id]));
  return paths.get(id);
};

export const MAX_GHOST_SAMPLES = 1800; // 3 minutes

export function checkGhost(g, trackId, bestLap) {
  if (!g || !TRACKS[trackId]) return { ok: false, error: 'bad_ghost' };
  const s = g.s;
  if (!Array.isArray(s) || s.length % 3 || s.length / 3 > MAX_GHOST_SAMPLES || !s.every(Number.isInteger)) return { ok: false, error: 'bad_ghost' };
  if (typeof g.t !== 'number' || bestLap == null || Math.abs(g.t - bestLap) > 0.02) return { ok: false, error: 'ghost_time' };
  const n = s.length / 3;
  const want = Math.floor(g.t / GHOST_DT) + 1;
  if (Math.abs(n - want) > 3) return { ok: false, error: 'ghost_samples' };
  const tr = pathFor(trackId);
  let hint = -1, prevS = null, travelled = 0;
  for (let i = 0; i < n; i++) {
    const x = s[i * 3] / 10, z = s[i * 3 + 1] / 10;
    const nn = tr.nearest(x, z, hint);
    hint = nn.i;
    if (Math.abs(nn.lat) > TRACK.wallHalf + 2) return { ok: false, error: 'ghost_off_track' };
    if (i) {
      const step = Math.hypot(x - s[i * 3 - 3] / 10, z - s[i * 3 - 2] / 10);
      if (step > MAX_AVG_SPEED * GHOST_DT * 1.2) return { ok: false, error: 'ghost_jump' };
      let ds = nn.s - prevS;
      if (ds < -tr.length / 2) ds += tr.length;
      if (ds > tr.length / 2) ds -= tr.length;
      travelled += ds;
    }
    prevS = nn.s;
  }
  if (travelled < tr.length * 0.95 || travelled > tr.length * 1.05) return { ok: false, error: 'ghost_not_a_lap' };
  return { ok: true };
}
