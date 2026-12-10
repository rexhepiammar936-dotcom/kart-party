import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkResults, TRACK_INFO, MAX_AVG_SPEED } from '../src/shared/results.js';
import { TrackPath, TRACKS } from '../src/game/track.js';
import { RaceLogic } from '../src/game/race-logic.js';

test('TRACK_INFO matches the real tracks', () => {
  assert.deepEqual(Object.keys(TRACK_INFO).sort(), Object.keys(TRACKS).sort());
  for (const [id, info] of Object.entries(TRACK_INFO)) {
    const t = new TrackPath(TRACKS[id]);
    assert.ok(Math.abs(t.length - info.length) < 1, `${id}: ${t.length.toFixed(1)} vs ${info.length}`);
    assert.equal(info.name, TRACKS[id].name);
  }
});

const players = [{ name: 'Ammar', color: '#e6402e' }, null, { name: 'Lea', color: '#2e7de6' }, null];
const room = { players, raceStart: 1_000_000, now: 1_000_000 + 200_000 };
const base = (results, extra = {}) => ({ track: 'meadow', laps: 3, difficulty: 'hard', items: true, results, ...extra });
const ok = [
  { slot: 2, position: 1, finished: true, time: 130.2, bestLap: 42.1 },
  { slot: 0, position: 2, finished: true, time: 131.5, bestLap: 41.9 },
  { slot: 1, position: 3, finished: true, time: 135, bestLap: 44 },
  { slot: 3, position: 4, finished: false, time: null, bestLap: 45 },
];

test('valid results: names and colours come from the room, CPUs get their CPU name, order by time', () => {
  const r = checkResults(base(ok), room);
  assert.ok(r.ok, r.error);
  const e = r.race.entries;
  assert.deepEqual(e.map((x) => [x.name, x.human, x.position]), [['Lea', true, 1], ['Ammar', true, 2], ['Nova', false, 3], ['Rex', false, 4]]);
  assert.equal(e[0].color, '#2e7de6');
  assert.equal(e[3].time, null);
});

test('rejects impossible or forged results', () => {
  const bad = (results, extra, r2 = room) => checkResults(base(results, extra), r2).error;
  assert.equal(bad(ok, { track: 'moon-track' }), 'unknown_track');
  assert.equal(bad(ok, { laps: 0 }), 'bad_laps');
  assert.equal(bad(ok, { laps: 50 }), 'bad_laps');
  const minLap = TRACK_INFO.meadow.length / MAX_AVG_SPEED;
  assert.equal(bad([{ slot: 0, finished: true, time: 3 * minLap - 1, bestLap: minLap }]), 'impossible_time');
  assert.equal(bad([{ slot: 0, finished: true, time: 120, bestLap: 5 }]), 'impossible_lap');
  assert.equal(bad([{ slot: 0, finished: true, time: 120, bestLap: 50 }]), 'impossible_lap', 'best lap × laps > race time');
  assert.equal(bad([{ slot: 0, finished: true, time: 300, bestLap: 90 }]), 'impossible_time', 'longer than the room saw the race running');
  assert.equal(bad([{ slot: 0, finished: true, time: 130, bestLap: 42 }, { slot: 0, finished: true, time: 131, bestLap: 42 }]), 'bad_slot');
  assert.equal(bad([{ slot: 7, finished: true, time: 130, bestLap: 42 }]), 'bad_slot');
  assert.equal(bad([{ slot: 1, finished: true, time: 130, bestLap: 42 }]), 'no_humans');
  assert.equal(bad(ok, {}, { ...room, raceStart: 0 }), 'no_race');
  assert.equal(checkResults(null, room).error, 'bad_message');
});

test('a real simulated race passes the checks (no false rejections), on every track', () => {
  for (const id of Object.keys(TRACKS)) {
    let seed = 5;
    const race = new RaceLogic(new TrackPath(TRACKS[id]), { laps: 3, difficulty: 'hard', humans: new Set(), rng: () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; } });
    let t = 0;
    for (; t < 500 && race.state !== 'finished'; t += 1 / 120) race.update(1 / 120, () => ({}));
    const results = race.results().map((x) => ({ slot: x.slot, position: x.position, finished: !!x.finished, time: x.finished ? x.time : null, bestLap: x.bestLap }));
    const r = checkResults({ track: id, laps: 3, difficulty: 'hard', results }, { players: [{ name: 'A', color: '#fff' }, null, null, null], raceStart: 1e6, now: 1e6 + t * 1000 });
    assert.ok(r.ok, `${id}: ${r.error}`);
  }
});

import { checkCup, CUPS, CUP_POINTS } from '../src/shared/results.js';
test('cup results: accepted only after the cup\'s races, points must add up', () => {
  const pl = [{ name: 'Ammar', color: '#e6402e' }, null, null, null];
  const ok = checkCup({ id: 'classic', points: [27, 21, 15, 12] }, ['alpine', ...CUPS.classic.tracks], pl);
  assert.ok(ok.ok, ok.error);
  assert.deepEqual(ok.cup.entries.map((e) => [e.name, e.place]), [['Ammar', 1], ['Nova', 2], ['Pip', 3], ['Rex', 4]]);
  assert.equal(checkCup({ id: 'classic', points: [27, 21, 15, 12] }, ['meadow', 'dunes'], pl).error, 'cup_races_missing');
  assert.equal(checkCup({ id: 'classic', points: [27, 21, 15, 12] }, ['meadow', 'alpine', 'dunes'], pl).error, 'cup_races_missing');
  assert.equal(checkCup({ id: 'classic', points: [30, 21, 15, 12] }, CUPS.classic.tracks, pl).error, 'bad_points');
  assert.equal(checkCup({ id: 'classic', points: [31, 21, 15, 8] }, CUPS.classic.tracks, pl).error, 'bad_points', 'more than 10 per race');
  assert.equal(checkCup({ id: 'moon', points: [27, 21, 15, 12] }, CUPS.classic.tracks, pl).error, 'unknown_cup');
  assert.equal(CUP_POINTS.reduce((a, b) => a + b), 25);
  for (const c of Object.values(CUPS)) for (const t of c.tracks) assert.ok(TRACK_INFO[t], t);
});

import { checkGhost } from '../src/shared/ghost.js';
test('ghost laps: a real recorded lap passes; forged, off-track or teleporting ones are refused', () => {
  const track = new TrackPath(TRACKS.alpine);
  let seed = 9;
  const race = new RaceLogic(track, { laps: 2, difficulty: 'hard', humans: new Set([0]), rng: () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; } });
  // Let a CPU-style driver steer the human kart by copying the AI's inputs (recorded as a human lap).
  const k = race.karts[0];
  for (let t = 0; t < 300 && !k.bestGhost; t += 1 / 120) {
    race.drivers[0].think(1 / 120, track, race.karts, 0);
    const inp = { ...k.input };
    race.update(1 / 120, () => inp);
  }
  assert.ok(k.bestGhost, 'a lap was recorded');
  const g = { slot: 0, t: k.bestGhost.t, s: k.bestGhost.s };
  const best = Math.min(...k.lapTimes);
  assert.deepEqual(checkGhost(g, 'alpine', best), { ok: true });
  assert.equal(checkGhost(g, 'alpine', best - 1).error, 'ghost_time');
  assert.equal(checkGhost({ ...g, s: g.s.slice(0, g.s.length / 2) }, 'alpine', best).error, 'ghost_samples');
  const tele = [...g.s]; tele[300] += 400; // one sample 40 m off
  assert.ok(['ghost_jump', 'ghost_off_track'].includes(checkGhost({ ...g, s: tele }, 'alpine', best).error));
  assert.equal(checkGhost(g, 'meadow', best).error === undefined, false, 'wrong track is refused');
  assert.equal(checkGhost({ ...g, s: [1, 2] }, 'alpine', best).error, 'bad_ghost');
});

test('custom cup: race list cleaned; cup result checked against the chosen races', async () => {
  const { cleanRaces, cupDef, checkCup, MAX_RACES } = await import('../src/shared/results.js');
  const { cleanGameOpts } = await import('../src/shared/game-opts.js');
  assert.deepEqual(cleanRaces('city, snow,nope, city'), ['city', 'snow', 'city']);
  assert.equal(cleanRaces([]), null);
  assert.equal(cleanRaces(Array(40).fill('meadow')).length, MAX_RACES);
  assert.deepEqual(cleanGameOpts({ mode: 'custom', races: ['snow', 'meadow'] }), { mode: 'custom', races: ['snow', 'meadow'] });
  assert.deepEqual(cupDef({ id: 'custom', tracks: ['lagoon'] }), { name: 'Custom Cup', tracks: ['lagoon'] });
  assert.equal(cupDef({ id: 'custom', tracks: ['x'] }), null);
  assert.equal(cupDef({ id: 'toString' }), null);
  const players = [{ name: 'A', color: '#f00' }, null, null, null];
  const ok = checkCup({ id: 'custom', tracks: ['snow', 'city'], points: [20, 14, 10, 6] }, ['meadow', 'snow', 'city'], players);
  assert.ok(ok.ok && ok.cup.name === 'Custom Cup' && ok.cup.entries[0].name === 'A');
  assert.equal(checkCup({ id: 'custom', tracks: ['snow', 'city'], points: [20, 14, 10, 6] }, ['city', 'snow'], players).error, 'cup_races_missing');
});
