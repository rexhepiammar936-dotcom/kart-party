// Hand-written arcade kart physics (no physics engine). Pure JS.
import { KART, TRACK } from './tuning.js';

const wrapAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Kart {
  constructor(slot) {
    this.slot = slot;
    this.x = 0; this.z = 0; this.y = 0;
    this.heading = 0;          // forward = (sin h, cos h); steering right lowers h
    this.speed = 0;            // m/s along heading (negative = reversing)
    this.input = { steer: 0, accel: false, brake: false, drift: false };
    this.speedMul = 1;         // CPU difficulty / rubber band
    this.boostT = 0;
    this.drifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftLevel = 0;       // 0 none, 1..3 mini-turbo level reached
    this.driftPressT = 99;     // time since the drift button was pressed (lets you press, then steer)
    this.prevDrift = false;
    this.hint = -1;            // nearest track sample cache
    this.s = 0; this.lat = 0; this.slope = 0;
    this.offroad = false;
    this.bump = 0;             // > 0 for one frame after a hard hit (for haptics)
    this.visYaw = 0;
    this.pitch = 0;
    this.events = [];          // 'boost1'.. for effects
  }

  place(track, s, lat) {
    const p = track.pointAt(s, lat);
    this.x = p.x; this.z = p.z; this.y = p.y;
    this.heading = Math.atan2(p.tx, p.tz);
    this.visYaw = this.heading;
    this.speed = 0; this.boostT = 0; this.drifting = false; this.driftCharge = 0; this.driftLevel = 0;
    this.hint = -1;
    const nn = track.nearest(this.x, this.z);
    this.hint = nn.i; this.s = nn.s; this.lat = nn.lat;
  }

  update(dt, track) {
    const inp = this.input;
    const steer = Math.max(-1, Math.min(1, inp.steer || 0));
    const abs = Math.abs(this.speed);

    // ---- drifting / mini-turbo ----
    if (inp.drift && !this.prevDrift) this.driftPressT = 0;
    this.driftPressT += dt;
    this.prevDrift = inp.drift;
    if (!this.drifting && inp.drift && this.driftPressT < 0.6 && Math.abs(steer) > KART.driftMinSteer &&
        this.speed > KART.driftMinSpeed && !this.offroad) {
      this.drifting = true;
      this.driftDir = Math.sign(steer);
      this.driftCharge = 0;
      this.driftLevel = 0;
    }
    if (this.drifting) {
      const sameWay = steer * this.driftDir;
      this.driftCharge += dt * (0.55 + 0.45 * Math.max(0, sameWay));
      let lvl = 0;
      KART.miniTurbo.forEach((m, i) => { if (this.driftCharge >= m.at) lvl = i + 1; });
      if (lvl > this.driftLevel) { this.driftLevel = lvl; this.events.push('spark' + lvl); }
      const lost = this.speed < KART.driftMinSpeed * 0.65 || this.offroad;
      if (!inp.drift || lost) {
        if (!lost && this.driftLevel > 0) {
          this.boostT = Math.max(this.boostT, KART.miniTurbo[this.driftLevel - 1].boost);
          this.events.push('boost' + this.driftLevel);
        }
        this.drifting = false; this.driftLevel = 0; this.driftCharge = 0;
      }
    }

    // ---- longitudinal ----
    let maxV = KART.maxSpeed * this.speedMul;
    if (this.boostT > 0) { this.boostT -= dt; maxV = KART.boostMaxSpeed * this.speedMul; }
    if (this.offroad && this.boostT <= 0) maxV = Math.min(maxV, KART.offroadMaxSpeed);

    if (this.boostT > 0) {
      this.speed += KART.boostAccel * dt;
    } else if (inp.brake && this.speed > 0.5) {
      this.speed -= KART.brake * dt;
    } else if (inp.brake) {
      this.speed = Math.max(-KART.reverseMax, this.speed - KART.reverseAccel * dt);
    } else if (inp.accel) {
      const taper = 1 - 0.55 * Math.max(0, this.speed) / maxV;
      this.speed += KART.accel * taper * dt;
    } else {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), KART.rolling * dt);
    }
    if (this.speed > maxV) this.speed -= (this.speed - maxV) * (this.offroad ? KART.offroadDrag : 1.5) * dt * 2;
    this.speed -= this.speed * KART.drag * dt * 0.1;
    // Hills: a little gravity along the slope.
    if (this.hint >= 0) {
      const along = Math.sin(this.heading) * track.tx[this.hint] + Math.cos(this.heading) * track.tz[this.hint];
      this.speed -= 9.8 * this.slope * along * 0.35 * dt;
    }

    // ---- steering (depends on speed) ----
    let f;
    if (abs < KART.steerBestSpeed) f = abs / KART.steerBestSpeed;
    else f = 1 - (1 - KART.steerHighSpeedFactor) * Math.min(1, (abs - KART.steerBestSpeed) / (KART.maxSpeed - KART.steerBestSpeed));
    let turn = steer;
    if (this.drifting) turn = this.driftDir * (KART.driftTurnBase + KART.driftTurnRange * steer * this.driftDir) * KART.driftTurnMul;
    this.heading = wrapAngle(this.heading - KART.steerRate * f * turn * Math.sign(this.speed || 1) * dt);

    // ---- move ----
    this.x += Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
    this.constrain(track);

    // visuals
    const targetYaw = this.heading + (this.drifting ? this.driftDir * KART.driftYaw : 0);
    this.visYaw += wrapAngle(targetYaw - this.visYaw) * Math.min(1, dt * 10);
  }

  constrain(track) {
    const nn = track.nearest(this.x, this.z, this.hint);
    this.hint = nn.i; this.s = nn.s; this.lat = nn.lat; this.y = nn.y; this.slope = nn.slope;
    this.offroad = Math.abs(nn.lat) > TRACK.roadHalf;
    const lim = TRACK.wallHalf - KART.radius;
    if (Math.abs(nn.lat) > lim) {
      const side = Math.sign(nn.lat);
      const rx = -nn.tz, rz = nn.tx;
      const over = nn.lat - side * lim;
      this.x -= rx * over; this.z -= rz * over;
      this.lat = side * lim;
      // How directly are we driving into the wall?
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const into = (fx * rx + fz * rz) * side * Math.sign(this.speed || 1);
      if (into > 0) {
        this.speed *= 1 - (1 - KART.wallBounce) * into;
        // Turn the kart to slide along the wall.
        const along = Math.atan2(nn.tx, nn.tz) + (fx * nn.tx + fz * nn.tz < 0 ? Math.PI : 0);
        this.heading = wrapAngle(this.heading + wrapAngle(along - this.heading) * 0.35 * into);
        if (into > 0.35 && Math.abs(this.speed) > 6) this.bump = 1;
        if (this.drifting) { this.drifting = false; this.driftLevel = 0; }
      }
    }
  }
}

/** Push overlapping karts apart and trade a little speed (simple circle collisions). */
export function collideKarts(karts) {
  const r2 = (KART.radius * 2) ** 2;
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r2 || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const push = (KART.radius * 2 - d) / 2;
      const nx = dx / d, nz = dz / d;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
      // speed exchange along the line between them
      const va = a.speed * (Math.sin(a.heading) * nx + Math.cos(a.heading) * nz);
      const vb = b.speed * (Math.sin(b.heading) * nx + Math.cos(b.heading) * nz);
      const rel = va - vb;
      if (rel > 0) {
        a.speed -= rel * KART.bumpTransfer;
        b.speed += rel * KART.bumpTransfer;
        if (rel > 6) { a.bump = 1; b.bump = 1; }
      }
    }
  }
}
