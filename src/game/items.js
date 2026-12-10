// Power-ups: item boxes, coins, the items themselves, projectiles, traps and status effects. Pure JS,
// no rendering (the TV draws everything from this state in item-visuals.js), so it runs in Node tests.
//
// Authority: this runs inside RaceLogic on the TV computer, which is the only place the race is
// simulated. Phones only send "the ITEM button went down"; every pickup, roll, hit, block and explosion
// is decided here once, so all players (who all watch the same TV) always see the same result.
//
// Adding an item: add an entry to ITEM_DEFS (id, name, icon, use()), give it weights in ITEMS.odds
// (tuning.js), and a visual in item-visuals.js (it falls back to a plain glowing marker if you don't).
import { ITEMS, KART, TRACK } from './tuning.js';

const fwdOf = (k) => [Math.sin(k.heading), Math.cos(k.heading)];

/** Item definitions. `use(sys, kart, opts)` performs the activation; opts.back = "throw it backwards". */
export const ITEM_DEFS = {
  mushroom: {
    id: 'mushroom', name: 'Boost', icon: '🍄', desc: 'About 3 s of extra speed and acceleration.',
    duration: ITEMS.boostTime, kind: 'self', sync: 'kart effect (boostT / itemBoostT)', cleanup: 'timer runs out',
    use(sys, k) {
      k.boostT = Math.max(k.boostT, ITEMS.boostTime);
      k.itemBoostT = ITEMS.boostTime;
      if (k.spinT > 0) k.spinT = 0;
    },
  },
  banana: {
    id: 'banana', name: 'Banana', icon: '🍌', desc: 'Dropped behind you. Whoever drives over it spins out.',
    duration: ITEMS.bananaLife, kind: 'trap', sync: 'trap object', cleanup: 'removed when hit, blown up, or after its lifetime',
    use(sys, k) { sys.dropBehind(k, 'banana'); },
  },
  rocket: {
    id: 'rocket', name: 'Rocket', icon: '🚀', desc: 'Homes in on the car one place ahead of you.',
    duration: ITEMS.rocketLife, kind: 'projectile', sync: 'projectile object', cleanup: 'explodes on a hit, at a wall, or at the end of its lifetime',
    use(sys, k) { sys.fireRocket(k); },
  },
  bomb: {
    id: 'bomb', name: 'Bomb', icon: '💣', desc: 'Thrown ahead (hold BRAKE to drop it behind). Explodes on contact or after its fuse.',
    duration: ITEMS.bombFuse, kind: 'projectile', sync: 'projectile object + explosion event', cleanup: 'explodes once, then removed',
    use(sys, k, opts) { sys.throwBomb(k, !!opts?.back); },
  },
  shield: {
    id: 'shield', name: 'Shield', icon: '🛡️', desc: 'Blocks the next hit.',
    duration: ITEMS.shieldTime, kind: 'self', sync: 'kart effect (shieldT)', cleanup: 'pops after one hit or when the timer runs out',
    use(sys, k) { k.shieldT = ITEMS.shieldTime; },
  },
  magnet: {
    id: 'magnet', name: 'Magnet', icon: '🧲', desc: 'Pulls nearby coins to you. Coins raise your top speed.',
    duration: ITEMS.magnetTime, kind: 'self', sync: 'kart effect (magnetT) + coin state', cleanup: 'timer runs out',
    use(sys, k) { k.magnetT = ITEMS.magnetTime; },
  },
  star: {
    id: 'star', name: 'Star', icon: '⭐', desc: 'Invincible and a little faster. Cars you touch spin out.',
    duration: ITEMS.starTime, kind: 'self', sync: 'kart effect (starT)', cleanup: 'timer runs out',
    use(sys, k) { k.starT = ITEMS.starTime; k.spinT = 0; k.slipT = 0; },
  },
  turbo3: {
    id: 'turbo3', name: 'Turbo ×3', icon: '🔥', desc: 'Three short boosts: one per tap of ITEM.',
    duration: ITEMS.turboTime, kind: 'self', sync: 'kart effect (boostT) + item in hand (turbo2, turbo1)', cleanup: 'the last tap uses it up',
    use(sys, k) { turboBoost(k); k.item = 'turbo2'; },
  },
  turbo2: {
    id: 'turbo2', name: 'Turbo ×2', icon: '🔥', desc: 'Two boosts left.', duration: ITEMS.turboTime, kind: 'self', roll: false,
    sync: 'item in hand', cleanup: 'see turbo3',
    use(sys, k) { turboBoost(k); k.item = 'turbo1'; },
  },
  turbo1: {
    id: 'turbo1', name: 'Turbo ×1', icon: '🔥', desc: 'One boost left.', duration: ITEMS.turboTime, kind: 'self', roll: false,
    sync: 'item in hand', cleanup: 'see turbo3',
    use(sys, k) { turboBoost(k); },
  },
  snowball: {
    id: 'snowball', name: 'Snowball', icon: '❄️', desc: 'Thrown straight ahead; bounces off a barrier once. Freezes the car it hits for a moment.',
    duration: ITEMS.snowLife, kind: 'projectile', sync: 'projectile object', cleanup: 'removed on a hit, at its second barrier, or at the end of its lifetime',
    use(sys, k) { sys.throwSnowball(k); },
  },
  oil: {
    id: 'oil', name: 'Oil slick', icon: '🛢️', desc: 'Dropped behind you. Cars on it lose grip and steering.',
    duration: ITEMS.oilLife, kind: 'trap', sync: 'trap object', cleanup: 'removed after its lifetime or when blown up',
    use(sys, k) { sys.dropBehind(k, 'oil'); },
  },
};

function turboBoost(k) {
  k.boostT = Math.max(k.boostT, ITEMS.turboTime);
  k.itemBoostT = Math.max(k.itemBoostT, ITEMS.turboTime);
}

export const ITEM_IDS = Object.keys(ITEM_DEFS);
/** Items a box can give (turbo2/turbo1 are only what's left of a Turbo ×3). */
export const ROLL_IDS = ITEM_IDS.filter((id) => ITEM_DEFS[id].roll !== false);

/**
 * Pick an item for a kart in `position` (1 = leader) out of `count` karts.
 * Weights come from ITEMS.odds (one column per position); a "strong" item the kart got last time is
 * much less likely, so nobody gets rocket after rocket.
 */
export function rollItem(position, count, rng = Math.random, lastItem = null, odds = ITEMS.odds) {
  const col = Math.max(0, Math.min(3, Math.round(((position - 1) / Math.max(1, count - 1)) * 3)));
  const entries = [];
  let total = 0;
  for (const id of Object.keys(odds)) {
    if (!ITEM_DEFS[id] || ITEM_DEFS[id].roll === false) continue;
    let w = odds[id][col] || 0;
    if (id === lastItem && ITEMS.strong.includes(id)) w *= ITEMS.repeatPenalty;
    if (w <= 0) continue;
    entries.push([id, w]);
    total += w;
  }
  let r = rng() * total;
  for (const [id, w] of entries) { if ((r -= w) < 0) return id; }
  return entries[entries.length - 1][0];
}

/** Where boxes and coins go on a track: box rows on the straightest bits near set fractions of a lap. */
export function layoutItems(track) {
  const L = track.length;
  const straightestNear = (frac) => {
    let best = frac * L, bestK = Infinity;
    for (let d = -0.06 * L; d <= 0.06 * L; d += 4) {
      const s = track.wrapS(frac * L + d);
      let k = 0;
      for (let e = -12; e <= 12; e += 3) k = Math.max(k, Math.abs(track.k[track.idx(s + e)]));
      if (k < bestK) { bestK = k; best = s; }
    }
    return best;
  };
  const boxes = [];
  for (const frac of ITEMS.boxRows) {
    const s = straightestNear(frac);
    for (const lat of ITEMS.boxLanes) boxes.push({ s, lat });
  }
  const coins = [];
  ITEMS.coinLines.forEach((frac, i) => {
    const s0 = straightestNear(frac);
    const lat = (i % 2 ? 1 : -1) * ITEMS.coinLane;
    for (let j = 0; j < ITEMS.coinsPerLine; j++) coins.push({ s: s0 + j * 3.2, lat });
  });
  return { boxes, coins };
}

export class ItemSystem {
  constructor(track, karts, rng = Math.random) {
    this.track = track;
    this.karts = karts;
    this.rng = rng;
    this.events = [];   // consumed by the TV each frame: visuals, sounds, phone messages
    this.objects = [];  // projectiles + traps currently on track
    this.nextId = 1;
    this.time = 0;
    const lay = layoutItems(track);
    this.boxes = lay.boxes.map((b, i) => ({ id: i, ...b, ...this.at(b.s, b.lat), active: true, respawnT: 0 }));
    this.coins = lay.coins.map((c, i) => {
      const p = this.at(c.s, c.lat);
      return { id: i, s: c.s, lat: c.lat, hx: p.x, hz: p.z, x: p.x, y: p.y, z: p.z, active: true, respawnT: 0, pull: -1, pv: 0 };
    });
    for (const k of karts) {
      k.item = null; k.itemRollT = 0; k.pendingItem = null; k.lastItem = null; k.itemCd = 0;
      k.prevItemBtn = false; k.cpuItemT = 0; k.oilCd = 0; k.starHitCd = new Map();
    }
  }

  at(s, lat) { const p = this.track.pointAt(this.track.wrapS(s), lat); return { x: p.x, y: p.y, z: p.z }; }

  /** Distance from point to the kart's body (two circles, like car-to-car collisions). */
  distToKart(k, x, z) {
    const off = KART.halfLength - KART.bodyRadius;
    const [fx, fz] = fwdOf(k);
    const t = Math.max(-off, Math.min(off, (x - k.x) * fx + (z - k.z) * fz));
    return Math.hypot(x - (k.x + fx * t), z - (k.z + fz * t)) - KART.bodyRadius;
  }

  /** Called by RaceLogic every physics step, after the karts moved. */
  update(dt, racing) {
    if (!racing) return;
    this.time += dt;
    const karts = this.karts;
    for (const k of karts) {
      if (k.itemCd > 0) k.itemCd -= dt;
      if (k.oilCd > 0) k.oilCd -= dt;
      if (k.itemRollT > 0) {
        k.itemRollT -= dt;
        if (k.itemRollT <= 0) {
          k.itemRollT = 0; k.item = k.pendingItem; k.lastItem = k.item; k.pendingItem = null;
          this.events.push({ t: 'got', slot: k.slot, item: k.item });
        }
      }
      // Activation: the ITEM button's rising edge (humans) or the CPU's decision (k.input.item).
      const btn = !!k.input.item;
      if (btn && !k.prevItemBtn) this.use(k, { back: !!k.input.brake });
      k.prevItemBtn = btn;
    }
    this.updateBoxes(dt);
    this.updateCoins(dt);
    this.updateObjects(dt);
    this.starContacts();
  }

  /** Use the held item. Returns true if something happened. */
  use(k, opts = {}) {
    if (!k.item || k.itemRollT > 0 || k.itemCd > 0 || k.finished || k.spinT > 0) return false;
    const def = ITEM_DEFS[k.item];
    const id = k.item;
    k.item = null;
    k.itemCd = ITEMS.useCooldown;
    def.use(this, k, opts);
    this.events.push({ t: 'use', slot: k.slot, item: id });
    return true;
  }

  updateBoxes(dt) {
    for (const b of this.boxes) {
      if (!b.active) {
        b.respawnT -= dt;
        if (b.respawnT <= 0) { b.active = true; this.events.push({ t: 'boxBack', box: b.id }); }
        continue;
      }
      // Several cars in reach in the same step: the closest one gets it, the box is gone for the rest.
      let who = null, best = Infinity;
      for (const k of this.karts) {
        if (Math.abs(k.x - b.x) > 8 || Math.abs(k.z - b.z) > 8) continue;
        const d = this.distToKart(k, b.x, b.z);
        if (d < ITEMS.boxRadius && d < best) { best = d; who = k; }
      }
      if (!who) continue;
      b.active = false;
      b.respawnT = ITEMS.boxRespawn;
      const gets = !who.item && who.itemRollT <= 0 && !who.finished;
      if (gets) {
        who.pendingItem = rollItem(who.position || 4, this.karts.filter((o) => !o.out).length, this.rng, who.lastItem);
        who.itemRollT = ITEMS.rollTime;
      }
      this.events.push({ t: 'box', box: b.id, slot: who.slot, gets });
    }
  }

  updateCoins(dt) {
    for (const c of this.coins) {
      if (!c.active) {
        c.respawnT -= dt;
        if (c.respawnT <= 0) {
          c.active = true; c.x = c.hx; c.z = c.hz; c.pull = -1; c.pv = 0;
          this.events.push({ t: 'coinBack', coin: c.id });
        }
        continue;
      }
      // Magnet: coins in range fly to the magnet car (visibly, they are moved here, not teleported).
      if (c.pull < 0) {
        for (const k of this.karts) {
          if (k.magnetT > 0 && Math.hypot(k.x - c.x, k.z - c.z) < ITEMS.magnetRange) { c.pull = k.slot; c.pv = ITEMS.magnetPull0; break; }
        }
      }
      if (c.pull >= 0) {
        const k = this.karts[c.pull];
        const dx = k.x - c.x, dz = k.z - c.z, d = Math.hypot(dx, dz);
        c.pv = Math.min(ITEMS.magnetPullMax, c.pv + ITEMS.magnetPullAcc * dt);
        const stepLen = Math.min(d, (c.pv + Math.max(0, k.speed)) * dt); // faster than the car, so it catches up
        if (d > 1e-6) { c.x += dx / d * stepLen; c.z += dz / d * stepLen; }
        if (k.magnetT <= 0 && d > ITEMS.magnetRange) c.pull = -1; // magnet ran out and the car got away
      }
      for (const k of this.karts) {
        if (Math.abs(k.x - c.x) > 6 || Math.abs(k.z - c.z) > 6) continue;
        if (this.distToKart(k, c.x, c.z) < ITEMS.coinRadius) {
          c.active = false; c.respawnT = ITEMS.coinRespawn; c.pull = -1;
          const before = k.coins;
          k.coins = Math.min(KART.maxCoins, k.coins + 1);
          this.events.push({ t: 'coin', coin: c.id, slot: k.slot, gained: k.coins > before });
          break;
        }
      }
    }
  }

  // ---- spawning ----
  add(obj) { obj.id = this.nextId++; obj.age = 0; this.objects.push(obj); this.events.push({ t: 'spawn', obj }); return obj; }

  dropBehind(k, type) {
    const [fx, fz] = fwdOf(k);
    const back = KART.halfLength + (type === 'oil' ? 2.6 : 1.4);
    const x = k.x - fx * back, z = k.z - fz * back;
    const nn = this.track.nearest(x, z, k.hint);
    const lim = TRACK.wallHalf - 1.2;
    const lat = Math.max(-lim, Math.min(lim, nn.lat));
    const p = this.at(nn.s, lat);
    return this.add({
      type, owner: k.slot, x: p.x, y: p.y, z: p.z, s: nn.s, lat,
      r: type === 'oil' ? ITEMS.oilRadius : ITEMS.bananaRadius,
      life: type === 'oil' ? ITEMS.oilLife : ITEMS.bananaLife, armT: ITEMS.ownerSafeTime,
    });
  }

  /** Target: the car one place ahead that is still racing. None (leader) = flies along the track. */
  rocketTarget(k) {
    const ahead = this.karts.filter((o) => o !== k && !o.finished && o.position < (k.position || 99))
      .sort((a, b) => b.position - a.position);
    return ahead[0] || null;
  }

  fireRocket(k) {
    const [fx, fz] = fwdOf(k);
    const x = k.x + fx * (KART.halfLength + 1.5), z = k.z + fz * (KART.halfLength + 1.5);
    const nn = this.track.nearest(x, z, k.hint);
    const target = this.rocketTarget(k);
    return this.add({
      type: 'rocket', owner: k.slot, target: target ? target.slot : -1, x, z, y: k.y + 0.9, s: nn.s, lat: nn.lat, hint: nn.i,
      speed: Math.max(ITEMS.rocketSpeed, k.speed + 18), heading: k.heading, mode: 'track', life: ITEMS.rocketLife,
      armT: ITEMS.ownerSafeTime, r: ITEMS.rocketRadius,
    });
  }

  throwSnowball(k) {
    const [fx, fz] = fwdOf(k);
    const off = KART.halfLength + 1.2;
    return this.add({
      type: 'snowball', owner: k.slot, x: k.x + fx * off, z: k.z + fz * off, y: k.y + 0.8, heading: k.heading,
      speed: Math.max(0, k.speed) + ITEMS.snowSpeed, bounces: 0, hint: k.hint, armT: ITEMS.ownerSafeTime, r: ITEMS.snowRadius, life: ITEMS.snowLife,
    });
  }

  stepSnowball(o, dt) {
    o.x += Math.sin(o.heading) * o.speed * dt;
    o.z += Math.cos(o.heading) * o.speed * dt;
    const nn = this.track.nearest(o.x, o.z, o.hint);
    o.hint = nn.i; o.y = nn.y + 0.8;
    const lim = TRACK.wallHalf - 0.6;
    if (Math.abs(nn.lat) > lim) {
      if (o.bounces >= 1) { this.remove(o, 'wall'); this.events.push({ t: 'boom', x: o.x, y: o.y, z: o.z, r: 0, kind: 'snow' }); return; }
      // Bounce: mirror the direction about the track direction, push back inside.
      o.bounces++;
      const side = Math.sign(nn.lat), wx = -nn.tz * side, wz = nn.tx * side;
      o.x -= wx * (Math.abs(nn.lat) - lim + 0.1); o.z -= wz * (Math.abs(nn.lat) - lim + 0.1);
      let vx = Math.sin(o.heading), vz = Math.cos(o.heading);
      const vin = vx * wx + vz * wz;
      vx -= 2 * vin * wx; vz -= 2 * vin * wz;
      o.heading = Math.atan2(vx, vz);
    }
    for (const k of this.karts) {
      if (k.out || !this.canHit(o, k) || Math.abs(k.x - o.x) > 8 || Math.abs(k.z - o.z) > 8) continue;
      if (this.distToKart(k, o.x, o.z) < o.r) {
        this.hit(k, 'snowball', o.owner);
        this.events.push({ t: 'boom', x: o.x, y: o.y, z: o.z, r: 0, kind: 'snow' });
        this.remove(o, 'hit');
        return;
      }
    }
  }

  throwBomb(k, back) {
    const [fx, fz] = fwdOf(k);
    const dir = back ? -1 : 1;
    const off = KART.halfLength + 1.2;
    const sp = back ? -2 : Math.max(0, k.speed) + ITEMS.bombThrow;
    return this.add({
      type: 'bomb', owner: k.slot, x: k.x + fx * off * dir, z: k.z + fz * off * dir, y: k.y + 1.2,
      vx: fx * sp, vz: fz * sp, vy: back ? 1 : ITEMS.bombLob, hint: k.hint, fuse: ITEMS.bombFuse,
      armT: ITEMS.ownerSafeTime, r: ITEMS.bombRadius, life: ITEMS.bombFuse,
    });
  }

  remove(obj, why) {
    const i = this.objects.indexOf(obj);
    if (i < 0) return;
    this.objects.splice(i, 1);
    this.events.push({ t: 'despawn', id: obj.id, type: obj.type, why, x: obj.x, y: obj.y, z: obj.z });
  }

  explode(x, y, z, radius, owner, kind) {
    this.events.push({ t: 'boom', x, y, z, r: radius, kind });
    if (radius > 0) {
      // You never blow yourself up with your own bomb (a forward throw often lands near you).
      for (const k of this.karts) if (k.slot !== owner && Math.hypot(k.x - x, k.z - z) < radius + KART.bodyRadius) this.hit(k, kind, owner);
      // Explosions also clear traps they reach.
      for (const o of [...this.objects]) {
        if ((o.type === 'banana' || o.type === 'oil') && Math.hypot(o.x - x, o.z - z) < radius) this.remove(o, 'blast');
      }
    }
  }

  /**
   * The ONLY place an attack lands. Star = immune, shield = absorbs it and pops. Each projectile/trap
   * calls this at most once per car (it is removed or remembers the car), so hits never double up.
   */
  hit(k, kind, by = -1) {
    if (k.starT > 0) { this.events.push({ t: 'block', slot: k.slot, by: 'star', kind }); return false; }
    if (k.shieldT > 0) { k.shieldT = 0; this.events.push({ t: 'block', slot: k.slot, by: 'shield', kind }); return false; }
    const e = ITEMS.effects[kind];
    if (e.spin) k.spinOut(e.spin);
    if (e.slip) { k.slipT = Math.max(k.slipT, e.slip); if (k.drifting) k.endDrift(); }
    if (e.hop) k.hopV = Math.max(k.hopV, e.hop);
    if (e.freeze) { k.frozenT = Math.max(k.frozenT || 0, e.freeze); k.speed *= 0.55; if (k.drifting) k.endDrift(); }
    const lost = Math.min(k.coins, e.coins || 0);
    k.coins -= lost;
    k.bump = Math.max(k.bump, 8);
    this.events.push({ t: 'hit', slot: k.slot, kind, by, lost });
    return true;
  }

  updateObjects(dt) {
    for (const o of [...this.objects]) {
      o.age += dt;
      o.life -= dt;
      if (o.armT > 0) o.armT -= dt;
      if (o.type === 'rocket') this.stepRocket(o, dt);
      else if (o.type === 'bomb') this.stepBomb(o, dt);
      else if (o.type === 'snowball') this.stepSnowball(o, dt);
      else this.stepTrap(o, dt);
      if (this.objects.includes(o) && o.life <= 0) {
        if (o.type === 'rocket') { this.explode(o.x, o.y, o.z, 0, o.owner, 'rocket'); this.remove(o, 'expired'); }
        else if (o.type === 'bomb') { this.explode(o.x, o.y, o.z, ITEMS.bombBlast, o.owner, 'bomb'); this.remove(o, 'exploded'); }
        else this.remove(o, 'expired');
      }
    }
  }

  canHit(o, k) { return !(k.slot === o.owner && o.armT > 0); }

  stepTrap(o) {
    for (const k of this.karts) {
      if (!this.canHit(o, k) || Math.abs(k.x - o.x) > 8 || Math.abs(k.z - o.z) > 8) continue;
      if (this.distToKart(k, o.x, o.z) >= o.r) continue;
      if (o.type === 'banana') { this.hit(k, 'banana', o.owner); this.remove(o, 'hit'); return; }
      if (o.type === 'oil' && k.oilCd <= 0) { k.oilCd = ITEMS.oilRetrigger; this.hit(k, 'oil', o.owner); }
    }
  }

  stepRocket(o, dt) {
    const tr = this.track;
    let target = o.target >= 0 ? this.karts[o.target] : null;
    if (target && target.finished) { target = null; o.target = -1; } // no valid target any more: fly on
    if (target && o.mode === 'track') {
      // Close and in front: home in directly.
      let ahead = target.s - o.s;
      if (ahead < -tr.length / 2) ahead += tr.length;
      if (ahead > tr.length / 2) ahead -= tr.length;
      if (ahead > -2 && ahead < ITEMS.rocketLockRange && Math.hypot(target.x - o.x, target.z - o.z) < ITEMS.rocketLockRange) o.mode = 'direct';
    }
    if (o.mode === 'direct' && target) {
      const want = Math.atan2(target.x - o.x, target.z - o.z);
      let d = want - o.heading;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      o.heading += Math.max(-ITEMS.rocketTurn * dt, Math.min(ITEMS.rocketTurn * dt, d));
      o.x += Math.sin(o.heading) * o.speed * dt;
      o.z += Math.cos(o.heading) * o.speed * dt;
      const nn = tr.nearest(o.x, o.z, o.hint);
      o.hint = nn.i; o.s = nn.s; o.lat = nn.lat; o.y = nn.y + 0.9;
      if (Math.abs(nn.lat) > TRACK.wallHalf) { this.explode(o.x, o.y, o.z, 0, o.owner, 'rocket'); this.remove(o, 'wall'); return; }
    } else {
      // Follow the track like a guided missile, easing toward the target's lane (or the middle).
      o.s = tr.wrapS(o.s + o.speed * dt);
      const goalLat = target ? target.lat : 0;
      o.lat += (goalLat - o.lat) * Math.min(1, dt * 1.5);
      const p = tr.pointAt(o.s, o.lat);
      o.heading = Math.atan2(p.x - o.x, p.z - o.z);
      o.x = p.x; o.z = p.z; o.y = p.y + 0.9; o.hint = p.i;
    }
    for (const k of this.karts) {
      if (!this.canHit(o, k) || Math.abs(k.x - o.x) > 8 || Math.abs(k.z - o.z) > 8) continue;
      if (this.distToKart(k, o.x, o.z) < o.r) {
        this.hit(k, 'rocket', o.owner);
        this.explode(o.x, o.y, o.z, 0, o.owner, 'rocket');
        this.remove(o, 'hit');
        return;
      }
    }
  }

  stepBomb(o, dt) {
    const tr = this.track;
    o.vy -= ITEMS.bombGravity * dt;
    o.x += o.vx * dt; o.z += o.vz * dt; o.y += o.vy * dt;
    const nn = tr.nearest(o.x, o.z, o.hint);
    o.hint = nn.i;
    const ground = nn.y + 0.55;
    if (o.y <= ground) {
      o.y = ground;
      o.vy = o.vy < -3 ? -o.vy * 0.35 : 0; // little bounce
      const f = Math.exp(-ITEMS.bombFriction * dt);
      o.vx *= f; o.vz *= f;
    }
    const lim = TRACK.wallHalf - 0.8;
    if (Math.abs(nn.lat) > lim) { // bounce off the barrier
      const side = Math.sign(nn.lat), wx = -nn.tz * side, wz = nn.tx * side;
      o.x -= wx * (Math.abs(nn.lat) - lim); o.z -= wz * (Math.abs(nn.lat) - lim);
      const vin = o.vx * wx + o.vz * wz;
      if (vin > 0) { o.vx -= 1.6 * vin * wx; o.vz -= 1.6 * vin * wz; }
    }
    for (const k of this.karts) {
      if (k.slot === o.owner || Math.abs(k.x - o.x) > 8 || Math.abs(k.z - o.z) > 8) continue;
      if (this.distToKart(k, o.x, o.z) < o.r) {
        this.explode(o.x, o.y, o.z, ITEMS.bombBlast, o.owner, 'bomb');
        this.remove(o, 'exploded');
        return;
      }
    }
  }

  /** A car with the star spins out anyone it touches (once per car per second). */
  starContacts() {
    for (const a of this.karts) {
      if (a.starT <= 0) continue;
      for (const b of this.karts) {
        if (b === a || b.starT > 0) continue;
        if (Math.hypot(a.x - b.x, a.z - b.z) > KART.halfLength * 2 + 2) continue;
        // Touching = either end of the star car within reach of the other car's body (bodies collide at 0).
        const off = KART.halfLength - KART.bodyRadius, [fx, fz] = fwdOf(a);
        const reach = KART.bodyRadius + ITEMS.starReach;
        if (this.distToKart(b, a.x + fx * off, a.z + fz * off) > reach && this.distToKart(b, a.x - fx * off, a.z - fz * off) > reach) continue;
        if ((a.starHitCd.get(b.slot) || 0) > this.time) continue;
        a.starHitCd.set(b.slot, this.time + 1);
        this.hit(b, 'star', a.slot);
      }
    }
  }

  /** CPU item use. Simple rules that make sense for each item; runs for CPU karts and dropped humans. */
  cpuThink(k, dt) {
    k.input.item = false;
    if (!k.item || k.itemRollT > 0 || k.finished) { k.cpuItemT = 0; return; }
    k.cpuItemT += dt;
    if (k.cpuItemT < ITEMS.cpuMinHold) return;
    const near = (pred, range) => this.karts.some((o) => {
      if (o === k) return false;
      let d = o.s - k.s;
      if (d < -this.track.length / 2) d += this.track.length;
      if (d > this.track.length / 2) d -= this.track.length;
      return pred(d) && Math.abs(d) < range;
    });
    let go = false;
    switch (k.item) {
      case 'rocket': go = !!this.rocketTarget(k) || k.cpuItemT > 12; break;
      case 'bomb': go = near((d) => d > 5, 35) || k.cpuItemT > 10; break;
      case 'snowball': go = near((d) => d > 6, 45) || k.cpuItemT > 10; break;
      case 'turbo3': case 'turbo2': case 'turbo1': {
        let kMax = 0;
        for (let d = 5; d < 40; d += 5) kMax = Math.max(kMax, Math.abs(this.track.k[this.track.idx(k.s + d)]));
        go = kMax < 0.015 || k.cpuItemT > 6;
        break;
      }
      case 'banana': case 'oil': go = near((d) => d < -4, 25) || k.cpuItemT > 8; break;
      case 'mushroom': {
        let kMax = 0;
        for (let d = 5; d < 60; d += 5) kMax = Math.max(kMax, Math.abs(this.track.k[this.track.idx(k.s + d)]));
        go = kMax < 0.012 || k.cpuItemT > 8;
        break;
      }
      default: go = k.cpuItemT > ITEMS.cpuMinHold + 0.5;
    }
    k.input.item = go;
    k.input.brake = k.input.brake && !go; // a CPU never means "throw backwards"
  }

  /** Current most important effect on a kart, for HUDs and the phone: [id, secondsLeft, totalSeconds]. */
  static activeEffect(k) {
    if (k.starT > 0) return ['star', k.starT, ITEMS.starTime];
    if (k.frozenT > 0) return ['frozen', k.frozenT, ITEMS.effects.snowball.freeze];
    if (k.spinT > 0) return ['spin', k.spinT, k.spinDur];
    if (k.slipT > 0) return ['oil', k.slipT, ITEMS.effects.oil.slip];
    if (k.itemBoostT > 0) return ['mushroom', k.itemBoostT, ITEMS.boostTime];
    if (k.shieldT > 0) return ['shield', k.shieldT, ITEMS.shieldTime];
    if (k.magnetT > 0) return ['magnet', k.magnetT, ITEMS.magnetTime];
    return null;
  }
}
