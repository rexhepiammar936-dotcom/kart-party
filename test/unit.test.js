import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wheelAngle, angleToSteer } from '../src/controller/tilt.js';
import { InputSender, quantiseSteer } from '../src/shared/input-sender.js';
import { projectedHours, worstCaseRate, DEFAULT_NET, clampNet, ROOM_CODE_RE } from '../src/shared/config.js';

test('room code alphabet excludes confusing characters', () => {
  assert.ok(ROOM_CODE_RE.test('ABCD'));
  for (const bad of ['ABCO', 'AB1D', 'ILAB', 'abcd', 'ABCDE', 'AB0D']) assert.ok(!ROOM_CODE_RE.test(bad), bad);
});

test('tilt: upright landscape phone reads 0°, wheel turns have the right sign', () => {
  // Landscape (screen angle 90): device +x is screen-up. Upright phone: beta 0, gamma -90.
  assert.ok(Math.abs(wheelAngle(0, -90, 90)) < 1e-6);
  // Turn clockwise (right) by ~20°: the device top (on the left) rises, world-up gains a device +y part -> beta positive.
  assert.ok(wheelAngle(20, -90, 90) > 15);
  assert.ok(wheelAngle(-20, -90, 90) < -15);
  // Other landscape direction (270): device -x is screen-up. Upright: gamma +90.
  assert.ok(Math.abs(wheelAngle(0, 90, 270)) < 1e-6);
  // Here the device top is on the right, so turning right lowers it -> beta negative.
  assert.ok(wheelAngle(-20, 90, 270) > 15);
  // Tilted back 45° (lying more flat) still gives a sensible reading.
  assert.ok(Math.abs(wheelAngle(0, -45, 90)) < 1e-6);
  // Flat on a table: no usable reading.
  assert.equal(wheelAngle(0, 0, 90), null);
});

test('angleToSteer: dead zone, sensitivity, clamp', () => {
  assert.equal(angleToSteer(2, 0, 1, 3), 0);
  assert.equal(angleToSteer(90, 0, 1, 3), 1);
  assert.equal(angleToSteer(-90, 0, 1, 3), -1);
  assert.ok(angleToSteer(10, 0, 2, 0) > angleToSteer(10, 0, 1, 0));
  assert.ok(Math.abs(angleToSteer(10, 10, 1, 0)) < 1e-9); // calibration offset
});

function fakeClock() { let t = 0; return { now: () => t, advance: (ms) => { t += ms; } }; }

test('InputSender: noisy steering is capped at steerHz', () => {
  const clk = fakeClock(); const out = [];
  const s = new InputSender({ net: DEFAULT_NET, send: (m) => out.push(m), now: clk.now });
  for (let i = 0; i < 500; i++) { s.setSteer(Math.sin(i / 3)); s.tick(); clk.advance(20); } // 10 s
  const n = out.filter((m) => m !== 'ping').length;
  assert.ok(n <= 10 * 10 + 10, `sent ${n}`); // 10 Hz + initial burst allowance
  assert.ok(n >= 80, `sent ${n}`);
});

test('InputSender: unchanged steering sends only heartbeats', () => {
  const clk = fakeClock(); const out = [];
  const s = new InputSender({ net: DEFAULT_NET, send: (m) => out.push(m), now: clk.now });
  s.setSteer(0.3);
  for (let i = 0; i < 500; i++) { s.tick(); clk.advance(20); } // 10 s
  assert.equal(out.filter((m) => m !== 'ping').length, 1);
  assert.ok(out.filter((m) => m === 'ping').length >= 4);
});

test('InputSender: buttons are sent immediately with current steering', () => {
  const clk = fakeClock(); const out = [];
  const s = new InputSender({ net: DEFAULT_NET, send: (m) => out.push(m), now: clk.now });
  s.setSteer(-0.5);
  s.setButtons(5);
  const m = JSON.parse(out[0]);
  assert.deepEqual([m[0], m[2], m[3]], ['i', quantiseSteer(-0.5), 5]);
  s.setButtons(4); s.setButtons(5); s.setButtons(4);
  assert.equal(out.length, 4); // never delayed
});

test('InputSender: seq numbers increase', () => {
  const clk = fakeClock(); const out = [];
  const s = new InputSender({ net: DEFAULT_NET, send: (m) => out.push(m), now: clk.now });
  s.setButtons(1); s.setButtons(0); s.setButtons(1);
  const seqs = out.map((x) => JSON.parse(x)[1]);
  assert.deepEqual(seqs, [1, 2, 3]);
});

test('budget maths: default settings meet 10 hours even in the worst case', () => {
  assert.equal(worstCaseRate(DEFAULT_NET), 43);
  assert.ok(projectedHours(43) >= 10, String(projectedHours(43)));
  assert.ok(projectedHours(50) >= 10, String(projectedHours(50)));
});

test('clampNet keeps admin settings in safe ranges', () => {
  assert.deepEqual(clampNet({ steerHz: 99, steerThreshold: 0, tvHz: 'x' }), { steerHz: 50, steerThreshold: 1, tvHz: 3 });
});

test('tilt centring: only when steady, middle reading, works across ±180', async () => {
  const { steadyCenter, angleDiff, angleToSteer } = await import('../src/controller/tilt.js');
  const at = (list) => list.map((a, i) => ({ t: 1000 + i * 50, a }));
  // steady around 10°: centre is the middle reading
  assert.equal(steadyCenter(at([9, 10, 11, 10, 10, 9.5, 10.5, 10, 10, 10]), 1450), 10);
  // still turning (spread 20°): no centre
  assert.equal(steadyCenter(at([0, 2, 4, 6, 8, 10, 12, 14, 16, 20]), 1450), null);
  // too few readings: no centre
  assert.equal(steadyCenter(at([10, 10]), 1050), null);
  // steady around 180° (readings flip between 179 and -179): centre near ±180, not 0
  const c = steadyCenter(at([179, -179, 179.5, -179.5, 180, -180, 179, -179]), 1350);
  assert.ok(Math.abs(Math.abs(c) - 180) < 2, `got ${c}`);
  // steering across the wrap: 5° right of a 178° centre is -177
  assert.equal(angleDiff(178, -177), 5);
  assert.ok(angleToSteer(-177, 178, 1, 0) > 0.1);
  assert.equal(angleToSteer(179, 178, 1, 3), 0); // inside the dead zone
});

test('clampNet: steering Hz takes any number from 0.5 to 50, with one decimal', () => {
  assert.equal(clampNet({ steerHz: 17 }).steerHz, 17);
  assert.equal(clampNet({ steerHz: 7.25 }).steerHz, 7.3);
  assert.equal(clampNet({ steerHz: 0.1 }).steerHz, 0.5);
  assert.equal(clampNet({ steerHz: 500 }).steerHz, 50);
});

test('InputSender: steering keeps to an odd rate like 23.5 Hz on average (ticks every 20 ms)', () => {
  const clk = fakeClock(); const out = [];
  const s = new InputSender({ net: { steerHz: 23.5, steerThreshold: 1, tvHz: 3 }, send: (m) => out.push(m), now: clk.now });
  for (let i = 0; i < 500; i++) { s.setSteer(i % 2 ? 0.9 : -0.9); s.tick(); clk.advance(20); } // 10 s of hard wiggling
  const perSec = out.filter((m) => m !== 'ping').length / 10;
  assert.ok(Math.abs(perSec - 23.5) < 1.2, `got ${perSec} per second`);
});
