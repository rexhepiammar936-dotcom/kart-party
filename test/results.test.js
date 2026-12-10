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
