// All gameplay tuning in one place. Units: metres, seconds, radians.

export const KART = {
  radius: 1.3,            // collision circle
  maxSpeed: 30,           // m/s (108 km/h)
  accel: 16,
  brake: 32,
  reverseMax: 9,
  reverseAccel: 10,
  drag: 0.35,             // proportional drag (1/s)
  rolling: 3,             // coasting deceleration (m/s²)
  offroadMaxSpeed: 13,
  offroadDrag: 2.2,
  steerRate: 2.3,         // rad/s at the speed with the best turning
  steerBestSpeed: 9,      // full turning from this speed
  steerHighSpeedFactor: 0.62, // fraction of turn rate left at max speed
  wallBounce: 0.55,       // speed kept after hitting a wall head-on
  bumpTransfer: 0.4,      // kart-to-kart speed exchange
  // Drifting
  driftMinSpeed: 11,
  driftMinSteer: 0.3,
  driftTurnBase: 0.55,    // turn while drifting = dir * (base + range * steer·dir)
  driftTurnRange: 0.65,
  driftTurnMul: 1.25,
  driftYaw: 0.38,         // visual slide angle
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
  roadHalf: 7.5,          // asphalt half-width
  offroadHalf: 13,        // grass strip ends here
  wallHalf: 13.6,         // barrier position (karts are held inside this minus radius)
  samples: 2400,
};
