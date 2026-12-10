// Power-up system tests (the 10 scenarios from the power-up spec, plus distribution and cleanup).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TrackPath, TRACKS } from '../src/game/track.js';
import { Kart, collideKarts } from '../src/game/kart.js';
import { ItemSystem, ITEM_DEFS, ITEM_IDS, ROLL_IDS, rollItem } from '../src/game/items.js';
import { RaceLogic } from '../src/game/race-logic.js';
import { ITEMS, KART } from '../src/game/tuning.js';

const track = new TrackPath(TRACKS.meadow);
const DT = 1 / 120;

/** Karts placed at track distances `ss` (lat 0 unless given), positions by distance, all idle. */
function setup(ss, lats = []) {
  const karts = ss.map((s, i) => { const k = new Kart(i); k.place(track, s, lats[i] || 0); k.input = { steer: 0, accel: false, brake: false, drift: false, item: false }; return k; });
  const sys = new ItemSystem(track, karts, () => 0.5);
  rankBy(karts);
  return { karts, sys };
}
function rankBy(karts) {
  [...karts].sort((a, b) => b.s - a.s).forEach((k, i) => { k.position = i + 1; });
}
/** Simple autopilot: steer toward the centre line (keeping the current lane) 12 m ahead. */
function autopilot(k) {
  const ahead = track.pointAt(k.s + 12, k.lane ?? k.lat);
  let d = Math.atan2(ahead.x - k.x, ahead.z - k.z) - k.heading;
  while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  k.input.steer = Math.max(-1, Math.min(1, -d * 2));
}
function run(karts, sys, secs, each) {
  for (let t = 0; t < secs; t += DT) {
    each?.(t);
    for (const k of karts) if (k.input.accel) autopilot(k);
    for (const k of karts) k.update(DT, track);
    collideKarts(karts);
    for (const k of karts) k.constrain(track);
    sys.update(DT, true);
  }
}
const press = (k, sys) => { k.input.item = true; sys.update(DT, true); k.input.item = false; sys.update(DT, true); };
const evs = (sys, t) => sys.events.filter((e) => e.t === t);

test('distribution: leaders get defensive items, last place gets the strong ones, repeats are rarer', () => {
  let r = 1;
  const rng = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  const count = (pos, last) => { const c = {}; for (let i = 0; i < 4000; i++) { const id = rollItem(pos, 4, rng, last); c[id] = (c[id] || 0) + 1; } return c; };
  const first = count(1), lastPlace = count(4);
  assert.ok(!first.rocket && !first.star && !first.bomb, 'the leader never gets rocket/star/bomb');
  const strong = (c) => (c.rocket || 0) + (c.star || 0) + (c.bomb || 0);
  assert.ok(strong(lastPlace) > 4000 * 0.4, `last place gets strong items often (${strong(lastPlace)})`);
  assert.ok((first.banana + first.shield + first.oil) > 4000 * 0.5, 'the leader mostly gets defensive items');
  const again = count(4, 'rocket');
  assert.ok(again.rocket < lastPlace.rocket * 0.4, `rocket after rocket is rarer (${again.rocket} vs ${lastPlace.rocket})`);
  for (const id of ITEM_IDS) {
    const d = ITEM_DEFS[id];
    assert.ok(d.id === id && d.name && d.icon && d.desc && typeof d.use === 'function' && d.duration > 0 && d.sync && d.cleanup, `${id} is fully defined`);
  }
});

test('1. one player drives through a box, gets an item after the roll, and every item does its job', () => {
  for (const id of ROLL_IDS) {
    const { karts, sys } = setup([0, 300, 500, 700]);
    const k = karts[3]; // last place, so rockets have a target
    const box = sys.boxes[1];
    k.place(track, box.s - 12, box.lat);
    k.input.accel = true;
    run(karts, sys, 2.4, () => { if (k.itemRollT > 0) k.pendingItem = id; });
    assert.equal(evs(sys, 'box').length, 1, `${id}: picked up one box`);
    assert.ok(!sys.boxes[1].active, 'box gone');
    assert.equal(k.item, id, `${id}: holding it after the roll`);
    rankBy(karts);
    assert.deepEqual(evs(sys, 'got').map((e) => e.item), [id]);
    const speed0 = k.speed;
    press(k, sys);
    if (id === 'turbo3') {
      // Three taps, one boost each
      assert.equal(k.item, 'turbo2'); assert.ok(k.boostT > 1);
      run(karts, sys, 0.6); press(k, sys); assert.equal(k.item, 'turbo1');
      run(karts, sys, 0.6); press(k, sys);
    }
    assert.equal(k.item, null, `${id}: used up`);
    assert.equal(evs(sys, 'use').length, id === 'turbo3' ? 3 : 1);
    switch (id) {
      case 'mushroom': run(karts, sys, 1); assert.ok(k.speed > speed0 + 3 && k.speed > 31, `boost: ${speed0.toFixed(1)} -> ${k.speed.toFixed(1)}`); break;
      case 'banana': case 'oil': {
        const o = sys.objects.find((x) => x.type === id);
        assert.ok(o, 'trap on track');
        let behind = o.s - k.s; if (behind > track.length / 2) behind -= track.length;
        assert.ok(behind < -2, `dropped behind (${behind.toFixed(1)} m)`);
        break;
      }
      case 'rocket': assert.equal(sys.objects.find((x) => x.type === 'rocket')?.target, karts.find((x) => x.position === k.position - 1).slot, 'rocket aims at the car one place ahead'); break;
      case 'bomb': {
        const o = sys.objects.find((x) => x.type === 'bomb');
        run(karts, sys, 0.5);
        let ahead = o.s ?? track.nearest(o.x, o.z).s;
        ahead = track.nearest(o.x, o.z).s - k.s; if (ahead < -track.length / 2) ahead += track.length;
        assert.ok(ahead > 2, `thrown ahead (${ahead.toFixed(1)} m)`);
        break;
      }
      case 'shield': assert.ok(k.shieldT > 10); break;
      case 'turbo3': assert.ok(k.boostT > 0.5); break;
      case 'snowball': assert.ok(sys.objects.some((x) => x.type === 'snowball')); break;
      case 'magnet': assert.ok(k.magnetT > 7); break;
      case 'star': assert.ok(k.starT > 6); break;
    }
  }
});

test('2. two cars reach the same box in the same step: exactly one gets it', () => {
  const { karts, sys } = setup([0, 300, 500, 700]);
  const box = sys.boxes[5];
  // Both straddle the box from either side, both within reach at the first step.
  karts[2].place(track, box.s, box.lat - 1.2); karts[3].place(track, box.s, box.lat + 1.0);
  karts[2].input.accel = karts[3].input.accel = true;
  sys.update(DT, true);
  const picks = evs(sys, 'box').filter((e) => e.box === 5); // (a car between two boxes may clear both)
  assert.equal(picks.length, 1, 'one pickup event');
  assert.equal(picks[0].slot, 3, 'the closer car gets it');
  assert.equal([karts[2], karts[3]].filter((k) => k.itemRollT > 0).length, 1, 'only one car is rolling an item');
  run(karts, sys, 0.5);
  assert.equal(evs(sys, 'box').filter((e) => e.box === 5).length, 1, 'no second pickup while the box is gone');
  run(karts, sys, ITEMS.boxRespawn);
  assert.ok(sys.boxes[5].active, 'box respawns');
  // A car that already holds an item still clears the box but gets nothing.
  const k = karts[3]; k.item = 'banana';
  k.place(track, sys.boxes[6].s, sys.boxes[6].lat);
  sys.update(DT, true);
  const last = evs(sys, 'box').pop();
  assert.equal(last.gets, false); assert.equal(k.item, 'banana');
});

test('3. a rocket homes in on the car one place ahead and spins it out, once', () => {
  const { karts, sys } = setup([100, 400, 600, 160], [0, 0, 0, 0]);
  // karts[0] at 100 (4th), karts[3] at 160 is 3rd: the rocket from karts[0] must hit karts[3], not the leaders.
  rankBy(karts);
  const shooter = karts[0], target = karts[3];
  karts.forEach((k) => { k.input.accel = true; });
  target.place(track, 160, 4); // in another lane, so the rocket must steer
  shooter.item = 'rocket';
  press(shooter, sys);
  let hitAt = null;
  run(karts, sys, 6, (t) => { if (hitAt == null && evs(sys, 'hit').length) hitAt = t; });
  const hits = evs(sys, 'hit');
  assert.equal(hits.length, 1, 'exactly one hit');
  assert.equal(hits[0].slot, 3); assert.equal(hits[0].kind, 'rocket');
  assert.ok(hitAt < 4, `hit after ${hitAt?.toFixed(2)} s`);
  assert.equal(sys.objects.length, 0, 'rocket removed');
  assert.ok(evs(sys, 'boom').length === 1);
  assert.ok(karts[1].spinT === 0 && karts[2].spinT === 0, 'others untouched');
});

test('3b. a rocket fired by the leader (no target) flies along the track and expires cleanly', () => {
  const { karts, sys } = setup([600, 100, 150, 200]);
  karts[0].item = 'rocket';
  press(karts[0], sys);
  assert.equal(sys.objects[0].target, -1);
  run(karts, sys, ITEMS.rocketLife + 0.5);
  assert.equal(sys.objects.length, 0, 'gone after its lifetime');
  assert.equal(evs(sys, 'hit').filter((e) => e.slot === 0).length, 0, 'never hits its owner');
});

test('4. a shield blocks a rocket and a bomb (one hit each, then it is gone)', () => {
  for (const kind of ['rocket', 'bomb']) {
    const { karts, sys } = setup([100, 400, 600, 135]);
    rankBy(karts);
    karts.forEach((k) => { k.speed = 25; });
    karts[3].speed = 8;
    const target = karts[3];
    target.shieldT = ITEMS.shieldTime;
    const shooter = karts[0];
    shooter.item = kind;
    karts.forEach((k) => { k.input.accel = k !== target; });
    press(shooter, sys);
    run(karts, sys, 5);
    const blocks = evs(sys, 'block').filter((e) => e.slot === 3);
    assert.equal(blocks.length, 1, `${kind}: blocked once`);
    assert.equal(blocks[0].by, 'shield');
    assert.equal(target.spinT, 0, `${kind}: no spin`);
    assert.equal(target.shieldT, 0, 'shield used up');
    // A second hit lands.
    sys.hit(target, kind, 0);
    assert.ok(target.spinT > 0, 'next hit lands');
  }
});

test('5. driving over a banana spins you out; oil takes your grip and steering', () => {
  const { karts, sys } = setup([300, 500, 700, 200]);
  const dropper = karts[0], victim = karts[3];
  dropper.item = 'banana';
  press(dropper, sys);
  const banana = sys.objects[0];
  victim.place(track, banana.s - 30, banana.lat);
  victim.input.accel = true;
  run(karts, sys, 3);
  assert.equal(evs(sys, 'hit').filter((e) => e.kind === 'banana').length, 1, 'one banana hit');
  assert.ok(!sys.objects.includes(banana), 'banana is used up');
  assert.ok(victim.speed < 25, 'lost speed');

  const s2 = setup([300, 500, 700, 200]);
  s2.karts[0].item = 'oil';
  press(s2.karts[0], s2.sys);
  const oil = s2.sys.objects[0];
  const v = s2.karts[3];
  v.place(track, oil.s - 30, oil.lat); v.input.accel = true; v.input.steer = 0;
  let slipped = false;
  run(s2.karts, s2.sys, 3, () => { if (v.slipT > 0) slipped = true; });
  assert.ok(slipped, 'slipped on the oil');
  assert.equal(evs(s2.sys, 'hit').filter((e) => e.kind === 'oil').length, 1, 'one oil hit per pass');
  assert.ok(s2.sys.objects.includes(oil), 'oil stays until it dries up');
  run(s2.karts, s2.sys, ITEMS.oilLife);
  assert.ok(!s2.sys.objects.includes(oil), 'and then it is gone');
});

test('6. the star makes you immune and spins out cars you touch', () => {
  const { karts, sys } = setup([100, 400, 600, 150]);
  const star = karts[3];
  star.starT = ITEMS.starTime;
  for (const kind of ['rocket', 'bomb', 'banana', 'oil']) assert.equal(sys.hit(star, kind, 0), false, `${kind} blocked`);
  assert.equal(star.spinT, 0); assert.equal(star.slipT, 0);
  assert.equal(evs(sys, 'block').filter((e) => e.by === 'star').length, 4);
  // Ram a car while starred
  const other = karts[0];
  other.place(track, 150 + 20, 0); star.place(track, 150, 0); star.starT = ITEMS.starTime;
  star.input.accel = true;
  run(karts, sys, 2.5);
  const hits = evs(sys, 'hit').filter((e) => e.kind === 'star' && e.slot === 0);
  assert.equal(hits.length, 1, 'one star hit (no repeat hits while touching)');
  assert.equal(star.spinT, 0, 'star car is fine');
});

test('7. a player disconnects while their rocket is flying: it keeps going and lands once', () => {
  const race = new RaceLogic(track, { humans: new Set([0, 1]), rng: () => 0.5 });
  const inputs = { 0: { steer: 0, accel: true, brake: false, drift: false, item: false }, 1: { steer: 0, accel: true, brake: false, drift: false, item: false } };
  for (let t = 0; t < 4.5; t += DT) race.update(DT, (s) => inputs[s]);
  const shooter = race.order[race.order.length - 1];
  shooter.human = true;
  // Make sure the shooter is a human slot (0 or 1); take whichever human is further back.
  const h = [race.karts[0], race.karts[1]].sort((a, b) => b.position - a.position)[0];
  h.item = 'rocket';
  inputs[h.slot].item = true; race.update(DT, (s) => inputs[s]); inputs[h.slot].item = false;
  assert.equal(race.items.objects.filter((o) => o.type === 'rocket').length, 1);
  race.setHumanControl(h.slot, false); // phone gone: the CPU drives the kart
  let hits = 0;
  for (let t = 0; t < 8; t += DT) { race.update(DT, (s) => inputs[s]); hits += race.items.events.filter((e) => e.t === 'hit' && e.kind === 'rocket').length; race.items.events.length = 0; }
  assert.equal(hits, 1, 'the rocket hit exactly once');
  assert.equal(race.items.objects.filter((o) => o.type === 'rocket').length, 0, 'and is gone');
  race.setHumanControl(h.slot, true);
});

test('8. four players using items at the same time (stress): no double hits, everything cleaned up', () => {
  let seed = 7;
  const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const race = new RaceLogic(track, { humans: new Set([0, 1, 2, 3]), rng });
  const inputs = [0, 1, 2, 3].map(() => ({ steer: 0, accel: true, brake: false, drift: false, item: false }));
  const seen = new Map(); // projectile id -> hits
  let uses = 0;
  for (let t = 0; t < 60; t += DT) {
    // Everyone mashes ITEM every half second and drives with simple steering toward the centre line.
    for (const k of race.karts) {
      const inp = inputs[k.slot];
      const ahead = track.pointAt(k.s + 12, 0);
      let d = Math.atan2(ahead.x - k.x, ahead.z - k.z) - k.heading;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      inp.steer = Math.max(-1, Math.min(1, -d * 2));
      inp.item = Math.floor(t * 2) % 2 === 0;
      if (!k.item && race.state === 'racing' && Math.floor(t * 4) % 8 === 0) k.item = ITEM_IDS[Math.floor(rng() * ITEM_IDS.length)];
    }
    race.update(DT, (s) => inputs[s]);
    for (const e of race.items.events) {
      if (e.t === 'use') uses++;
      if (e.t === 'despawn' && e.why === 'hit') seen.set(e.id, (seen.get(e.id) || 0) + 1);
    }
    race.items.events.length = 0;
    for (const k of race.karts) assert.ok(Number.isFinite(k.x) && Number.isFinite(k.speed), 'physics stays finite');
  }
  assert.ok(uses > 40, `lots of items used (${uses})`);
  for (const [id, n] of seen) assert.equal(n, 1, `projectile ${id} removed once`);
  assert.ok(race.items.objects.length < 40, `objects don't pile up (${race.items.objects.length})`);
});

test('9. join/leave: a dropped player keeps their item, the CPU may use it, items keep working after rejoin', () => {
  const race = new RaceLogic(track, { humans: new Set([0, 1]), rng: () => 0.3 });
  const inp = { steer: 0, accel: true, brake: false, drift: false, item: false };
  for (let t = 0; t < 4; t += DT) race.update(DT, () => inp);
  const k = race.karts[1];
  k.item = 'shield';
  race.setHumanControl(1, false);
  for (let t = 0; t < 3; t += DT) race.update(DT, () => inp);
  assert.equal(k.item, null, 'the CPU used the held item');
  assert.ok(k.shieldT > 0, 'and it took effect');
  race.setHumanControl(1, true);
  k.item = 'mushroom'; k.itemRollT = 0; k.spinT = 0; k.itemCd = 0; k.prevItemBtn = false; // (it may be mid-roll from a box or just hit)
  race.update(DT, (s) => (s === 1 ? { ...inp, item: true } : inp));
  assert.equal(k.item, null, 'the returning player can use items straight away');
  assert.ok(k.itemBoostT > 0);
});

test('10. after every effect expires the cars are back to normal', () => {
  const { karts, sys } = setup([100, 300, 500, 700]);
  const k = karts[0];
  karts.forEach((x) => { x.input.accel = true; x.lane = [-3.6, -1.2, 1.2, 3.6][x.slot]; });
  run(karts, sys, 8);
  const before = karts.map((x) => x.speed);
  k.starT = 1; k.shieldT = 1; k.magnetT = 1; k.itemBoostT = 1; k.boostT = 1; k.slipT = 1;
  sys.hit(karts[1], 'rocket'); sys.hit(karts[2], 'banana');
  run(karts, sys, 6);
  for (const x of karts) {
    assert.equal(x.spinT, 0); assert.equal(x.slipT, 0); assert.equal(x.starT, 0); assert.equal(x.shieldT, 0);
    assert.equal(x.magnetT, 0); assert.equal(x.itemBoostT, 0); assert.equal(x.spinAngle, 0);
    assert.equal(ItemSystem.activeEffect(x), null);
  }
  run(karts, sys, 6);
  // Back to normal driving (the test autopilot slows for corners, so not necessarily flat out).
  karts.forEach((x, i) => assert.ok(x.speed > 0.6 * KART.maxSpeed, `car ${i} back up to speed (${x.speed.toFixed(1)}, was ${before[i].toFixed(1)})`));
});

test('magnet: coins visibly fly to the car (moved over several steps) and add top speed', () => {
  const { karts, sys } = setup([0, 300, 500, 700]);
  const coin = sys.coins[0];
  const k = karts[0];
  k.place(track, coin.s - 14, -coin.lat); // 14 m back, other lane: not on its line
  k.magnetT = ITEMS.magnetTime;
  const path = [];
  run(karts, sys, 1.5, () => { if (coin.active) path.push(Math.hypot(coin.x - k.x, coin.z - k.z)); });
  assert.ok(!coin.active, 'collected');
  assert.ok(path.length > 10 && path[0] > path[Math.floor(path.length / 2)], 'moved toward the car over time');
  assert.ok(k.coins >= 1);
  const c = evs(sys, 'coin');
  assert.ok(c.length >= 1 && c[0].slot === 0);
});

test('full races with items on every track still finish, with CPUs using items', () => {
  for (const id of Object.keys(TRACKS)) {
    const tr = new TrackPath(TRACKS[id]);
    let seed = 3;
    const race = new RaceLogic(tr, { laps: 2, difficulty: 'hard', humans: new Set(), rng: () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; } });
    let uses = 0, hits = 0;
    for (let t = 0; t < 400 && race.state !== 'finished'; t += DT) {
      race.update(DT, () => ({}));
      for (const e of race.items.events) { if (e.t === 'use') uses++; if (e.t === 'hit') hits++; }
      race.items.events.length = 0;
    }
    assert.equal(race.state, 'finished', `${id}: race finished`);
    assert.ok(uses >= 4, `${id}: CPUs used items (${uses}, ${hits} hits)`);
  }
});

test('snowball: flies straight, freezes the car it hits (no steering, slows), shield blocks it', () => {
  const { karts, sys } = setup([100, 400, 600, 140]);
  const target = karts[3]; target.speed = 10; target.input.accel = false;
  karts[0].speed = 25; karts[0].item = 'snowball';
  press(karts[0], sys);
  let frozenSeen = false;
  run(karts, sys, 3, () => { if (target.frozenT > 0) frozenSeen = true; });
  assert.ok(frozenSeen, 'target frozen');
  assert.equal(evs(sys, 'hit').filter((e) => e.kind === 'snowball').length, 1);
  assert.equal(sys.objects.length, 0, 'snowball gone');
  // with a shield
  const s2 = setup([100, 400, 600, 140]);
  s2.karts[3].shieldT = 9; s2.karts[3].speed = 10; s2.karts[0].speed = 25; s2.karts[0].item = 'snowball';
  press(s2.karts[0], s2.sys); run(s2.karts, s2.sys, 3);
  assert.equal(s2.karts[3].frozenT || 0, 0); assert.equal(evs(s2.sys, 'block').length, 1);
});
