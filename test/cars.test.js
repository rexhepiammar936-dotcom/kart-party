import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Kart, collideKarts } from '../src/game/kart.js';
import { KARTS, kartStats } from '../src/shared/config.js';
import { TrackPath, TRACKS } from '../src/game/track.js';
import { RaceLogic } from '../src/game/race-logic.js';
import { RACE } from '../src/game/tuning.js';

const DT = 1 / 120, IDS = Object.keys(KARTS);
const flat = (lat = 0) => ({ tx: [0], tz: [1], nearest: () => ({ i: 0, s: 0, lat, y: 0, tx: 0, tz: 1, slope: 0 }) });
const make = (id, slot = 0) => { const k = new Kart(slot); k.hint = 0; k.spec = KARTS[id]; k.input = { steer: 0, accel: true, brake: false, drift: false }; return k; };
const run = (k, secs, track = flat()) => { for (let t = 0; t < secs; t += DT) k.update(DT, track); return k; };

test('every kart has its own driving and one special ability', () => {
  assert.equal(new Set(IDS.map((id) => KARTS[id].special)).size, IDS.length);
  assert.equal(new Set(IDS.map((id) => kartStats(id).join())).size, IDS.length);
  for (const id of IDS) for (const [, v] of kartStats(id)) assert.ok(v >= 1 && v <= 5);
  const top = Object.fromEntries(IDS.map((id) => [id, run(make(id), 9).speed]));
  assert.equal(IDS.reduce((a, b) => (top[a] > top[b] ? a : b)), 'retro', JSON.stringify(top));
  const start = Object.fromEntries(IDS.map((id) => [id, run(make(id), 1).speed]));
  assert.equal(IDS.reduce((a, b) => (start[a] > start[b] ? a : b)), 'compact', JSON.stringify(start));
});

test('special abilities do what they say', () => {
  const drift = (id) => { const k = run(make(id), 4); k.input.steer = 1; k.input.drift = true; run(k, 0.8); return k.driftCharge; };
  assert.ok(drift('classic') > drift('monster') * 1.2, 'Clubman: drifts charge faster');
  const boost = (id) => { const k = run(make(id), 4); k.boostT = 1; let t = 0; while (k.boostT > 0) { k.update(DT, flat()); t += DT; } return t; };
  assert.ok(boost('ion') > boost('classic') * 1.25, 'Ion: boosts last longer');
  const bend = (id) => { const k = run(make(id), 9), v = k.speed; k.input.steer = 1; return run(k, 1).speed / v; };
  assert.ok(IDS.every((id) => id === 'apex' || bend('apex') > bend(id)), 'Apex: keeps the most speed in a corner');
  const grass = (id) => run(make(id), 6, flat(10)).speed;
  assert.ok(grass('monster') > grass('classic') * 1.6, 'Boulder: fast on grass');
  const a = make('monster'), b = make('classic', 1); a.speed = 20; b.z = 4; collideKarts([a, b]);
  assert.ok(20 - a.speed < b.speed, 'Boulder: shoves the other kart more than itself');
  const spin = (id) => { const k = make(id); k.spinOut(1.5); let t = 0; while (k.spinT > 0) { k.update(DT, flat()); t += DT; } return t; };
  assert.ok(spin('compact') < spin('classic') * 0.75, 'Peanut: recovers sooner');
});

test('Duchess is pulled along behind another kart, the others are not', () => {
  const race = new RaceLogic(new TrackPath(TRACKS.meadow), { humans: new Set([0, 1]), designs: ['retro', 'classic', 'ion', 'apex'], items: false });
  const [d, c] = race.karts; race.state = 'racing';
  d.place(race.track, 60, 0); c.place(race.track, 72, 0); d.speed = c.speed = 30;
  for (let t = 0; t < 1; t += DT) race.slipstream(d, DT);
  assert.ok(d.tow > 0.9);
  c.place(race.track, 72, 5); c.speed = 30;
  for (let t = 0; t < 2; t += DT) race.slipstream(d, DT);
  assert.equal(d.tow, 0, 'not beside it');
  for (let i = 0; i < 240; i++) race.update(DT, () => ({ steer: 0, accel: true }));
  assert.equal(c.tow, 0);
});

test('equal karts: everybody drives the same normal kart, without abilities', () => {
  const race = new RaceLogic(new TrackPath(TRACKS.meadow), { humans: new Set([0]), designs: ['retro', 'monster', 'compact', 'ion'], equal: true });
  for (const k of race.karts) assert.deepEqual(k.spec, { top: 1, accel: 1, grip: 1, steer: 1 });
});

test('no kart is simply the best: a clean race takes about as long in each', () => {
  for (const id of ['meadow', 'city', 'volcano']) {
    const track = new TrackPath(TRACKS[id]);
    const time = Object.fromEntries(IDS.map((design) => {
      const r = new RaceLogic(track, { humans: new Set([0]), difficulty: 'off', items: false, laps: 2, designs: [design], rng: () => 0.5 }), k = r.karts[0];
      r.drivers[0].setDifficulty('expert');
      for (let i = 0; i < 120 * 200 && !k.finished; i++) { k.cpuControl = true; r.update(DT, () => ({})); }
      return [design, k.finishTime];
    }));
    for (const design of IDS) assert.ok(Math.abs(time[design] / time.classic - 1) < 0.045, `${id}: ${JSON.stringify(time)}`);
  }
});

test('catch-up: a player far behind gets up to +8 % top speed, nobody else does, and only when switched on', () => {
  const track = new TrackPath(TRACKS.meadow);
  for (const on of [true, false]) {
    const race = new RaceLogic(track, { humans: new Set([0, 1]), catchUp: on, rng: () => 0.5 });
    const go = { steer: 0, accel: true, brake: false, drift: false };
    for (let t = 0; t < 4; t += 1 / 120) race.update(1 / 120, () => go);
    race.karts[0].dist += 400; // far ahead
    race.update(1 / 120, () => go);
    if (on) {
      assert.equal(race.karts[0].catchUp, 1, 'leader gets nothing');
      assert.ok(race.karts[1].catchUp > 1.07 && race.karts[1].catchUp <= 1 + RACE.catchUpMax + 1e-9, `behind: ${race.karts[1].catchUp}`);
      assert.equal(race.karts[2].catchUp, 1, 'CPUs get nothing');
    } else {
      assert.ok(race.karts.every((k) => k.catchUp === 1));
    }
  }
});
