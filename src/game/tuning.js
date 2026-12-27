// All gameplay tuning in one place. Units: metres, seconds, radians.

export const KART = {
  halfLength: 2.7,        // the 1990s high-nose racer is 5.4 m long and 2.06 m wide (real size)...
  bodyRadius: 1.0,        // ...modelled as two circles of this radius (front and back) for car-to-car hits
  wallRadius: 1.0,        // how close the nose/tail/centre may get to a barrier
  maxSpeed: 37,           // m/s (133 km/h)
  accel: 20,
  brake: 32,
  reverseMax: 9,
  reverseAccel: 10,
  airDrag: 0.001,         // drag ∝ speed² (≈ 0.9 m/s² at top speed)
  rolling: 3,             // coasting deceleration (m/s²)
  offroadMaxSpeed: 13,
  offroadDrag: 2.2,
  steerRate: 2.3,         // rad/s at the speed with the best turning
  steerBestSpeed: 9,      // full turning from this speed
  steerHighSpeedFactor: 0.62, // fraction of turn rate left at max speed
  // Grip: how fast sideways sliding dies out (1/s). Higher = more grip.
  gripRoad: 9,
  gripOffroad: 4,
  gripDrift: 7,
  gripCarry: 0.85,        // share of the killed sideways speed turned back into forward speed (arcade)
  driftCarry: 0.9,
  driftSlide: 2.5,        // outward push while drifting (m/s²)
  turnDrag: 0.06,         // cornering scrub: speed lost per (rad/s of turning) per second
  // Collisions
  wallRestitution: 0.25,  // rebound off barriers (0 = dead stop, 1 = full bounce)
  wallScrape: 0.02,       // speed lost along the wall per m/s of impact
  wallSpin: 0.15,
  wallAlign: 0.35,        // on glancing hits, turn this share of the way to run along the wall         // spin from hitting a wall with the nose/tail
  kartRestitution: 0.45,  // bounciness of kart-to-kart hits
  spinFactor: 0.35,       // spin from off-centre kart-to-kart hits
  spinDamping: 4,         // how fast collision spin dies out (1/s)
  // Drifting
  driftMinSpeed: 11,
  driftMinSteer: 0.3,
  driftTurnBase: 0.55,    // turn while drifting = dir * (base + range * steer·dir)
  driftTurnRange: 0.65,
  driftTurnMul: 1.25,
  driftYaw: 0.32,         // how far the body is turned into the drift (visual only)
  driftSwitchSteer: 0.5,  // steer this far the other way during a drift...
  driftSwitchHold: 0.12,  // ...for this long (s) to switch drift sides (lighter counter-steer just widens the line)
  driftSwitchQuick: 1,    // full steering lock counts this much faster on top (1 = half the hold time)
  driftSwitchCooldown: 0.3, // min time between switches (s)
  driftSwitchRate: 8,     // how fast the drift swings across to the new side (1/s); ~0.25 s for most of it
  miniTurbo: [            // charge thresholds (s) → boost duration (s), spark colour
    { at: 0.75, boost: 0.7, color: 0x4fb8ff },
    { at: 1.5, boost: 1.1, color: 0xff9a2e },
    { at: 2.4, boost: 1.6, color: 0xd25cff },
  ],
  boostMaxSpeed: 46,      // 166 km/h
  boostAccel: 45,
  // Item status effects (see src/game/items.js)
  spinBrake: 2.4,         // how fast a spun-out car loses speed (1/s)
  slipGrip: 0.18,         // grip multiplier on oil
  slipSteer: 0.3,         // steering left on oil
  starSpeed: 1.12,        // top speed multiplier with the star
  coinSpeed: 0.01,        // +1 % top speed per coin...
  maxCoins: 10,           // ...up to this many coins
};

export const AI = {
  // cornerGrip = how hard CPUs dare to corner (higher = less braking; ~60 = flat out, the car's limit).
  easy: { speedMul: 0.86, lineNoise: 2.6, reaction: 0.28, cornerGrip: 15, drifts: false },
  normal: { speedMul: 0.95, lineNoise: 1.2, reaction: 0.14, cornerGrip: 24, drifts: false },
  hard: { speedMul: 1.0, lineNoise: 0.5, reaction: 0.07, cornerGrip: 34, drifts: true, racingLine: true,
    rubberBand: { distance: 70, slowMul: 0.97, fastMul: 1.07 } },
  // Expert: racing line, flat out, drifts for mini-turbos, a little faster than a player's car, never waits.
  expert: { speedMul: 1.03, lineNoise: 0.2, reaction: 0.05, cornerGrip: 60, drifts: true, racingLine: true,
    rubberBand: { distance: 70, slowMul: 1, fastMul: 1.08 } },
  rubberBand: { distance: 70, slowMul: 0.93, fastMul: 1.07 }, // mild
  stuckTime: 2.5,         // respawn when slower than 2 m/s for this long while racing
  wrongWayTime: 3,
  offTrackTime: 5,
};

export const RACE = {
  defaultLaps: 3,
  countdown: 3,           // seconds of 3-2-1 before GO
  catchUpGap: 25,         // catch-up option: no help within this many metres of the leading player...
  catchUpFull: 250,       // ...full help this far behind (on top of the gap)
  catchUpMax: 0.08,       // ...which is +8 % top speed
  finishGrace: 20,        // the race ends this long after the first kart finishes (or when all humans are done)
  endWarn: 5,             // the last seconds of that countdown turn red and tick
  podiumHold: 20,         // seconds the podium and results stay up before anyone can move on (no skipping)
  checkpoints: 8,
};

// Getting a player's car going again (the phone's Reset car button, or by itself when it is really stuck).
export const RECOVERY = {
  moveDist: 5,            // "no progress": still within this many metres of the same spot...
  warnTime: 2.5,          // ...after this many seconds with GAS held: the countdown to a reset shows
  autoTime: 5.5,          // ...and then the car is put back on the road
  letGoTime: 1.5,         // letting go of GAS for this long calls it off
  setBack: 4,             // metres behind where you were, so a reset never gains ground
  hold: 1.2,              // seconds before the car can drive again
  cooldown: 6,            // seconds between two resets by hand
  clearance: 6.5,         // free space to other cars, metres
};

// Power-ups (src/game/items.js). Durations in seconds, distances in metres.
export const ITEMS = {
  enabled: true,
  rollTime: 1.0,          // the item "roulette" on the HUD/phone before you get the item
  useCooldown: 0.5,       // after using an item, before the next one can be used
  boxRespawn: 3,
  boxRadius: 1.3,         // reach from the car's body to the box centre
  boxRows: [0.16, 0.47, 0.76], // rows of boxes at these fractions of a lap (moved to the straightest bit nearby)
  boxLanes: [-5.6, -1.9, 1.9, 5.6],
  coinLines: [0.08, 0.3, 0.38, 0.6, 0.68, 0.9],
  coinsPerLine: 5,
  coinLane: 3.6,
  coinRadius: 1.0,
  coinRespawn: 12,
  ownerSafeTime: 0.6,     // your own trap/projectile can't hit you for this long after you drop/fire it
  // Odds by race position: [1st, 2nd, 3rd, 4th]. Leaders get defensive items, the back gets strong ones.
  odds: {
    banana:   [30, 18, 8, 3],
    oil:      [18, 14, 8, 3],
    shield:   [26, 14, 8, 4],
    magnet:   [14, 14, 10, 6],
    mushroom: [12, 20, 26, 28],
    bomb:     [0, 12, 16, 14],
    rocket:   [0, 14, 22, 24],
    star:     [0, 2, 10, 18],
    turbo3:   [4, 10, 14, 14],
    snowball: [8, 14, 12, 8],
  },
  strong: ['rocket', 'star', 'bomb'],
  repeatPenalty: 0.2,     // weight multiplier for getting the same strong item twice in a row
  boostTime: 3,
  shieldTime: 12,
  magnetTime: 8,
  starTime: 7,
  magnetRange: 18,
  magnetPull0: 8, magnetPullAcc: 60, magnetPullMax: 45,
  bananaLife: 45, bananaRadius: 1.0,
  oilLife: 25, oilRadius: 2.6, oilRetrigger: 2,
  rocketSpeed: 50, rocketLife: 9, rocketRadius: 1.1, rocketTurn: 5, rocketLockRange: 30,
  turboTime: 1.3,
  snowSpeed: 34, snowLife: 3.5, snowRadius: 1.0,
  bombFuse: 2.6, bombThrow: 14, bombLob: 6, bombGravity: 22, bombFriction: 1.2, bombRadius: 1.0, bombBlast: 7.5,
  // What a hit does (spin/slip seconds, hop, coins lost)
  effects: {
    banana: { spin: 1.1, hop: 1.5, coins: 2 },
    oil: { slip: 1.8, coins: 0 },
    rocket: { spin: 1.5, hop: 4.5, coins: 3 },
    bomb: { spin: 1.7, hop: 5.5, coins: 3 },
    star: { spin: 1.2, hop: 3, coins: 2 },
    snowball: { freeze: 1.1, hop: 1.2, coins: 1 },
  },
  starReach: 0.8,         // a star car spins out cars within this gap of its body
  cpuMinHold: 1.0,        // CPUs hold a new item at least this long before deciding
};

export const TRACK = {
  widen: 1.25,            // the pack's track pieces are widened by this factor (12 m road -> 15 m)
  roadHalf: 6.6 * 1.25,   // road + kerbs: 13.2 m * 1.25 = 16.5 m wide
  offroadHalf: 13.2,      // grass strip ends here
  wallHalf: 13.2,         // barrier position (cars are held inside this minus their radius)
  samples: 2400,
};

// Chase camera. It never lags or swings; boosts widen the view a little.
export const CAMERA = {
  back: 10, up: 3.8, fov: 68, boostFov: 12, miniFov: 7, // metres, degrees
  shake: 0.14,            // the strongest shake (explosion next to you), in metres
  shakeFade: 2.6,         // how fast it dies out (1/s)
};

// Picture quality (lobby option). scale = resolution, auto = lower it when below ~60 frames/s.
export const QUALITY = {
  auto: { auto: true, scale: 1, antialias: true, shadows: true },
  high: { auto: false, scale: 1, antialias: true, shadows: true },
  low: { auto: false, scale: 0.7, antialias: false, shadows: false },
  minScale: 0.55, lowerBelow: 53, raiseAbove: 57, raiseAfter: 6,
  settle: 6,              // seconds after the start before auto judges the speed (the computer is still warming up)
  giveUp: 20,             // seconds before trying again when a lower resolution didn't help
};

export const GHOST_DT = 0.1; // ghost lap sample interval (s)
