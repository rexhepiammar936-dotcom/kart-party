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
  let a = angle - center;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  const maxA = 35 / sensitivity;
  const mag = Math.abs(a);
  if (mag <= deadZone) return 0;
  return Math.sign(a) * Math.min(1, (mag - deadZone) / Math.max(1, maxA - deadZone));
}

export class Tilt {
  constructor() {
    this.angle = null;
    this.lastEvent = 0;
    this.listening = false;
    this.onEvent = (e) => {
      if (e.beta == null || e.gamma == null) return;
      const a = wheelAngle(e.beta, e.gamma, screenAngle());
      this.lastEvent = performance.now();
      if (a !== null) this.angle = this.angle == null ? a : this.angle + (a - this.angle) * 0.5; // light smoothing
    };
  }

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
