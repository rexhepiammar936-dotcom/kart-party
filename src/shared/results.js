// Saved race results: the checks the room runs before anything is stored. Pure JS, shared by the
// Worker (room.js) and the unit tests.
//
// The TV runs the race, so the results come from the TV. Anyone can open a TV page, so the room does
// not take the TV's word for everything:
//   * names, colours and who is human come from the room's own player list, not from the TV;
//   * each finished race can be saved once, only after the room actually saw a race start and end;
//   * every time must be possible: no lap faster than the track length at MAX_AVG_SPEED, no race
//     longer than the time the room saw the race running, positions and times in order.
// It can't prove a time is real (the TV is the only simulation), but it stops made-up names, impossible
// times and spam. Wrong entries can be deleted on the admin page.

/** Track ids, names and lap lengths in metres (test/results.test.js checks these match the real tracks). */
export const TRACK_INFO = {
  meadow: { name: 'Meadow GP', length: 809.0 },
  dunes: { name: 'Sunset Dunes', length: 914.7 },
  alpine: { name: 'Alpine Twist', length: 669.8 },
  woods: { name: 'Autumn Woods', length: 1019.0 },
  volcano: { name: 'Volcano Ridge', length: 960.0 },
  lagoon: { name: 'Lagoon Coast', length: 991.4 },
  city: { name: 'City Circuit', length: 706.7 },
  snow: { name: 'Snow Peak', length: 935.6 },
};
export const MAX_AVG_SPEED = 56;  // m/s over a whole lap; a car's boosted top speed is ~51 m/s (with 10 coins)
export const MAX_LAPS = 9;
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'expert', 'off', 'trial'];
export const CPU_NAMES = ['Bolt', 'Nova', 'Pip', 'Rex'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * @param msg   what the TV sent: {track, laps, difficulty, items, results: [{slot, position, finished, time, bestLap}]}
 *              (times in seconds)
 * @param room  {players: [{name, color} | null] (the room's own list), raceStart: ms, now: ms}
 * @returns {ok: true, race} with names filled in from the room, or {ok: false, error}
 */
export function checkResults(msg, room) {
  if (!msg || typeof msg !== 'object') return { ok: false, error: 'bad_message' };
  const info = TRACK_INFO[msg.track];
  if (!info) return { ok: false, error: 'unknown_track' };
  const laps = msg.laps;
  if (!Number.isInteger(laps) || laps < 1 || laps > MAX_LAPS) return { ok: false, error: 'bad_laps' };
  const difficulty = DIFFICULTIES.includes(msg.difficulty) ? msg.difficulty : 'normal';
  if (!Array.isArray(msg.results) || msg.results.length < 1 || msg.results.length > 4) return { ok: false, error: 'bad_results' };
  if (!room.raceStart) return { ok: false, error: 'no_race' };

  const minLap = info.length / MAX_AVG_SPEED;
  const wall = (room.now - room.raceStart) / 1000 + 5; // the room saw the race running this long (+ slack)
  const seenSlots = new Set();
  const entries = [];
  for (const r of msg.results) {
    const slot = r?.slot;
    if (!Number.isInteger(slot) || slot < 0 || slot > 3 || seenSlots.has(slot)) return { ok: false, error: 'bad_slot' };
    seenSlots.add(slot);
    const finished = r.finished === true;
    const time = finished ? r.time : null;
    const bestLap = isNum(r.bestLap) ? r.bestLap : null;
    if (finished && (!isNum(time) || time < laps * minLap || time > wall)) return { ok: false, error: 'impossible_time' };
    if (bestLap != null && (bestLap < minLap || bestLap > wall)) return { ok: false, error: 'impossible_lap' };
    if (finished && bestLap != null && bestLap * laps > time + 0.5) return { ok: false, error: 'impossible_lap' };
    const p = room.players[slot];
    entries.push({
      slot, human: !!p,
      name: p ? String(p.name).slice(0, 16) : CPU_NAMES[slot],
      color: p ? String(p.color).slice(0, 9) : '',
      position: 0, finished, time, bestLap,
    });
  }
  if (!entries.some((e) => e.human)) return { ok: false, error: 'no_humans' };
  // Order: finishers by time, then the rest in the order the TV gave (track position).
  const fin = entries.filter((e) => e.finished).sort((a, b) => a.time - b.time);
  const dnf = entries.filter((e) => !e.finished);
  [...fin, ...dnf].forEach((e, i) => { e.position = i + 1; });
  return {
    ok: true,
    race: { track: msg.track, laps, difficulty, items: msg.items !== false, entries: [...fin, ...dnf] },
  };
}

/** m:ss.mmm */
export function fmtTime(s) {
  if (s == null || !isNum(s)) return '—';
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(3).padStart(6, '0')}`;
}

// ---- Grand Prix cups ----
export const CUPS = {
  classic: { name: 'Classic Cup', tracks: ['meadow', 'dunes', 'alpine'] },
  wild: { name: 'Wild Cup', tracks: ['woods', 'volcano', 'lagoon'] },
  street: { name: 'Street Cup', tracks: ['city', 'snow', 'alpine'] },
  tour: { name: 'Grand Tour', tracks: ['meadow', 'dunes', 'alpine', 'woods', 'volcano', 'lagoon', 'city', 'snow'] },
};
export const CUP_POINTS = [10, 7, 5, 3]; // 1st..4th

// Custom cup: the lobby picks how many races, which tracks (repeats allowed) and their order.
export const MAX_RACES = 16;
export const DEFAULT_RACES = ['meadow', 'dunes', 'alpine'];
/** A list of track ids (array or "a, b, c"), unknown ones dropped, at most MAX_RACES. null if empty. */
export function cleanRaces(v) {
  const a = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\s,]+/) : [];
  const out = a.map((s) => String(s).trim().toLowerCase()).filter((t) => Object.hasOwn(TRACK_INFO, t)).slice(0, MAX_RACES);
  return out.length ? out : null;
}
/** Name and track list of a cup: a fixed one by id, or {id: 'custom', tracks}. null if invalid. */
export function cupDef(cup) {
  if (cup?.id === 'custom') { const tracks = cleanRaces(cup.tracks); return tracks ? { name: 'Custom Cup', tracks } : null; }
  return Object.hasOwn(CUPS, cup?.id) ? CUPS[cup.id] : null;
}

/** Points for one race: position (1-based) → points. */
export const pointsFor = (position) => CUP_POINTS[position - 1] || 0;

/**
 * Checks a cup result sent with the last race of a cup. `runTracks` = the tracks of the races the room
 * saved since the lobby (in order). The last cup races must be exactly the cup's tracks, and the
 * points must add up to what those races hand out.
 */
export function checkCup(cup, runTracks, players) {
  const def = cupDef(cup);
  if (!def) return { ok: false, error: 'unknown_cup' };
  const n = def.tracks.length;
  if (runTracks.length < n || runTracks.slice(-n).join() !== def.tracks.join()) return { ok: false, error: 'cup_races_missing' };
  const pts = cup.points;
  if (!Array.isArray(pts) || pts.length !== 4 || !pts.every((p) => Number.isInteger(p) && p >= 0 && p <= CUP_POINTS[0] * n)) return { ok: false, error: 'bad_points' };
  const total = pts.reduce((a, b) => a + b, 0);
  if (total !== CUP_POINTS.reduce((a, b) => a + b, 0) * n) return { ok: false, error: 'bad_points' };
  const entries = pts.map((points, slot) => {
    const p = players[slot];
    return { slot, points, human: !!p, name: p ? String(p.name).slice(0, 16) : CPU_NAMES[slot], color: p ? String(p.color).slice(0, 9) : '' };
  }).sort((a, b) => b.points - a.points || a.slot - b.slot);
  entries.forEach((e, i) => { e.place = i + 1; });
  return { ok: true, cup: { id: cup.id, name: def.name, entries } };
}
