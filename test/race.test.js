import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TrackPath, TRACKS } from '../src/game/track.js';
import { RaceLogic } from '../src/game/race-logic.js';
import { layoutViewports } from '../src/game/game-layout.js';
import { RACE, RECOVERY } from '../src/game/tuning.js';

const track = new TrackPath();
const seeded = (s = 1) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const run = (race, inputFor = () => ({}), max = 400) => { let t = 0; while (race.state !== 'finished' && t < max) { race.update(1 / 60, inputFor); t += 1 / 60; } return t; };

for (const [id, def] of Object.entries(TRACKS)) {
  test(`${def.name}: separate parts are far apart, road never below ground, CPUs finish`, () => {
    const t = new TrackPath(def);
    let min = Infinity;
    for (let i = 0; i < t.n; i += 4) for (let j = 0; j < t.n; j += 4) {
      const gap = Math.min(Math.abs(i - j), t.n - Math.abs(i - j)) * t.ds;
      if (gap > 120) min = Math.min(min, Math.hypot(t.x[i] - t.x[j], t.z[i] - t.z[j]));
    }
    assert.ok(min > 2 * 13.6 + 5, `closest approach ${min}`);
    assert.ok(Math.min(...t.y) >= 0, 'road height never below 0 (it would sink under the ground)');
    const race = new RaceLogic(t, { laps: 2, difficulty: 'normal', humans: new Set(), rng: seeded(5) });
    run(race);
    assert.ok(race.karts.every((k) => k.finished), `${id}: all CPUs finished`);
  });
}

for (const difficulty of ['easy', 'normal', 'hard', 'expert']) {
  test(`4 CPU karts finish a 3-lap race on ${difficulty} without getting stuck`, () => {
    const race = new RaceLogic(track, { laps: 3, difficulty, humans: new Set(), rng: seeded() });
    let respawns = 0;
    const origRespawn = race.respawn.bind(race);
    race.respawn = (k) => { respawns++; origRespawn(k); };
    run(race);
    assert.equal(race.state, 'finished');
    assert.ok(race.karts.every((k) => k.finished));
    assert.ok(respawns <= 1, `respawns ${respawns}`);
    const times = race.results().map((r) => r.time);
    assert.ok(times.every((t, i) => i === 0 || t >= times[i - 1]), 'positions follow finish times');
  });
}

test('harder CPUs are faster', () => {
  const avg = (d) => { const r = new RaceLogic(track, { laps: 2, difficulty: d, humans: new Set(), rng: seeded() }); run(r); return r.results().reduce((a, x) => a + x.time, 0) / 4; };
  const e = avg('easy'), n = avg('normal'), h = avg('hard'), x = avg('expert');
  assert.ok(e > n && n > h && h > x, `${e} ${n} ${h} ${x}`);
});

test('a human kart is driven by its inputs; a disconnected human is driven by the CPU', () => {
  const race = new RaceLogic(track, { laps: 1, difficulty: 'normal', humans: new Set([0]), rng: seeded() });
  run(race, (slot) => ({ steer: 0, accel: false, brake: false, drift: false }), 6);
  const k0 = race.karts[0];
  assert.equal(k0.cpuControl, false);
  assert.equal(k0.input.accel, false, 'the human input (no throttle) is used');
  assert.ok(k0.dist < 30, `idle human kart only got bumped a little (${k0.dist.toFixed(1)} m)`);
  race.setHumanControl(0, false);
  run(race, () => ({}), 40);
  assert.ok(race.karts[0].dist > 100, 'CPU drove the disconnected player\'s kart');
});

test('race ends 20 s (RACE.finishGrace) after the first finisher even if a human never finishes', () => {
  const race = new RaceLogic(track, { laps: 1, difficulty: 'normal', humans: new Set([0]), rng: seeded() });
  const t = run(race, () => ({ steer: 0, accel: false, brake: false, drift: false }), 200);
  assert.equal(race.state, 'finished');
  assert.ok(t < 3 + 45 + 45, String(t));
  assert.equal(race.karts[0].finished, false);
});

test('split-screen layouts', () => {
  assert.equal(layoutViewports(1, 1600, 900).views.length, 1);
  assert.deepEqual(layoutViewports(2, 1600, 900, false).views.map((v) => v[3]), [900, 900]);
  assert.ok(layoutViewports(2, 1600, 900, true).views[0][3] < 450);
  const three = layoutViewports(3, 1600, 900);
  assert.equal(three.views.length, 3);
  assert.ok(three.spare);
  assert.equal(layoutViewports(4, 1600, 900).views.length, 4);
});

test('grid: given an order, the first slot starts on pole and the rest line up behind it', () => {
  const race = new RaceLogic(track, { laps: 1, humans: new Set([0, 1]), grid: [3, 1, 0, 2], rng: seeded() });
  const byDist = [...race.karts].sort((a, b) => b.dist - a.dist).map((k) => k.slot);
  assert.deepEqual(byDist, [3, 1, 0, 2]);
  assert.deepEqual(race.order.map((k) => k.slot), [3, 1, 0, 2], 'positions match the grid before the start');
});

test('time trial: only the players race; CPU cars are out of the race, items off', () => {
  const race = new RaceLogic(track, { laps: 1, humans: new Set([0, 2]), trial: true, rng: seeded() });
  assert.deepEqual(race.racers.map((k) => k.slot), [0, 2]);
  assert.equal(race.items, null);
  const inp = { steer: 0, accel: true, brake: false, drift: false };
  for (let t = 0; t < 10; t += 1 / 120) race.update(1 / 120, () => inp);
  assert.ok(race.karts[1].out && race.karts[1].x === 1e6, 'CPU kart not simulated');
  assert.deepEqual(race.results().map((x) => x.slot).sort(), [0, 2]);
  assert.ok(race.order.every((k) => k.human));
});

test('CPUs off: only the players race, items stay on, item odds use the real field size', () => {
  const race = new RaceLogic(track, { laps: 1, humans: new Set([1, 3]), difficulty: 'off', rng: seeded() });
  assert.deepEqual(race.racers.map((k) => k.slot), [1, 3]);
  assert.ok(race.items, 'items still on');
  const inp = { steer: 0, accel: true, brake: false, drift: false };
  for (let t = 0; t < 10; t += 1 / 120) race.update(1 / 120, () => inp);
  assert.ok(race.karts[0].out && race.karts[0].x === 1e6 && race.karts[2].out, 'CPU karts not simulated');
  assert.deepEqual(race.results().map((x) => x.slot).sort(), [1, 3]);
  assert.deepEqual(race.order.map((k) => k.position).sort(), [1, 2]);
});

// ---- race-end countdown, stuck cars, resets ----
const GAS = { steer: 0, accel: true, brake: false, drift: false };
const IDLE = { steer: 0, accel: false, brake: false, drift: false };
const DT = 1 / 120;
/** A running race with players in `humans`; everyone else out. */
function started(humans, opts = {}) {
  const race = new RaceLogic(track, { laps: 3, humans: new Set(humans), difficulty: 'off', items: false, rng: seeded(), ...opts });
  while (race.state === 'countdown') race.update(DT, () => IDLE);
  race.events.length = 0;
  return race;
}
const step = (race, input, sec) => { for (let t = 0; t < sec; t += DT) race.update(DT, input); };
/** Hold a car on one spot, as if something blocked it. */
const pinned = (race, slot, input, sec) => {
  const k = race.karts[slot], { x, z } = k;
  for (let t = 0; t < sec && !race.events.some((e) => e.type === 'respawn'); t += DT) { race.update(DT, input); if (!race.events.some((e) => e.type === 'respawn')) { k.x = x; k.z = z; k.speed = 0; } }
};

test('race end: endsIn counts 20 -> 0 from the first finisher only, then the race closes once', () => {
  const race = started([0, 1, 2]);
  assert.equal(race.endsIn, null);
  const finish = (slot) => { const k = race.karts[slot]; k.dist = race.L * 3 - 0.01; k.maxCp = 24; k.lap = 3; k.speed = 30; k.prevS = k.s; };
  const drive = (s) => (race.karts[s].finished || s === 0 || s === 1 ? GAS : IDLE);
  finish(0); step(race, drive, 0.3);
  assert.ok(race.karts[0].finished, 'first car finished');
  const at = race.firstFinish;
  assert.ok(race.endsIn > 19.5 && race.endsIn <= 20);
  step(race, drive, 8);
  const before = race.endsIn;
  finish(1); step(race, drive, 0.3);
  assert.ok(race.karts[1].finished);
  assert.equal(race.firstFinish, at, 'a second finisher does not restart the countdown');
  assert.ok(Math.abs(before - race.endsIn - 0.3) < 0.02, 'it just runs on');
  const seen = new Set();
  while (race.state === 'racing') { seen.add(Math.ceil(race.endsIn)); race.update(DT, drive); }
  assert.ok(seen.has(1) && Math.abs(race.time - at - RACE.finishGrace) < 0.05, `closed ${(race.time - at).toFixed(2)} s after the first finisher`);
  assert.equal(race.endsIn, null);
  assert.equal(race.events.filter((e) => e.type === 'raceOver').length, 1);
});

test('stuck: GAS held without getting anywhere warns, then resets by itself; a moving, braking or idle car is left alone', () => {
  const race = started([0]);
  const k = race.karts[0];
  step(race, () => GAS, 3);
  assert.equal(k.stuckIn, null, 'driving is not stuck');
  pinned(race, 0, () => IDLE, 12);
  assert.equal(race.events.length, 0, 'waiting is not stuck');
  pinned(race, 0, () => ({ ...IDLE, brake: true }), 12);
  assert.equal(race.events.length, 0, 'braking is not stuck');
  pinned(race, 0, () => GAS, RECOVERY.warnTime + 0.5);
  assert.ok(k.stuckIn > 0 && k.stuckIn <= RECOVERY.autoTime - RECOVERY.warnTime, 'warning with a countdown first');
  pinned(race, 0, () => IDLE, 2);
  assert.equal(k.stuckIn, null, 'letting go of GAS calls it off');
  k.heading += 2; const { dist, lap } = k;
  pinned(race, 0, () => GAS, RECOVERY.autoTime + 0.5);
  const e = race.events.find((x) => x.type === 'respawn');
  assert.ok(e?.auto, 'reset by itself');
  assert.ok(k.dist <= dist && k.dist > dist - 10 && k.lap === lap, 'progress kept, no ground gained');
  const p = track.pointAt(track.wrapS(k.dist), 0);
  assert.ok(Math.cos(k.heading - Math.atan2(p.tx, p.tz)) > 0.99, 'faces the right way');
  race.events.length = 0;
  step(race, () => GAS, RECOVERY.hold - 0.1);
  assert.ok(Math.abs(k.speed) < 0.5, 'stands still for a moment');
  step(race, () => GAS, 2);
  assert.ok(k.speed > 10, 'and then drives again');
});

test('reset button: never gains ground, clears boosts, keeps coins and place, lands clear of other cars, has a cooldown', () => {
  const race = started([0, 1, 2, 3], { items: true });
  step(race, () => GAS, 4);
  const k = race.karts[0];
  // Everyone right where the reset would put the car
  race.karts.slice(1).forEach((o, i) => { const p = track.pointAt(track.wrapS(k.dist - 4), [0, -4, 4][i]); o.x = p.x; o.z = p.z; });
  k.boostT = 1; k.coins = 5; k.item = 'rocket';
  const { dist, maxCp } = k;
  assert.equal(race.requestReset(0), true);
  assert.ok(k.dist < dist && k.maxCp === maxCp);
  assert.equal(k.boostT, 0); assert.equal(k.speed, 0); assert.equal(k.coins, 5); assert.equal(k.item, 'rocket');
  for (const o of race.karts.slice(1)) assert.ok(Math.hypot(o.x - k.x, o.z - k.z) >= RECOVERY.clearance, 'not inside another car');
  assert.ok(Math.abs(k.lat) < 8, 'on the road');
  assert.equal(race.requestReset(0), false, 'cooldown');
  k.resetCd = 0; k.spinT = 1;
  assert.equal(race.requestReset(0), false, 'no escaping a hit');
  k.spinT = 0; k.finished = true;
  assert.equal(race.requestReset(0), false, 'not after the finish');
});

test('resetting over and over is slower than driving', () => {
  const far = (every) => { const race = started([0]); let t = 0, next = every; while (t < 6) { race.update(DT, () => ({ ...GAS, steer: 0 })); t += DT; if (t > next) { race.karts[0].resetCd = 0; race.requestReset(0); next += every; } } return race.karts[0].dist; };
  assert.ok(far(2) < far(99) * 0.6);
});
