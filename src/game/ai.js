// CPU driver: follows the centre line with a wandering lateral offset, slows for corners,
// dodges karts ahead, drifts on long bends (hard). Pure JS.
import { AI, KART, TRACK } from './tuning.js';

const wrapAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class CpuDriver {
  constructor(kart, difficulty = 'normal', rng = Math.random) {
    this.kart = kart;
    this.setDifficulty(difficulty);
    this.rng = rng;
    this.line = 0;           // current lateral offset target
    this.lineGoal = 0;
    this.lineTimer = 0;
    this.steer = 0;
    this.dodge = 0;
  }

  setDifficulty(d) { this.prof = AI[d] || AI.normal; this.difficulty = d; }

  /** Compute this frame's input. `others` = all karts; `leadGap` = metres ahead of the best human (+ = ahead). */
  think(dt, track, others, leadGap = 0) {
    const k = this.kart;
    const p = this.prof;

    if (p.racingLine) {
      // Racing line: stay wide before a corner, cut to the inside at the apex, run wide on the exit.
      // (+ curvature = turning left; + lat = right of the centre line, so the inside of a left turn is -lat.)
      const W = TRACK.roadHalf - 2.2 - Math.max(0, k.spec.steer - 1) * 14; // karts that turn in quickly need more room on the inside
      let kNear = 0, kFar = 0;
      for (let d = 0; d <= 14; d += 2) kNear += track.k[track.idx(k.s + d)] / 8;
      for (let d = 22; d <= 60; d += 4) kFar += track.k[track.idx(k.s + d)] / 10;
      const apex = -Math.sign(kNear) * Math.min(1, Math.abs(kNear) * 60);   // inside while in the bend
      const setup = Math.sign(kFar) * Math.min(1, Math.abs(kFar) * 45) * (1 - Math.min(1, Math.abs(kNear) * 60)); // outside before it
      this.lineGoal = (apex + setup) * W + (this.rng() * 2 - 1) * p.lineNoise * 0.2;
      this.line += (this.lineGoal - this.line) * Math.min(1, dt * 1.6);
    } else {
      // Wander the racing line a little so CPUs don't drive like trains.
      this.lineTimer -= dt;
      if (this.lineTimer <= 0) {
        this.lineTimer = 1.5 + this.rng() * 2.5;
        this.lineGoal = (this.rng() * 2 - 1) * (TRACK.roadHalf - 2.5) * 0.6 + (this.rng() * 2 - 1) * p.lineNoise;
      }
      this.line += (this.lineGoal - this.line) * Math.min(1, dt * 0.8);
    }

    // Rough avoidance: a kart just ahead and in our lane pushes our line sideways.
    let dodgeGoal = 0;
    for (const o of others) {
      if (o === k) continue;
      let ahead = o.s - k.s;
      if (ahead < -track.length / 2) ahead += track.length;
      if (ahead > track.length / 2) ahead -= track.length;
      if (ahead > 0 && ahead < 12 && Math.abs(o.lat - (k.lat)) < 2.8) {
        dodgeGoal += (o.lat > k.lat ? -1 : 1) * 3.2 * (1 - ahead / 12);
      }
    }
    this.dodge += (dodgeGoal - this.dodge) * Math.min(1, dt * 3);
    const lat = Math.max(-(TRACK.roadHalf - 1.5), Math.min(TRACK.roadHalf - 1.5, this.line + this.dodge));

    // Steering toward a point ahead on the line.
    const look = 7 + Math.abs(k.speed) * 0.5;
    const tp = track.pointAt(k.s + look, lat);
    const want = Math.atan2(tp.x - k.x, tp.z - k.z);
    const diff = wrapAngle(want - k.heading);
    let steer = Math.max(-1, Math.min(1, -diff * 2.4 / k.spec.steer)); // same line in a kart that steers quicker
    this.steer += (steer - this.steer) * Math.min(1, dt / p.reaction);

    // Target speed from the sharpest curvature in the braking zone ahead.
    let kMax = 0;
    for (let d = 8; d <= 10 + Math.abs(k.speed) * 1.4; d += 3) kMax = Math.max(kMax, Math.abs(track.k[track.idx(k.s + d)]));
    const safe = Math.sqrt(p.cornerGrip / Math.max(kMax, 1e-4));
    let band = 1;
    const rb = p.rubberBand || AI.rubberBand;
    if (leadGap > rb.distance) band = rb.slowMul;
    else if (leadGap < -rb.distance) band = rb.fastMul;
    k.speedMul = p.speedMul * band;
    const target = Math.min(KART.maxSpeed * k.speedMul * k.spec.top * (1 + k.tow * (k.spec.tow || 0)), safe);

    // Hard CPUs drift through long bends for mini-turbos.
    const kHere = Math.abs(track.k[track.idx(k.s + 6)]);
    const wide = Math.abs(k.lat + k.slide * 0.3) > TRACK.roadHalf - 1.6; // about to run onto the grass: let go
    const drift = p.drifts && !wide && (k.drifting ? kHere > 0.012 : kHere > 0.02 && k.speed > 16 && Math.abs(this.steer) > 0.35);

    k.input.steer = this.steer;
    k.input.accel = k.speed < target;
    k.input.brake = k.speed > target + 4;
    k.input.drift = drift;
  }
}
