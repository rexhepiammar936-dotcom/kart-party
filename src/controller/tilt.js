// Tilt steering from DeviceOrientation, robust in any landscape orientation.
//
// From beta/gamma we rebuild the "world up" vector in device coordinates (alpha is not needed):
//   up = (-cos(b)·sin(g), sin(b), cos(b)·cos(g))
// then rotate it into screen coordinates using the screen orientation angle, and take the angle
// of "up" within the screen plane. Turning the phone like a steering wheel changes that angle,
// whether the phone is held upright or tilted back, and there is no gimbal jump at beta = 90°.

const D2R = Math.PI / 180;

export function screenAngle() {
  const a = screen.orientation?.angle ?? window.orientation ?? 0;
  return ((a % 360) + 360) % 360;
}

/** Which way is up on the phone, in its own coordinates (x to the right, y to the top in portrait). */
export function deviceUp(beta, gamma) {
  const b = beta * D2R, g = gamma * D2R;
  return { x: -Math.cos(b) * Math.sin(g), y: Math.sin(b) };
}

/** Wheel angle in degrees (positive = turned right / clockwise). */
export function wheelAngle(beta, gamma, scrAngle) {
  const b = beta * D2R, g = gamma * D2R, t = scrAngle * D2R;
  const ux = -Math.cos(b) * Math.sin(g);
  const uy = Math.sin(b);
  const sx = ux * Math.cos(t) - uy * Math.sin(t);
  const sy = ux * Math.sin(t) + uy * Math.cos(t);
  if (Math.hypot(sx, sy) < 0.15) return null; // phone lying flat: no usable reading
  return -Math.atan2(sx, sy) / D2R;
}

/** Map a wheel angle to steering in [-1, 1]. */
export function angleToSteer(angle, center, sensitivity, deadZone) {
  const a = angleDiff(center, angle);
  const maxA = 35 / sensitivity;
  const mag = Math.abs(a);
  if (mag <= deadZone) return 0;
  return Math.sign(a) * Math.min(1, (mag - deadZone) / Math.max(1, maxA - deadZone));
}

/** Difference b - a in degrees, wrapped to [-180, 180). */
export function angleDiff(a, b) { return ((b - a + 540) % 360) - 180; }

/**
 * Centre from a list of recent readings [{t, a}]: the middle reading of the last `windowMs`, but only if
 * the phone was held steady (all readings within `maxSpread` degrees). Returns null if not steady yet.
 */
export function steadyCenter(samples, now, windowMs = 500, maxSpread = 4, minCount = 5) {
  const recent = samples.filter((x) => now - x.t <= windowMs);
  if (recent.length < minCount) return null;
  const ref = recent[recent.length - 1].a;
  const rel = recent.map((x) => angleDiff(ref, x.a)).sort((p, q) => p - q); // relative to the newest, so ±180 is fine
  if (rel[rel.length - 1] - rel[0] > maxSpread) return null;
  let c = ref + rel[rel.length >> 1];
  if (c >= 180) c -= 360;
  if (c < -180) c += 360;
  return c;
}

export class Tilt {
  constructor() {
    this.angle = null;
    this.lastEvent = 0;
    this.listening = false;
    this.samples = []; // recent raw readings, for steady centring
    this.lastScreen = null;
    this.viewAngle = screenAngle; // the angle the controller is shown at (the page can turn it, see main.js)
    this.onRaw = null;            // optional: (beta, gamma) for every reading
    this.onEvent = (e) => {
      if (e.beta == null || e.gamma == null) return;
      this.onRaw?.(e.beta, e.gamma);
      const scr = this.viewAngle();
      if (scr !== this.lastScreen) { this.lastScreen = scr; this.reset(); } // phone turned: old readings don't count
      const a = wheelAngle(e.beta, e.gamma, scr);
      const now = performance.now();
      this.lastEvent = now;
      if (a === null) return;
      this.samples.push({ t: now, a });
      while (this.samples.length && now - this.samples[0].t > 1500) this.samples.shift();
      // light smoothing, wrapped so readings either side of ±180 don't average to nonsense
      this.angle = this.angle == null ? a : this.angle + angleDiff(this.angle, a) * 0.5;
    };
  }

  reset() { this.angle = null; this.samples = []; }

  /** "Straight ahead" if the phone has been steady for the last half second, else null. */
  steady(windowMs = 500, maxSpread = 4) { return steadyCenter(this.samples, performance.now(), windowMs, maxSpread); }

  static needsPermission() {
    return typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
  }

  /** Must be called from a user tap on iOS. Resolves 'granted' | 'denied' | 'unsupported'. */
  static async requestPermission() {
    if (typeof DeviceOrientationEvent === 'undefined') return 'unsupported';
    if (!Tilt.needsPermission()) return 'granted';
    try { return (await DeviceOrientationEvent.requestPermission()) === 'granted' ? 'granted' : 'denied'; }
    catch { return 'denied'; }
  }

  start() {
    if (this.listening) return;
    this.listening = true;
    addEventListener('deviceorientation', this.onEvent);
  }

  stop() {
    this.listening = false;
    removeEventListener('deviceorientation', this.onEvent);
  }

  /** True once real sensor data has arrived recently. */
  alive() { return performance.now() - this.lastEvent < 1500; }
}
