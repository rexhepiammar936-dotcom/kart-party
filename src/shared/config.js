// Shared configuration used by the Worker, the TV page, the phone controller and the sim script.
// Network rates here are DEFAULTS. The admin page can change them (within SAFE_RANGES);
// a room copies the current values when it is created and keeps them for its whole life.

export const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L, O (and no digits at all)
export const ROOM_CODE_LENGTH = 4;
export const ROOM_CODE_RE = new RegExp(`^[${ROOM_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

// Codes that could look like real paths (or words we don't want on screen). Never generated, never routed.
export const RESERVED_CODES = new Set([
  'PLAY', 'HELP', 'HOME', 'JOIN', 'MENU', 'ROOM', 'TEST', 'DEMO', 'AUTH', 'STAT', 'SAVE', 'SEND',
  'ADMN', 'APIS', 'WSWS', 'HTTP', 'ROOT', 'USER', 'NULL', 'NONE', 'MAIN', 'PAGE', 'INFO', 'DATA',
  'FUCK', 'SHAT', 'CUNT', 'DAMN', 'CRAP', 'PRCK', 'DUMB', 'NAZI', 'KKKK', 'SEXY', 'SUCK', 'TWAT',
]);

export const MAX_PLAYERS = 4;

export const DEFAULT_NET = {
  steerHz: 10,          // max steering messages per second per phone (also the phone's total msg/s cap)
  steerThreshold: 2,    // min change, in quantised steps, before a new steering value is sent
  tvHz: 3,              // TV -> phones broadcast rate while racing
};

export const SAFE_RANGES = {
  steerHz: [0.5, 50],   // any value in between, decimals allowed; the phone checks its controls 50x a second
  steerThreshold: [1, 8],
  tvHz: [1, 5],
};

export const NET_CONST = {
  steerLevels: 64,      // steering is quantised to integers in [-32, 32]
  lobbyTvHz: 1,         // TV broadcast rate in the lobby (only while phones are connected)
  heartbeatMs: 2000,    // phone sends "ping" if it has sent nothing for this long
  staleMs: 7000,        // the room closes a phone socket that has been silent this long
  steerSmoothMs: 100,   // TV interpolates towards the newest steering value over this time
  directSmoothMs: 35,   // the same over a direct connection, where values come every 20 ms
  bucketBurst: 10,      // token bucket size on the phone
  bucketDebt: 5,        // buttons may push the bucket this far negative (they are never delayed)
};

// Cloudflare Workers Free plan (checked 2026-12-09, see docs/BUDGET.md)
export const FREE_PLAN = {
  doRequestsPerDay: 100000,
  wsMessagesPerRequest: 20,
  doDurationGbSecPerDay: 13000,
  doMemoryGb: 0.125,
};

// Fixed overhead per room-hour of racing, in Durable Object *requests* (not messages):
// stats summary once a minute (60) + a few connects/reconnects (~10) + admin polling if open (120 + 120).
export const OVERHEAD_REQUESTS_PER_HOUR = 60 + 10 + 240;

/** Projected hours of racing per day for a given incoming message rate (messages/second, whole room). */
export function projectedHours(msgsPerSec) {
  if (!(msgsPerSec > 0)) return Infinity;
  const requestsPerHour = (msgsPerSec * 3600) / FREE_PLAN.wsMessagesPerRequest + OVERHEAD_REQUESTS_PER_HOUR;
  return FREE_PLAN.doRequestsPerDay / requestsPerHour;
}

/** Worst-case message rate for 4 phones at the given settings (every phone at its cap + TV broadcast). */
export function worstCaseRate(net) {
  return MAX_PLAYERS * net.steerHz + net.tvHz;
}

export const PLAYER_COLORS = ['#e6402e', '#2e7de6', '#f2c12e', '#36b24a', '#a24be0', '#f07e1f', '#1fc4c4', '#e84aa6'];

export const BTN = { ACCEL: 1, BRAKE: 2, DRIFT: 4, ITEM: 8, PAUSE: 16, RESET: 32 }; // RESET = "put my car back on the road" (hold the phone's Reset car button)

export function clampNet(input) {
  const out = {};
  for (const k of Object.keys(DEFAULT_NET)) {
    const [lo, hi] = SAFE_RANGES[k];
    let v = Number(input?.[k]);
    if (!Number.isFinite(v)) v = DEFAULT_NET[k];
    v = k === 'steerHz' ? Math.round(v * 10) / 10 : Math.round(v); // steering rate keeps one decimal
    out[k] = Math.min(hi, Math.max(lo, v));
  }
  return out;
}

// The karts, chosen on the phone. A kart is its looks, how it drives, and one special ability.
//   top, accel, grip, steer   multipliers on the normal car (KART in game/tuning.js)
//   the ability               one more number, used by game/kart.js (and race-logic.js for the slipstream)
// Balanced so that a clean race takes about the same time in each: test/cars.test.js checks it on every track.
// Models: public/models/karts/<id>.glb, made by scripts/karts. Pictures for menus: public/karts/<id>.webp.
export const KARTS = {
  classic: { name: 'Clubman', desc: 'Good at everything', top: 1, accel: 1, grip: 1, steer: 1,
    special: 'Quick sparks', does: 'Drift boosts charge faster', charge: 1.3 },
  ion: { name: 'Ion', desc: 'Fast and slippery', top: 1.025, accel: 1.06, grip: 0.8, steer: 0.94, scrub: 1.7,
    special: 'Long boost', does: 'Every boost lasts longer', boost: 1.3 },
  apex: { name: 'Apex', desc: 'Glued to the road', top: 0.99, accel: 0.94, grip: 1.35, steer: 1.08,
    special: 'Downforce', does: 'Keeps its speed in corners', scrub: 0.35 },
  retro: { name: 'Duchess', desc: 'Fastest on straights', top: 1.06, accel: 0.92, grip: 0.9, steer: 0.94, scrub: 1.8,
    special: 'Slipstream', does: 'Speeds up behind another kart', tow: 0.1 },
  monster: { name: 'Boulder', desc: 'Big and heavy', top: 0.98, accel: 0.96, grip: 1.1, steer: 0.96, scrub: 0.6,
    special: 'Off-road', does: 'Fast on grass, shoves others aside', offroad: 2.1, mass: 1.8 },
  compact: { name: 'Peanut', desc: 'Quick and nimble', top: 0.97, accel: 1.15, grip: 1.1, steer: 1.12, scrub: 0.55,
    special: 'Bounce back', does: 'Recovers faster from hits', recover: 1.5, mass: 0.85 },
};
/** 1 to 5 for the bars in the menus; 3 is a normal kart. */
export function kartStats(id) {
  const k = KARTS[id], bar = (v, lo, hi) => Math.max(1, Math.min(5, Math.round(3 + (v < 1 ? -2 * (1 - v) / (1 - lo) : 2 * (v - 1) / (hi - 1)))));
  return [['Speed', bar(k.top, 0.97, 1.06)], ['Acceleration', bar(k.accel, 0.9, 1.15)], ['Grip', bar(k.grip, 0.8, 1.35)], ['Steering', bar(k.steer, 0.92, 1.12)]];
}
export const cleanKart = (k) => (Object.hasOwn(KARTS, k) ? k : 'classic');
