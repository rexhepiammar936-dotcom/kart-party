import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TrackPath } from '../src/game/track.js';
import { Kart, collideKarts } from '../src/game/kart.js';
import { TRACK, KART } from '../src/game/tuning.js';

const track = new TrackPath();
const step = (karts, secs, inputs = {}) => {
  for (let t = 0; t < secs; t += 1 / 120) {
    for (const k of karts) { Object.assign(k.input, inputs[k.slot] || {}); k.update(1 / 120, track); }
    collideKarts(karts);
    for (const k of karts) k.constrain(track);
  }
};

test('head-on crash: karts bounce apart, never pass through each other', () => {
  const a = new Kart(0), b = new Kart(1);
  a.place(track, 100, 0); b.place(track, 112, 0);
  b.heading += Math.PI;
  a.speed = 20; b.speed = 20;
  let minGap = Infinity;
  for (let i = 0; i < 120; i++) { step([a, b], 1 / 120); minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.z - b.z)); }
  assert.ok(minGap > KART.halfLength * 2 - 0.6, `min gap ${minGap}`);
  assert.ok(a.speed < 5 && b.speed < 5, `speeds after: ${a.speed.toFixed(1)} ${b.speed.toFixed(1)}`);
  assert.ok(a.bump > 0 && b.bump > 0, 'both feel the hit');
  // they end up moving apart
  const dvx = b.vx - a.vx, dvz = b.vz - a.vz, nx = b.x - a.x, nz = b.z - a.z;
  assert.ok(dvx * nx + dvz * nz >= 0);
});

test('rear-ending pushes the kart in front forward', () => {
  const a = new Kart(0), b = new Kart(1);
  a.place(track, 100, 0); b.place(track, 106, 0);
  a.speed = 25; b.speed = 5;
  step([a, b], 0.6);
  assert.ok(b.speed > 10, `front kart sped up to ${b.speed.toFixed(1)}`);
  assert.ok(a.speed < 25);
});

test('a side hit on the rear spins the kart that was hit', () => {
  const a = new Kart(0), b = new Kart(1);
  a.place(track, 100, 0);             // victim, standing still
  b.place(track, 100 - 1.2, -6);      // attacker beside a's rear, aimed across the track at it
  b.heading = a.heading - Math.PI / 2; // facing right (toward a)
  b.speed = 18;
  const h0 = a.heading;
  step([a, b], 0.5);
  assert.ok(Math.abs(a.heading - h0) > 0.1, `victim turned by ${(a.heading - h0).toFixed(2)} rad`);
  assert.ok(Math.abs(a.slide) > 0.1 || Math.hypot(a.vx, a.vz) > 1, 'victim pushed sideways');
});

test('glancing wall hit: slides along keeping most speed; head-on: big speed loss', () => {
  const k = new Kart(0);
  k.place(track, 60, 0);
  k.place(track, 60, TRACK.wallHalf - 3); // close to the right wall
  k.heading -= 0.3;                       // aimed slightly into it
  k.speed = 28; k.boostT = 0.6;           // boost so the grass speed limit doesn't hide the result
  let hit = false;
  for (let i = 0; i < 120 && !hit; i++) { step([k], 1 / 120, { 0: { accel: true } }); hit = k.bump > 0 || Math.abs(k.lat) > TRACK.wallHalf - 1.2; }
  step([k], 0.1, { 0: { accel: true } });
  assert.ok(hit, 'reached the wall');
  assert.ok(Math.abs(k.lat) <= TRACK.wallHalf, 'stays inside the barrier');
  assert.ok(Math.hypot(k.vx, k.vz) > 20, `glancing hit kept speed ${Math.hypot(k.vx, k.vz).toFixed(1)}`);
  const fwdAlong = Math.sin(k.heading) * track.tx[k.hint] + Math.cos(k.heading) * track.tz[k.hint];
  assert.ok(fwdAlong > 0.97, 'kart turned to run along the wall');

  const h = new Kart(1);
  h.place(track, 60, 0);
  h.heading -= Math.PI / 2; // straight at the right wall
  h.speed = 25;
  step([h], 1.0);
  assert.ok(Math.abs(h.lat) <= TRACK.wallHalf, 'stays inside the barrier');
  assert.ok(Math.abs(h.speed) < 8, `head-on hit stopped it (${h.speed.toFixed(1)})`);
});

test('grip: a sideways knock dies out quickly on asphalt, more slowly on grass', () => {
  const road = new Kart(0); road.place(track, 60, 0); road.speed = 20; road.slide = 8;
  step([road], 0.3, { 0: { accel: true } });
  const grass = new Kart(1); grass.place(track, 60, 10); grass.speed = 20; grass.slide = 8;
  step([grass], 0.3, { 1: { accel: true } });
  assert.ok(Math.abs(road.slide) < 1, `road slide ${road.slide.toFixed(2)}`);
  assert.ok(Math.abs(grass.slide) > Math.abs(road.slide));
});

test('a 4-car pile-up (cars overlapping at the start) never leaves cars stuck inside each other', () => {
  const ks = [0, 1, 2, 3].map((i) => { const k = new Kart(i); k.place(track, track.length - 6 - i * KART.halfLength * 1.7, (i % 2 ? 1 : -1) * 1.2); return k; });
  step(ks, 3, { 0: { accel: true, steer: 0.04 }, 1: { accel: true, steer: -0.04 }, 2: { accel: true }, 3: { accel: true } });
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
    assert.ok(Math.hypot(ks[i].x - ks[j].x, ks[i].z - ks[j].z) > 1.2, `karts ${i} and ${j} overlap`);
  }
  assert.ok(ks.every((k) => k.speed > 5), 'everyone keeps moving (some may be recovering on the grass)');
});

// Open flat ground with no walls, for pure handling tests.
const flat = { tx: [0], tz: [1], nearest: () => ({ i: 0, s: 0, lat: 0, y: 0, tx: 0, tz: 1, slope: 0 }) };
const runFlat = (k, secs) => { for (let t = 0; t < secs; t += 1 / 120) k.update(1 / 120, flat); };

test('turning never makes a car faster than driving straight', () => {
  const speedWith = (steer) => {
    const k = new Kart(0); k.hint = 0;
    k.input = { steer: 0, accel: true, brake: false, drift: false };
    runFlat(k, 8);
    k.input.steer = steer;
    let max = 0;
    for (let t = 0; t < 4; t += 1 / 120) { k.update(1 / 120, flat); max = Math.max(max, Math.hypot(k.vx, k.vz)); }
    return { max, end: Math.hypot(k.vx, k.vz) };
  };
  const straight = speedWith(0);
  for (const steer of [0.3, 0.6, 1, -1]) {
    const t = speedWith(steer);
    assert.ok(t.max <= straight.max + 0.05, `steer ${steer}: max ${t.max.toFixed(2)} vs straight ${straight.max.toFixed(2)}`);
    assert.ok(t.end < straight.end, `steer ${steer}: holding a turn costs some speed`);
  }
});

test('drift: the rear swings out of the turn, the nose points into it, and it pays out a boost', () => {
  for (const dir of [1, -1]) {
    const k = new Kart(0); k.hint = 0;
    k.input = { steer: 0, accel: true, brake: false, drift: false };
    runFlat(k, 8);
    const v0 = Math.hypot(k.vx, k.vz);
    k.input.steer = 0.8 * dir; k.input.drift = true;
    runFlat(k, 2.6);
    assert.ok(k.drifting, 'still drifting');
    assert.ok(Math.sign(k.slide) === -dir, `slides toward the outside (slide ${k.slide.toFixed(2)})`);
    assert.ok(Math.sign(k.visYaw - k.heading) === -dir, 'body turned into the turn');
    assert.ok(Math.hypot(k.vx, k.vz) > v0 * 0.75, 'keeps most of its speed');
    assert.ok(k.driftLevel >= 2, `mini-turbo charged (level ${k.driftLevel})`);
    k.input.drift = false; k.update(1 / 120, flat);
    assert.ok(k.boostT > 0.5, 'boost on release');
  }
});

test('drift switch: full counter-steer switches sooner than a moderate one, and the exit boost still comes', () => {
  const timeToSwitch = (steer) => {
    const k = new Kart(0); k.hint = 0;
    k.input = { steer: 0, accel: true, brake: false, drift: false }; runFlat(k, 8);
    k.input.steer = 0.8; k.input.drift = true; runFlat(k, 1.7);
    k.input.steer = steer;
    let t = 0; while (k.driftDir === 1 && t < 1) { k.update(1 / 120, flat); t += 1 / 120; }
    runFlat(k, 0.5);
    k.input.drift = false; k.update(1 / 120, flat);
    return [t, k.boostT];
  };
  const [slow, b1] = timeToSwitch(-0.55), [fast, b2] = timeToSwitch(-1);
  assert.ok(fast < slow && fast <= 0.08 && slow < 0.2, `full lock ${fast.toFixed(3)} s, moderate ${slow.toFixed(3)} s`);
  assert.ok(b1 > 0 && b2 > 0, 'the charge survives the switch and gives a boost');
});

test('drift switch: steering the other way while holding DRIFT swaps sides smoothly and keeps the charge', () => {
  for (const dir of [1, -1]) {
    const k = new Kart(0); k.hint = 0;
    k.input = { steer: 0, accel: true, brake: false, drift: false };
    runFlat(k, 8);
    k.input.steer = 0.8 * dir; k.input.drift = true;
    runFlat(k, 2.0);
    assert.ok(k.drifting && k.driftDir === dir);
    const charge = k.driftCharge, lvl = k.driftLevel;
    assert.ok(lvl >= 2);
    // Light counter-steer does NOT switch (it just widens the line)
    k.input.steer = -0.3 * dir; runFlat(k, 0.4);
    assert.equal(k.driftDir, dir, 'light counter-steer keeps the side');
    // Full counter-steer switches; driftSide swings across over several frames (no snap)
    k.input.steer = -0.9 * dir;
    const sides = []; let maxYawStep = 0, prevYaw = k.visYaw, prevSpeed = Math.hypot(k.vx, k.vz), minSpeed = Infinity;
    for (let t = 0; t < 0.8; t += 1 / 120) {
      k.update(1 / 120, flat); sides.push(k.driftSide);
      maxYawStep = Math.max(maxYawStep, Math.abs(Math.atan2(Math.sin(k.visYaw - prevYaw), Math.cos(k.visYaw - prevYaw)))); prevYaw = k.visYaw;
      minSpeed = Math.min(minSpeed, Math.hypot(k.vx, k.vz));
    }
    assert.ok(k.drifting, 'still drifting after the switch');
    assert.equal(k.driftDir, -dir, 'switched sides');
    assert.ok(k.driftCharge >= charge && k.driftLevel >= lvl, 'charge kept');
    const mid = sides.filter((s) => Math.abs(s) < 0.5).length;
    assert.ok(mid >= 4, `driftSide eased through the middle over ${mid} frames`);
    assert.ok(maxYawStep < 0.05, `body turns smoothly (max ${maxYawStep.toFixed(3)} rad/frame)`);
    assert.ok(minSpeed > prevSpeed * 0.8, 'keeps momentum through the switch');
    // Rapid flip-flopping is rate limited by the cooldown
    let switches = 0, last = k.driftDir;
    for (let t = 0; t < 2; t += 1 / 120) {
      k.input.steer = (Math.floor(t / 0.15) % 2 ? 1 : -1) * 0.9;
      k.update(1 / 120, flat);
      if (k.driftDir !== last) { switches++; last = k.driftDir; }
    }
    assert.ok(switches <= Math.ceil(2 / KART.driftSwitchCooldown), `at most one switch per ${KART.driftSwitchCooldown}s (got ${switches} in 2s)`);
    assert.ok(Number.isFinite(k.x) && Math.abs(k.yawRate) < 1, 'stable');
    k.input.drift = false; k.update(1 / 120, flat);
    assert.ok(k.boostT > 0.5, 'release pays out the boost');
  }
});
