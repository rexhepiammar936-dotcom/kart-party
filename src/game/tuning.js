// All gameplay tuning in one place. Units: metres, seconds, radians.

export const KART = {
  halfLength: 2.7,        // the 1990s high-nose racer is 5.4 m long and 2.06 m wide (real size)...
  bodyRadius: 1.0,        // ...modelled as two circles of this radius (front and back) for car-to-car hits
  wallRadius: 1.0,        // how close the nose/tail/centre may get to a barrier
  maxSpeed: 30,           // m/s (108 km/h)
  accel: 16,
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
  miniTurbo: [            // charge thresholds (s) → boost duration (s), spark colour
    { at: 0.75, boost: 0.7, color: 0x4fb8ff },
    { at: 1.5, boost: 1.1, color: 0xff9a2e },
    { at: 2.4, boost: 1.6, color: 0xd25cff },
  ],
  boostMaxSpeed: 38,
  boostAccel: 40,
};

export const AI = {
  easy: { speedMul: 0.86, lineNoise: 2.6, reaction: 0.28, cornerGrip: 13, drifts: false },
  normal: { speedMul: 0.94, lineNoise: 1.4, reaction: 0.16, cornerGrip: 16, drifts: false },
  hard: { speedMul: 1.0, lineNoise: 0.6, reaction: 0.08, cornerGrip: 19, drifts: true },
  rubberBand: { distance: 70, slowMul: 0.93, fastMul: 1.07 }, // mild
  stuckTime: 2.5,         // respawn when slower than 2 m/s for this long while racing
  wrongWayTime: 3,
  offTrackTime: 5,
};

export const RACE = {
  defaultLaps: 3,
  countdown: 3,           // seconds of 3-2-1 before GO
  finishGrace: 45,        // the race ends this long after the first kart finishes (or when all humans are done)
  checkpoints: 8,
};

export const TRACK = {
  widen: 1.25,            // the pack's track pieces are widened by this factor (12 m road -> 15 m)
  roadHalf: 6.6 * 1.25,   // road + kerbs: 13.2 m * 1.25 = 16.5 m wide
  offroadHalf: 13.2,      // grass strip ends here
  wallHalf: 13.2,         // barrier position (cars are held inside this minus their radius)
  samples: 2400,
};
