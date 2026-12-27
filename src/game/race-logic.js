// Race rules: grid, countdown, laps via continuous track distance (checkpoints in order), positions,
// finish, CPU take-over and automatic recovery. Pure JS, no rendering.
import { Kart, collideKarts } from './kart.js';
import { CpuDriver } from './ai.js';
import { ItemSystem } from './items.js';
import { KARTS } from '../shared/config.js';
import { AI, RACE, RECOVERY, TRACK } from './tuning.js';

import { GHOST_DT } from './tuning.js';
export { GHOST_DT };

export class RaceLogic {
  /**
   * @param track TrackPath
   * @param opts {laps, difficulty, humans: Set of slots that have a human player at the start, rng}
   */
  constructor(track, opts = {}) {
    this.track = track;
    this.laps = opts.laps || RACE.defaultLaps;
    this.difficulty = opts.difficulty || 'normal';
    this.rng = opts.rng || Math.random;
    this.L = track.length;
    this.cpLen = this.L / RACE.checkpoints;
    this.state = 'countdown';   // countdown -> racing -> finished
    this.time = -RACE.countdown; // race clock; GO at 0
    this.karts = [];
    this.drivers = [];
    this.catchUp = !!opts.catchUp;  // lobby option: players far behind the leading player get a little extra speed
    this.events = [];           // [{type, slot, ...}] consumed by the game each frame
    this.firstFinish = null;
    this.grace = opts.grace || RACE.finishGrace; // seconds the others get after the first finisher
    for (let slot = 0; slot < 4; slot++) {
      const k = new Kart(slot);
      k.human = opts.humans?.has(slot) || false;   // a human started in this kart
      k.cpuControl = !k.human;                      // true while the CPU drives (always for CPU karts)
      k.dist = 0; k.maxCp = 0; k.lap = 0; k.finished = false; k.finishTime = null;
      k.stuckT = 0; k.wrongT = 0; k.offT = 0; k.wrongWay = false; k.lapTimes = []; k.lapStart = 0;
      k.tryT = 0; k.idleT = 0; k.anchorX = null; k.anchorZ = 0; k.recoverT = 0; k.resetCd = 0; // see watchStuck()
      k.rec = []; k.recDirty = false; k.bestGhost = null; // ghost recording (see GHOST_DT)
      if (opts.designs?.[slot] && !opts.equal) k.spec = KARTS[opts.designs[slot]] || KARTS.classic; // players and CPUs alike
      k.weatherGrip = opts.grip || 1; // rain
      // Grid: two columns, humans in front so they start in view of each other.
      this.karts.push(k);
      this.drivers.push(new CpuDriver(k, this.difficulty, this.rng));
    }
    // Grid: opts.grid = slots from pole position backwards (the game passes a random order for the first
    // race, then the finishing order of the previous race). Without it: humans first, then by slot.
    let order = Array.isArray(opts.grid) && opts.grid.length === 4 && new Set(opts.grid).size === 4
      ? opts.grid.map((s) => this.karts[s])
      : [...this.karts].sort((a, b) => (b.human - a.human) || a.slot - b.slot);
    // Time trial, or CPUs turned off ('off' difficulty): only the players race. The CPU karts are
    // taken out (not simulated, not shown). With CPUs off the items stay on.
    this.trial = !!opts.trial;
    this.noCpu = this.trial || this.difficulty === 'off';
    if (this.noCpu) {
      for (const k of this.karts) if (!k.human) { k.out = true; k.place(track, 0, 0); k.x = k.z = 1e6; }
      order = order.filter((k) => !k.out);
    }
    order.forEach((k, row) => {
      const back = 6 + row * 6;
      k.place(track, this.L - back, row % 2 ? 4.5 : -4.5);
      k.dist = -back;
    });
    this.rank(); // so positions/standings exist before the first update
    // Power-ups (lobby option; on by default)
    this.items = opts.items === false || this.trial ? null : new ItemSystem(track, this.karts, this.rng);
  }

  setHumanControl(slot, humanDriving) {
    const k = this.karts[slot];
    if (!k.human || k.finished) return;
    k.cpuControl = !humanDriving;
  }

  /** Slipstream: close behind another moving kart, in its track, for karts that have the ability. Builds up in about a second. */
  slipstream(k, dt) {
    let on = false;
    if (k.speed > 15) for (const o of this.racers) {
      if (o === k || o.speed < 12) continue;
      const dx = o.x - k.x, dz = o.z - k.z, fx = Math.sin(k.heading), fz = Math.cos(k.heading), ahead = dx * fx + dz * fz;
      if (ahead > 3 && ahead < 26 && Math.abs(dx * fz - dz * fx) < 2.4) { on = true; break; }
    }
    k.tow = Math.max(0, Math.min(1, k.tow + (on ? dt : -dt * 0.8)));
  }

  bestHumanDist() {
    let best = null;
    for (const k of this.karts) if (k.human && !k.finished) best = best == null ? k.dist : Math.max(best, k.dist);
    return best;
  }

  /** @param inputFor (slot) => {steer, accel, brake, drift} for human-driven karts */
  update(dt, inputFor) {
    this.time += dt;
    if (this.state === 'countdown' && this.time >= 0) { this.state = 'racing'; this.events.push({ type: 'go' }); }
    const racing = this.state !== 'countdown';
    const best = this.bestHumanDist();
    if (this.catchUp && best != null) {
      // Up to +CATCHUP.max top speed, growing with the distance behind the leading human (after a free gap).
      for (const k of this.karts) {
        if (!k.human || k.finished) { k.catchUp = 1; continue; }
        const gap = Math.max(0, best - k.dist - RACE.catchUpGap);
        k.catchUp = 1 + Math.min(RACE.catchUpMax, (gap / RACE.catchUpFull) * RACE.catchUpMax);
      }
    }

    this.karts.forEach((k, i) => {
      if (k.out) return;
      if (k.cpuControl) {
        this.drivers[i].think(dt, this.track, this.karts, best == null || k.human ? 0 : k.dist - best);
        if (k.finished && k.human) k.speedMul = 0.8; // auto-drive gently after the finish
      } else {
        k.speedMul = 1;
        Object.assign(k.input, inputFor(i));
      }
      if (k.cpuControl && this.items) this.items.cpuThink(k, dt);
      if (k.recoverT > 0) { k.recoverT = Math.max(0, k.recoverT - dt); k.input.accel = k.input.brake = k.input.drift = k.input.item = false; k.input.steer = 0; } // just put back on the road
      if (k.resetCd > 0) k.resetCd -= dt;
      if (!racing) { k.input.accel = false; k.input.brake = false; k.input.drift = false; k.input.item = false; }
    });
    if (racing) {
      for (const k of this.racers) { if (k.spec.tow) this.slipstream(k, dt); k.update(dt, this.track); }
      // Ghost recording: one sample [x, z, heading] (as integers) every GHOST_DT seconds of the lap.
      for (const k of this.karts) {
        if (!k.human || k.finished || k.lap < 1) continue;
        if (k.cpuControl) k.recDirty = true;
        const idx = Math.floor((this.time - k.lapStart) / GHOST_DT + 1e-6);
        if (k.rec.length / 3 <= idx && k.rec.length < 3 * 1800) k.rec.push(Math.round(k.x * 10), Math.round(k.z * 10), Math.round(k.heading * 100));
      }
      collideKarts(this.racers);
      for (const k of this.racers) k.constrain(this.track);
    }
    this.items?.update(dt, racing);
    for (const k of this.racers) this.progress(k, dt, racing);
    this.rank();

    if (this.state === 'racing') {
      const humans = this.karts.filter((k) => k.human);
      const allHumansDone = humans.length > 0 && humans.every((k) => k.finished);
      const allDone = this.racers.every((k) => k.finished);
      if (allHumansDone || allDone || this.endsIn === 0) {
        this.state = 'finished';
        this.events.push({ type: 'raceOver' });
      }
    }
  }

  /** Seconds until the race closes: null until the first car has finished, then `grace` down to 0. */
  get endsIn() {
    if (this.firstFinish == null || this.state !== 'racing') return null;
    return Math.max(0, this.grace - (this.time - this.firstFinish));
  }

  progress(k, dt, racing) {
    // Distance along the track since the last frame (handles wrapping at the start line).
    let ds = k.s - (k.prevS ?? k.s);
    if (ds < -this.L / 2) ds += this.L;
    if (ds > this.L / 2) ds -= this.L;
    if (Math.abs(ds) > 20) ds = 0; // a jump of the nearest point (should not happen thanks to walls)
    k.prevS = k.s;
    k.dist += ds;

    // Checkpoints must be reached in order; continuous distance makes skipping impossible.
    const cp = Math.floor(k.dist / this.cpLen);
    if (cp > k.maxCp) k.maxCp = cp;
    const lap = k.dist >= 0 ? Math.floor(k.dist / this.L) + 1 : 0;
    if (!k.finished && lap > k.lap && lap >= 1 && k.maxCp >= (lap - 1) * RACE.checkpoints) {
      if (k.lap >= 1) {
        const lt = this.time - k.lapStart;
        k.lapTimes.push(lt);
        // Ghost: keep the recording of this player's best lap (only laps they drove themselves).
        if (k.human && !k.recDirty && k.rec.length > 10 && (!k.bestGhost || lt < k.bestGhost.t)) k.bestGhost = { t: lt, s: k.rec };
      }
      k.lapStart = this.time;
      k.rec = []; k.recDirty = !!k.cpuControl;
      k.lap = lap;
      if (lap > this.laps && !k.finished) {
        k.finished = true;
        k.finishTime = this.time;
        k.lap = this.laps;
        if (this.firstFinish == null) this.firstFinish = this.time;
        if (k.human) k.cpuControl = true;
        this.events.push({ type: 'finish', slot: k.slot, time: this.time });
      } else if (lap > 1) {
        this.events.push({ type: 'lap', slot: k.slot, lap });
      }
    }

    if (!racing || k.finished && !k.cpuControl) return;
    // Wrong way: heading against the track direction while moving.
    const nn = { tx: this.track.tx[k.hint], tz: this.track.tz[k.hint] };
    const dot = Math.sin(k.heading) * nn.tx + Math.cos(k.heading) * nn.tz;
    k.wrongT = dot < -0.3 && k.speed > 2 ? k.wrongT + dt : (dot < -0.3 && k.speed < -1 ? k.wrongT : 0);
    k.wrongWay = k.wrongT > 1;
    k.stuckT = Math.abs(k.speed) < 2 ? k.stuckT + dt : 0;
    k.offT = Math.abs(k.lat) > TRACK.roadHalf ? k.offT + dt : 0;

    // Automatic recovery for the CPU (and for a CPU driving a human's kart).
    if (k.cpuControl && (k.stuckT > AI.stuckTime || k.wrongT > AI.wrongWayTime || k.offT > AI.offTrackTime)) {
      if (k.human) this.recover(k); else this.respawn(k);
    }
    if (k.human && !k.cpuControl) this.watchStuck(k, dt);
  }

  /**
   * A player's car is stuck when they hold GAS but it stays within a few metres of the same spot.
   * Standing still, braking, reversing, drifting round, or being hit by an item never counts.
   * k.stuckIn = seconds until the automatic reset while the warning shows, else null.
   */
  watchStuck(k, dt) {
    if (k.anchorX == null || Math.hypot(k.x - k.anchorX, k.z - k.anchorZ) > RECOVERY.moveDist) {
      k.anchorX = k.x; k.anchorZ = k.z; k.tryT = 0;
    }
    const helpless = k.spinT > 0 || k.frozenT > 0 || k.recoverT > 0;
    if (k.input.accel && !k.input.brake && !helpless) { k.tryT += dt; k.idleT = 0; }
    else if (!helpless && (k.idleT += dt) > RECOVERY.letGoTime) k.tryT = 0;
    k.stuckIn = k.tryT >= RECOVERY.warnTime ? Math.max(0, RECOVERY.autoTime - k.tryT) : null;
    if (k.tryT >= RECOVERY.autoTime) this.recover(k, true);
  }

  /** The player asked for a reset. Returns true if the car was put back. */
  requestReset(slot) {
    const k = this.karts[slot];
    if (this.state !== 'racing' || !k?.human || k.cpuControl || k.finished || k.resetCd > 0 || k.spinT > 0 || k.frozenT > 0) return false;
    this.recover(k);
    return true;
  }

  /**
   * Put a player's car back on the road where it was: a little behind, facing the right way, standing
   * still for a moment, with no boost or drift charge. Laps, items and coins stay. It never gains distance.
   */
  recover(k, auto = false) {
    const spot = this.freeSpot(k, k.dist - RECOVERY.setBack);
    k.place(this.track, this.track.wrapS(spot.dist), spot.lat);
    k.dist = spot.dist; k.prevS = k.s;
    k.stuckT = k.wrongT = k.offT = k.tryT = k.idleT = 0; k.wrongWay = false; k.anchorX = null; k.stuckIn = null;
    k.recoverT = RECOVERY.hold; k.resetCd = RECOVERY.cooldown;
    k.recDirty = true; // no ghost from a lap with a reset in it
    this.events.push({ type: 'respawn', slot: k.slot, auto });
  }

  /** The nearest free place on the road at or behind `dist`: clear of other cars, traps and barriers. */
  freeSpot(k, dist) {
    const free = (p) => this.racers.every((o) => o === k || Math.hypot(o.x - p.x, o.z - p.z) > RECOVERY.clearance)
      && !(this.items?.objects || []).some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 3 + (o.r || 0));
    for (let back = 0; back <= 60; back += 4) for (const lat of [0, -4, 4]) {
      if (free(this.track.pointAt(this.track.wrapS(dist - back), lat))) return { dist: dist - back, lat };
    }
    return { dist, lat: 0 };
  }

  respawn(k) {
    const cpDist = Math.max(k.dist >= 0 ? 0 : k.dist, k.maxCp * this.cpLen);
    const spot = this.freeSpot(k, cpDist); // never on top of another car
    k.place(this.track, this.track.wrapS(spot.dist), spot.lat);
    k.dist = spot.dist; k.prevS = k.s;
    k.stuckT = 0; k.wrongT = 0; k.offT = 0;
    this.events.push({ type: 'respawn', slot: k.slot });
  }

  /** The karts taking part (all four, or only the players in a time trial / with CPUs off). */
  get racers() { return this._racers || (this._racers = this.karts.filter((k) => !k.out)); }

  rank() {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.dist - a.dist;
    });
    sorted.forEach((k, i) => { k.position = i + 1; });
    this.order = sorted;
  }

  displayLap(k) { return Math.max(1, Math.min(this.laps, k.lap)); }

  results() {
    return this.order.map((k) => ({
      slot: k.slot, position: k.position, human: k.human, finished: k.finished,
      time: k.finishTime, bestLap: k.lapTimes.length ? Math.min(...k.lapTimes) : null,
    }));
  }
}
