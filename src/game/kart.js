// Hand-written arcade kart physics (no physics engine). Pure JS.
//
// The kart has a real velocity vector, split each step into a forward part (`speed`) and a sideways
// part (`slide`). Tyre grip pulls the sideways part back to zero (strongly on asphalt, less on grass,
// loosely while drifting), so karts can be knocked sideways and drifts really slide. Collisions use
// impulses on two circles per kart (front and back), so hits push AND turn karts.
import { KART, TRACK } from './tuning.js';

const wrapAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Kart {
  constructor(slot) {
    this.slot = slot;
    this.x = 0; this.z = 0; this.y = 0;
    this.heading = 0;          // forward = (sin h, cos h); steering right lowers h
    this.speed = 0;            // forward velocity (m/s, negative = reversing)
    this.slide = 0;            // sideways velocity (m/s, + = to the kart's right)
    this.yawRate = 0;          // extra spin from collisions (rad/s), decays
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
    this.bump = 0;             // > 0 after a hard hit (for haptics)
    this.visYaw = 0;
    this.roll = 0; this.pitch = 0; this.hop = 0; this.hopV = 0; // visual suspension
    this.events = [];
  }

  // World-space velocity. Right of the kart = (-cos h, sin h).
  get vx() { return Math.sin(this.heading) * this.speed - Math.cos(this.heading) * this.slide; }
  get vz() { return Math.cos(this.heading) * this.speed + Math.sin(this.heading) * this.slide; }
  setVelocity(vx, vz) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    this.speed = vx * fx + vz * fz;
    this.slide = vx * -fz + vz * fx;
  }

  place(track, s, lat) {
    const p = track.pointAt(s, lat);
    this.x = p.x; this.z = p.z; this.y = p.y;
    this.heading = Math.atan2(p.tx, p.tz);
    this.visYaw = this.heading;
    this.speed = 0; this.slide = 0; this.yawRate = 0;
    this.boostT = 0; this.drifting = false; this.driftCharge = 0; this.driftLevel = 0;
    this.hop = 0; this.hopV = 0; this.visOff = 0;
    this.hint = -1;
    const nn = track.nearest(this.x, this.z);
    this.hint = nn.i; this.s = nn.s; this.lat = nn.lat;
  }

  impact(strength) {
    if (strength > 5) this.bump = Math.max(this.bump, strength);
    this.hopV = Math.max(this.hopV, Math.min(3, strength * 0.12));
    if (this.drifting && strength > 4) { this.drifting = false; this.driftLevel = 0; this.driftCharge = 0; }
  }

  update(dt, track) {
    const inp = this.input;
    const steer = Math.max(-1, Math.min(1, inp.steer || 0));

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
      this.hopV = Math.max(this.hopV, 1.6); // little hop when the drift starts
    }
    if (this.drifting) {
      const sameWay = steer * this.driftDir;
      this.driftCharge += dt * (0.55 + 0.45 * Math.max(0, sameWay));
      let lvl = 0;
      KART.miniTurbo.forEach((m, i) => { if (this.driftCharge >= m.at) lvl = i + 1; });
      if (lvl > this.driftLevel) { this.driftLevel = lvl; this.events.push('spark' + lvl); }
      const lost = Math.hypot(this.speed, this.slide) < KART.driftMinSpeed * 0.65 || this.speed < 2 || this.offroad;
      if (!inp.drift || lost) {
        if (!lost && this.driftLevel > 0) {
          this.boostT = Math.max(this.boostT, KART.miniTurbo[this.driftLevel - 1].boost);
          this.events.push('boost' + this.driftLevel);
        }
        this.drifting = false; this.driftLevel = 0; this.driftCharge = 0;
      }
    }

    // ---- forward (longitudinal) ----
    let maxV = KART.maxSpeed * this.speedMul;
    if (this.boostT > 0) { this.boostT -= dt; maxV = KART.boostMaxSpeed * this.speedMul; }
    if (this.offroad && this.boostT <= 0) maxV = Math.min(maxV, KART.offroadMaxSpeed);
    const prevSpeed = this.speed;

    if (this.boostT > 0) {
      this.speed += KART.boostAccel * dt;
    } else if (inp.brake && this.speed > 0.5) {
      this.speed -= KART.brake * dt;
    } else if (inp.brake) {
      this.speed = Math.max(-KART.reverseMax, this.speed - KART.reverseAccel * dt);
    } else if (inp.accel) {
      // Strong pull from low speed, tapering off near top speed; gas while rolling backwards brakes hard.
      const taper = 1 - 0.6 * Math.max(0, this.speed) / maxV;
      this.speed += KART.accel * (this.speed < 0 ? 1.6 : taper) * dt;
    } else {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), KART.rolling * dt);
    }
    if (this.speed > maxV) this.speed -= (this.speed - maxV) * (this.offroad ? KART.offroadDrag : 1.5) * dt * 2;
    this.speed -= this.speed * Math.abs(this.speed) * KART.airDrag * dt;
    if (this.hint >= 0) { // hills: gravity along the slope
      const along = Math.sin(this.heading) * track.tx[this.hint] + Math.cos(this.heading) * track.tz[this.hint];
      this.speed -= 9.8 * this.slope * along * 0.35 * dt;
    }

    // ---- steering (depends on speed) ----
    const abs = Math.abs(this.speed);
    let f;
    if (abs < KART.steerBestSpeed) f = abs / KART.steerBestSpeed;
    else f = 1 - (1 - KART.steerHighSpeedFactor) * Math.min(1, (abs - KART.steerBestSpeed) / (KART.maxSpeed - KART.steerBestSpeed));
    let turn = steer;
    if (this.drifting) turn = this.driftDir * (KART.driftTurnBase + KART.driftTurnRange * steer * this.driftDir) * KART.driftTurnMul;
    const dHeading = -KART.steerRate * f * turn * Math.sign(this.speed || 1) * dt + this.yawRate * dt;
    this.yawRate *= Math.exp(-KART.spinDamping * dt);

    // Turning keeps the world velocity (inertia); grip then pulls it back in line with the kart.
    const vx0 = this.vx, vz0 = this.vz;
    this.heading = wrapAngle(this.heading + dHeading);
    this.setVelocity(vx0, vz0);
    // Grip pulls the sideways slide back to zero. Arcade: most of that sideways speed is turned back into
    // forward speed, but never more than the car had: total speed is kept (minus a little tyre scrub),
    // so turning can never make the car faster than driving straight.
    const total = Math.hypot(this.speed, this.slide);
    const grip = this.drifting ? KART.gripDrift : this.offroad ? KART.gripOffroad : KART.gripRoad;
    const lostSide = this.slide * (1 - Math.exp(-grip * dt));
    this.slide -= lostSide;
    const carry = this.drifting ? KART.driftCarry : KART.gripCarry;
    const keepTotal = Math.max(0, total - Math.abs(lostSide) * (1 - carry));
    const fwd = Math.sqrt(Math.max(0, keepTotal * keepTotal - this.slide * this.slide));
    if (fwd > Math.abs(this.speed)) this.speed = fwd * Math.sign(this.speed || 1);
    // Cornering drag: turning scrubs a little speed (more the harder you turn).
    this.speed -= this.speed * Math.abs(dHeading / dt) * KART.turnDrag * dt;
    // Drifting: the rear swings OUT of the turn, i.e. the car slides toward the outside.
    // driftDir +1 = turning right, so the outside is the left = negative slide.
    if (this.drifting) this.slide -= this.driftDir * KART.driftSlide * dt * Math.min(1, this.speed / 20);

    // ---- move ----
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.constrain(track);

    // ---- visuals: roll in corners, pitch on accel/brake, hop after hits ----
    const latAcc = (dHeading / dt) * this.speed + this.slide * 2;
    this.roll += (Math.max(-0.12, Math.min(0.12, latAcc * 0.006)) - this.roll) * Math.min(1, dt * 8);
    const longAcc = (this.speed - prevSpeed) / dt;
    this.pitch += (Math.max(-0.06, Math.min(0.06, -longAcc * 0.003)) - this.pitch) * Math.min(1, dt * 8);
    this.hopV -= 12 * dt; this.hop += this.hopV * dt;
    if (this.hop < 0) { this.hop = 0; this.hopV = 0; }
    // Drift look: the nose points further INTO the turn than the direction of travel. Turning right lowers
    // the heading, so a right drift (driftDir +1) rotates the body to a lower yaw.
    // The body follows the heading exactly; only the drift angle eases in and out.
    const targetOff = this.drifting ? -this.driftDir * KART.driftYaw : 0;
    this.visOff = (this.visOff || 0) + (targetOff - (this.visOff || 0)) * Math.min(1, dt * 8);
    this.visYaw = this.heading + this.visOff;
  }

  /** Keep the kart inside the barriers. Checks the nose, the tail and the centre. */
  constrain(track) {
    let nn = track.nearest(this.x, this.z, this.hint);
    this.hint = nn.i;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const lim = TRACK.wallHalf - KART.wallRadius;
    for (const along of [KART.halfLength - KART.wallRadius, -(KART.halfLength - KART.wallRadius), 0]) {
      const p = along === 0 ? track.nearest(this.x, this.z, this.hint) : track.nearest(this.x + fx * along, this.z + fz * along, this.hint);
      if (Math.abs(p.lat) <= lim) continue;
      const side = Math.sign(p.lat);
      const wx = -p.tz * side, wz = p.tx * side;   // unit vector pointing into the wall
      const over = Math.abs(p.lat) - lim;
      this.x -= wx * over; this.z -= wz * over;
      const vx = this.vx, vz = this.vz;
      const vIn = vx * wx + vz * wz;              // speed into the wall
      if (vIn <= 0) continue;
      // Bounce: drop the into-wall part (with a small rebound) and scrape a little speed off along the wall.
      const tx = vx - vIn * wx, tz = vz - vIn * wz;
      const scrape = Math.max(0.6, 1 - vIn * KART.wallScrape);
      const e = KART.wallRestitution;
      this.setVelocity(tx * scrape - wx * vIn * e, tz * scrape - wz * vIn * e);
      // Glancing hit: turn the kart to run along the wall instead of scraping into it again and again.
      const vAll = Math.hypot(vx, vz);
      if (vIn < vAll * 0.6) {
        const tHead = Math.atan2(p.tx, p.tz) + (fx * p.tx + fz * p.tz < 0 ? Math.PI : 0);
        const vel = Math.hypot(this.vx, this.vz) > 0.1 ? [this.vx, this.vz] : null;
        this.heading = wrapAngle(this.heading + wrapAngle(tHead - this.heading) * KART.wallAlign);
        if (vel) this.setVelocity(vel[0], vel[1]); // keep the world velocity while re-aiming the kart
      }
      // Torque: hitting with the nose turns the nose away from the wall; with the tail, the tail.
      if (along !== 0) {
        const wallLeft = fx * wz - fz * wx > 0;    // is the wall on the kart's left?
        this.yawRate += Math.sign(along) * (wallLeft ? -1 : 1) * Math.min(2.5, vIn * KART.wallSpin);
      }
      this.impact(vIn);
    }
    nn = track.nearest(this.x, this.z, this.hint);
    this.hint = nn.i; this.s = nn.s; this.lat = nn.lat; this.y = nn.y; this.slope = nn.slope;
    this.offroad = Math.abs(nn.lat) > TRACK.roadHalf;
  }
}

/**
 * Kart-to-kart collisions. Each kart is two circles (front and back). Overlaps are separated and an
 * impulse with restitution is applied at the contact point, which also spins the karts a little.
 */
export function collideKarts(karts) {
  const r = KART.bodyRadius;
  const off = KART.halfLength - r;
  const circles = (k) => {
    const fx = Math.sin(k.heading), fz = Math.cos(k.heading);
    return [[k.x + fx * off, k.z + fz * off, off], [k.x - fx * off, k.z - fz * off, -off]];
  };
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > (KART.halfLength * 2 + 1) ** 2) continue;
      for (const ca of circles(a)) for (const cb of circles(b)) {
        const dx = cb[0] - ca[0], dz = cb[1] - ca[1];
        const d2 = dx * dx + dz * dz;
        if (d2 >= (2 * r) ** 2) continue;
        const d = Math.sqrt(d2);
        const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0; // from a to b
        const pen = 2 * r - d;
        a.x -= nx * pen / 2; a.z -= nz * pen / 2;
        b.x += nx * pen / 2; b.z += nz * pen / 2;
        const avx = a.vx, avz = a.vz, bvx = b.vx, bvz = b.vz;
        const vRel = (avx - bvx) * nx + (avz - bvz) * nz; // closing speed
        if (vRel <= 0) continue;
        const jImp = (1 + KART.kartRestitution) * vRel / 2; // equal masses
        a.setVelocity(avx - jImp * nx, avz - jImp * nz);
        b.setVelocity(bvx + jImp * nx, bvz + jImp * nz);
        // Spin from an off-centre hit: torque = lever × impulse (2D cross); heading turns the other way.
        const spin = (k, lever, ix, iz) => {
          const lx = Math.sin(k.heading) * lever, lz = Math.cos(k.heading) * lever;
          k.yawRate += -(lx * iz - lz * ix) * KART.spinFactor;
        };
        spin(a, ca[2], -jImp * nx, -jImp * nz);
        spin(b, cb[2], jImp * nx, jImp * nz);
        a.impact(vRel); b.impact(vRel);
      }
    }
  }
}
