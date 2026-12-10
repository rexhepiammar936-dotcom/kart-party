import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TrackPath, TRACKS } from '../src/game/track.js';
import { RaceLogic } from '../src/game/race-logic.js';
import { layoutViewports } from '../src/game/game-layout.js';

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
