import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Kart } from '../src/game/kart.js';
import { CAR_TYPES, cleanCar } from '../src/shared/config.js';
import { TrackPath, TRACKS } from '../src/game/track.js';
import { RaceLogic } from '../src/game/race-logic.js';
import { RACE } from '../src/game/tuning.js';

const flat = { tx: [0], tz: [1], nearest: () => ({ i: 0, s: 0, lat: 0, y: 0, tx: 0, tz: 1, slope: 0 }) };
function drive(car, secs, steer = 0) {
  const k = new Kart(0); k.hint = 0; k.car = CAR_TYPES[car];
  k.input = { steer: 0, accel: true, brake: false, drift: false };
  for (let t = 0; t < 8; t += 1 / 120) k.update(1 / 120, flat);
  k.input.steer = steer;
  for (let t = 0; t < secs; t += 1 / 120) k.update(1 / 120, flat);
  return k;
}

test('car types: speed is fastest on a straight, grip turns tightest and slides least', () => {
  const top = Object.fromEntries(Object.keys(CAR_TYPES).map((c) => [c, drive(c, 0).speed]));
  assert.ok(top.speed > top.balanced && top.balanced > top.grip, JSON.stringify(top));
  const turn = Object.fromEntries(Object.keys(CAR_TYPES).map((c) => {
    const k = new Kart(0); k.hint = 0; k.car = CAR_TYPES[c];
    k.input = { steer: 0, accel: true, brake: false, drift: false };
    for (let t = 0; t < 8; t += 1 / 120) k.update(1 / 120, flat);
    const h0 = k.heading; k.input.steer = 1;
    let slide = 0;
    for (let t = 0; t < 1; t += 1 / 120) { k.update(1 / 120, flat); slide = Math.max(slide, Math.abs(k.slide)); }
    return [c, { turned: Math.abs(k.heading - h0), slide }];
  }));
  assert.ok(turn.grip.turned > turn.balanced.turned && turn.balanced.turned > turn.speed.turned, JSON.stringify(turn));
  assert.ok(turn.grip.slide < turn.speed.slide, 'grip car slides less');
  assert.equal(cleanCar('rocket-car'), 'balanced');
  assert.equal(cleanCar('speed'), 'speed');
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
