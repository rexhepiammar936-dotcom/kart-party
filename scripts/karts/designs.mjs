// The six karts of Kart Party. All original designs. Each returns {K, wheels: [front, rear], exhausts}.
import { Kart, F, fin, box, cyl, ball, lathe, torus, tube, plate, loft, wing, wheel, driver, steering, seat, suspension, lamp } from './kit.mjs';
const JET = fin('#ff9a3a', 0.3, 0, 0, 170);
const M = { mirror: true }, PI = Math.PI;

/** Clubman: the classic. Open tube frame, side pods, nose fairing, big engine on show behind the seat. */
function classic() {
  const K = new Kart('classic');
  const f = [0.92, 0.36, 1.55], r = [0.9, 0.42, -1.45];
  // floor tray and tube frame
  K.add(plate([[-1.9, 0], [1.9, 0], [2.0, 0.05], [-1.9, 0.05]], 1.0), F.carbon, { at: [0, 0.17, 0] });
  for (const d of [-1, 1]) K.add(tube([[d * 0.42, 0.28, 2.0], [d * 0.5, 0.27, 1.1], [d * 0.62, 0.27, 0.2], [d * 0.58, 0.27, -0.8], [d * 0.48, 0.34, -1.95]], 0.05), F.chrome);
  for (const z of [1.55, 0.62, -0.5, -1.45]) K.add(tube([[-0.66, 0.29, z], [0.66, 0.29, z]], 0.045, 1), F.dark);
  // side pods with a white flash
  const pod = loft([{ z: -0.78, y: 0, w: 0.1, h: 0.1 }, { z: -0.7, y: 0, w: 0.21, h: 0.17 }, { z: 0, y: 0.01, w: 0.25, h: 0.21 }, { z: 0.6, y: 0, w: 0.24, h: 0.2 }, { z: 0.95, y: -0.02, w: 0.15, h: 0.13 }, { z: 1.02, y: -0.02, w: 0.06, h: 0.06 }].map((s) => ({ ...s, n: 3.4, m: 3.4 })), { rings: 26, sides: 28 });
  K.add(pod, (c, n, { u, v }) => (v < 0.06 || v > 0.94 ? (u > 0.12 && u < 0.86 ? F.white : F.paint) : F.paint), { at: [0.84, 0.42, -0.02], ...M });
  K.add(tube([[0.6, 0.2, 0.98], [1.13, 0.2, 0.86], [1.17, 0.2, 0], [1.13, 0.2, -0.72], [0.6, 0.2, -0.82]], 0.04), F.black, M);
  // nose fairing: steering fairing with number plate, bumper
  K.add(loft([{ z: 0.72, y: 0.74, w: 0.24, h: 0.05, d: 0.04 }, { z: 0.9, y: 0.68, w: 0.3, h: 0.14, d: 0.1 }, { z: 1.35, y: 0.5, w: 0.36, h: 0.17, d: 0.14 }, { z: 1.85, y: 0.36, w: 0.48, h: 0.13, d: 0.12 }, { z: 2.2, y: 0.28, w: 0.56, h: 0.07, d: 0.08 }, { z: 2.28, y: 0.27, w: 0.46, h: 0.03, d: 0.04 }], { rings: 30, sides: 36 }), (c, n) => (n.y > 0.25 && Math.abs(c.x) < 0.115 ? F.white : F.paint));
  K.add(cyl(0.2, 0.2, 0.03, 26), F.white, { at: [0, 0.655, 1.33], rot: [0.42, 0, 0] }); K.add(torus(0.2, 0.018, 6, 26), F.black, { at: [0, 0.668, 1.335], rot: [PI / 2 + 0.42, 0, 0] });
  K.add(loft([{ z: -0.95, y: 0, w: 0.05, h: 0.07 }, { z: -0.8, y: 0, w: 0.13, h: 0.11 }, { z: 0, y: 0, w: 0.16, h: 0.13 }, { z: 0.8, y: 0, w: 0.13, h: 0.11 }, { z: 0.95, y: 0, w: 0.05, h: 0.07 }].map((s) => ({ ...s, n: 3 })), { rings: 24, sides: 18 }), (c) => (Math.abs(c.x) > 0.62 ? F.white : F.paint), { at: [0, 0.27, 2.32], rot: [0, PI / 2, 0] });
  lamp(K, [0.33, 0.42, 2.2], 0.075, F.lens, F.chrome, 1);
  // engine: finned cylinder block, carburettor, air box, chain cover, curved exhaust with silencer
  K.add(box(0.5, 0.3, 0.52, 0.05), F.steel, { at: [0.3, 0.46, -1.22] });
  for (let i = 0; i < 7; i++) K.add(box(0.46, 0.022, 0.46, 0.01, 1), i % 2 ? F.dark : F.steel, { at: [0.3, 0.63 + i * 0.042, -1.22] });
  K.add(box(0.34, 0.09, 0.34, 0.03), F.paint, { at: [0.3, 0.95, -1.22] }); K.add(cyl(0.05, 0.05, 0.12, 10), F.gold, { at: [0.3, 1.03, -1.22] });
  K.add(cyl(0.09, 0.07, 0.16, 14), F.gold, { at: [0.0, 0.72, -1.2], rot: [0, 0, PI / 2] }); K.add(cyl(0.13, 0.13, 0.26, 18), F.black, { at: [-0.16, 0.76, -1.2], rot: [0, 0, PI / 2] }); K.add(torus(0.13, 0.02, 6, 20), F.paint, { at: [-0.29, 0.76, -1.2], rot: [0, PI / 2, 0] });
  K.add(tube([[0.3, 0.7, -1.44], [0.32, 0.66, -1.68], [0.1, 0.52, -1.85], [-0.22, 0.5, -1.86]], 0.055, 16, 10), F.copper);
  K.add(lathe([[0.001, 0], [0.06, 0], [0.13, 0.08], [0.13, 0.5], [0.08, 0.6], [0.055, 0.6], [0.055, 0.72], [0.001, 0.72]], 20), F.chrome, { at: [-0.18, 0.52, -1.86], rot: [0, 0, PI / 2] });
  K.add(tube([[-0.86, 0.52, -1.86], [-0.93, 0.53, -1.93], [-0.93, 0.56, -2.1]], 0.055, 8, 10), F.chrome);
  // rear bumper, number plate, tail lights
  K.add(tube([[-1.05, 0.34, -1.95], [-0.95, 0.33, -2.12], [0, 0.33, -2.16], [0.95, 0.33, -2.12], [1.05, 0.34, -1.95]], 0.06, 24, 10), F.black);
  K.add(tube([[0.5, 0.33, -2.1], [0.5, 0.98, -1.78], [0, 1.06, -1.74], [-0.5, 0.98, -1.78], [-0.5, 0.33, -2.1]], 0.036, 24, 8), F.chrome);
  K.add(box(0.72, 0.34, 0.04, 0.05), F.white, { at: [0, 0.84, -1.87], rot: [0.42, 0, 0] }); K.add(box(0.78, 0.4, 0.025, 0.06), F.paint, { at: [0, 0.84, -1.85], rot: [0.42, 0, 0] });
  for (let i = 0; i < 16; i++) { const y = (i % 2 ? 0.045 : -0.045), a = 0.42; if (i % 2 === (i >> 1) % 2) continue; K.add(box(0.075, 0.085, 0.012, 0.003), F.black, { at: [-0.2625 + (i >> 1) * 0.075, 0.84 + y * Math.cos(a) + 0.022 * Math.sin(a), -1.87 + y * Math.sin(a) - 0.022 * Math.cos(a)], rot: [a, 0, 0] }); } // checkered plate
  lamp(K, [0.68, 0.46, -2.16], 0.08);
  suspension(K, f, [0.42, 0.34, 1.5]); K.add(tube([[-0.86, 0.42, -1.45], [0.86, 0.42, -1.45]], 0.05, 1, 10), F.steel);
  seat(K, [0, 0.32, -0.62], { w: 0.37, h: 0.8 });
  steering(K, [0, 0.93, 0.28], 0.21, -0.62); driver(K, [0, 0.42, -0.42], { hands: { w: 0.19, y: 0.97, z: 0.26 } });
  const w = { W: 0.34, spokes: 5, rim: F.white };
  return { K, front: { at: f, o: { R: 0.36, ...w } }, rear: { at: r, o: { R: 0.42, ...w, W: 0.5 } }, exhausts: [[-0.93, 0.56, -2.12]] };
}

/** Ion: the futuristic one. A folded wedge with covered wheels, a glass nose canopy and twin thrusters. */
function ion() {
  const K = new Kart('ion'), f = [0.93, 0.37, 1.62], r = [0.95, 0.41, -1.5], W = fin('#eef1f6', 0.22, 0.15), G = F.glow;
  const hull = loft([{ z: -2.2, y: 0.5, w: 0.46, h: 0.2, d: 0.14 }, { z: -1.9, y: 0.52, w: 0.6, h: 0.3, d: 0.26 }, { z: -1.0, y: 0.5, w: 0.62, h: 0.32, d: 0.28 }, { z: -0.1, y: 0.42, w: 0.66, h: 0.22, d: 0.2 }, { z: 0.8, y: 0.42, w: 0.6, h: 0.27, d: 0.2 }, { z: 1.7, y: 0.35, w: 0.44, h: 0.17, d: 0.15 }, { z: 2.45, y: 0.25, w: 0.22, h: 0.06, d: 0.05 }, { z: 2.55, y: 0.24, w: 0.06, h: 0.02, d: 0.02 }].map((s) => ({ ...s, n: 3.6, m: 5 })), { rings: 44, sides: 40 });
  K.add(hull, (c, n, { v }) => (n.y < -0.3 ? F.carbon : v > 0.2 && v < 0.3 && c.z > 0.3 ? F.black : Math.abs(v - 0.5) > 0.44 || Math.abs(v - 0.5) < 0.03 ? F.black : F.paint));
  for (const d of [-1, 1]) K.add(tube([[d * 0.6, 0.4, 0.9], [d * 0.675, 0.42, 0], [d * 0.63, 0.5, -1.0], [d * 0.6, 0.53, -1.9]], 0.02, 24, 6), G);
  // blade fenders over every wheel, joined by a side sill
  const fender = (z, y, len, w, x) => K.add(loft([{ z: -len, y: -0.2, w: 0.05, h: 0.03 }, { z: -len * 0.72, y: -0.02, w: w * 0.9, h: 0.06 }, { z: 0, y: 0.12, w, h: 0.085 }, { z: len * 0.62, y: 0.0, w: w * 0.94, h: 0.065 }, { z: len * 1.02, y: -0.24, w: w * 0.55, h: 0.03 }].map((s) => ({ ...s, n: 4, m: 4 })), { rings: 24, sides: 24 }), (c, n) => (Math.abs(c.x - x) < 0.035 && n.y > 0.3 ? G : n.y < -0.2 ? F.black : W), { at: [x, y, z], ...M });
  fender(1.62, 0.71, 0.68, 0.23, 0.95); fender(-1.5, 0.83, 0.78, 0.27, 0.98);
  K.add(loft([{ z: -0.86, y: 0, w: 0.09, h: 0.13 }, { z: -0.5, y: 0, w: 0.2, h: 0.17 }, { z: 0.4, y: -0.02, w: 0.17, h: 0.13 }, { z: 1.0, y: -0.02, w: 0.05, h: 0.06 }].map((s) => ({ ...s, n: 4, m: 4 })), { rings: 20, sides: 24 }), (c, n, { u, v }) => (u < 0.03 ? F.black : v < 0.05 || v > 0.95 ? G : W), { at: [0.86, 0.36, 0], ...M });
  for (const [z, x] of [[1.62, 0.74], [-1.5, 0.74]]) K.add(plate([[-0.14, 0], [0.12, 0], [0.05, 0.4], [-0.1, 0.4]], 0.05), F.black, { at: [x, 0.42, z], ...M });
  // cockpit: rim, wrap-around windscreen
  K.add(loft([{ z: -0.95, y: 0, w: 0.2, h: 0.03 }, { z: -0.8, y: 0, w: 0.4, h: 0.05 }, { z: 0, y: -0.02, w: 0.46, h: 0.06 }, { z: 0.62, y: 0.03, w: 0.38, h: 0.05 }, { z: 0.8, y: 0.03, w: 0.16, h: 0.03 }], { rings: 18, sides: 24 }), F.black, { at: [0, 0.68, -0.02] });
  K.add(loft([{ z: 0.32, y: 0.7, w: 0.44, h: 0.44, d: 0.02 }, { z: 0.5, y: 0.69, w: 0.43, h: 0.36, d: 0.02 }, { z: 0.95, y: 0.63, w: 0.36, h: 0.14, d: 0.02 }, { z: 1.25, y: 0.56, w: 0.2, h: 0.02, d: 0.02 }], { rings: 14, sides: 30 }), (c, n) => (n.z < -0.8 ? null : c.z < 0.38 ? F.black : F.glass));
  // twin thrusters and tail fins
  for (const d of [-1, 1]) {
    K.add(lathe([[0.001, 0.1], [0.12, 0.1], [0.17, 0], [0.23, 0], [0.26, 0.12], [0.25, 0.7], [0.2, 0.92], [0.001, 1.0]], 26), (c, n) => (c.z < -2.29 && n.z < -0.2 && Math.hypot(c.x - d * 0.33, c.y - 0.62) < 0.15 ? JET : c.z < -2.05 ? F.dark : W), { at: [d * 0.33, 0.62, -2.4], rot: [PI / 2, 0, 0] });
    K.add(torus(0.262, 0.018, 6, 28), G, { at: [d * 0.33, 0.62, -2.12] });
    K.add(plate([[-0.42, 0], [0.42, 0], [-0.24, 0.52], [-0.52, 0.56]], 0.05), (c) => (c.y > 1.22 ? G : F.paint), { at: [d * 0.56, 0.78, -1.9], rot: [0, 0, -d * 0.28] });
  }
  K.add(wing({ span: 1.5, chord: 0.36, camber: 0.04, sweep: 0.14, seg: 12 }), (c) => (Math.abs(c.x) > 0.62 ? G : F.black), { at: [0, 1.32, -2.14], rot: [-0.12, 0, 0] });
  K.add(box(1.24, 0.045, 0.03, 0.01, 1), F.brake, { at: [0, 0.9, -2.2] });
  K.add(box(0.42, 0.035, 0.03, 0.01, 1), F.lens, { at: [0.3, 0.375, 2.21], rot: [0, 0.35, -0.16], ...M });
  K.add(wing({ span: 1.9, chord: 0.36, camber: 0.02, t: 0.035, sweep: 0.3, seg: 12 }), (c) => (Math.abs(c.x) > 0.84 ? G : F.carbon), { at: [0, 0.16, 2.4] });
  suspension(K, f, [0.44, 0.4, 1.5], { spring: G, up: 0.16 }); suspension(K, r, [0.52, 0.45, -1.45], { spring: G, up: 0.26 });
  seat(K, [0, 0.42, -0.66], { w: 0.33, h: 0.68, trim: W });
  steering(K, [0, 0.95, 0.2], 0.17, -0.5); driver(K, [0, 0.42, -0.42], { s: 0.95, hands: { w: 0.16, y: 0.97, z: 0.18 }, suit: F.black, sleeve: F.paint });
  const w = { style: 'turbine', rim: F.dark, slick: true, rimR: 0.27 };
  return { K, front: { at: f, o: { R: 0.37, W: 0.32, ...w } }, rear: { at: r, o: { R: 0.42, W: 0.42, ...w, rimR: 0.3 } }, exhausts: [[0.33, 0.62, -2.42], [-0.33, 0.62, -2.42]] };
}

/** Apex: the aerodynamic racer. Raised needle nose, sculpted side pods, halo, shark fin and a huge rear wing. */
function apex() {
  const K = new Kart('apex'), f = [0.95, 0.38, 1.72], r = [0.95, 0.44, -1.58];
  K.add(loft([{ z: -2.1, y: 0.52, w: 0.12, h: 0.1, d: 0.12 }, { z: -1.6, y: 0.56, w: 0.24, h: 0.3, d: 0.26 }, { z: -0.95, y: 0.56, w: 0.34, h: 0.52, d: 0.32 }, { z: -0.55, y: 0.5, w: 0.4, h: 0.36, d: 0.26 }, { z: 0.1, y: 0.5, w: 0.4, h: 0.22, d: 0.26 }, { z: 0.8, y: 0.54, w: 0.33, h: 0.24, d: 0.22 }, { z: 1.6, y: 0.5, w: 0.22, h: 0.15, d: 0.13 }, { z: 2.3, y: 0.4, w: 0.15, h: 0.08, d: 0.08 }, { z: 2.55, y: 0.36, w: 0.08, h: 0.03, d: 0.03 }], { rings: 48, sides: 36 }), (c, n, { v }) => (v > 0.21 && v < 0.29 ? F.white : c.z > 2.2 ? F.white : F.paint));
  // side pods with intakes and louvres
  K.add(loft([{ z: -1.35, y: 0.32, w: 0.1, h: 0.08, d: 0.08 }, { z: -0.9, y: 0.36, w: 0.22, h: 0.15, d: 0.16 }, { z: -0.1, y: 0.42, w: 0.29, h: 0.23, d: 0.22 }, { z: 0.44, y: 0.43, w: 0.28, h: 0.23, d: 0.2 }, { z: 0.6, y: 0.43, w: 0.25, h: 0.2, d: 0.17 }].map((s) => ({ ...s, n: 3.8, m: 4 })), { rings: 26, sides: 30 }), (c, n, { u, v }) => (u >= 0.99 ? F.black : n.y < -0.5 ? F.carbon : v > 0.02 && v < 0.09 ? F.white : F.paint), { at: [0.56, 0.02, 0], ...M });
  for (let i = 0; i < 4; i++) K.add(box(0.2, 0.02, 0.045, 0.008, 1), F.black, { at: [0.58, 0.655 - i * 0.012 - i * i * 0.004, -0.1 - i * 0.13], rot: [0.35, 0, 0], ...M });
  // floor, front wing, nose pylons, barge boards
  K.add(plate([[-1.95, 0], [1.05, 0], [1.2, 0.04], [-1.95, 0.05]], 1.5, 0.015), F.carbon, { at: [0, 0.14, 0] });
  for (const [z, y, c, col] of [[2.42, 0.17, 0.34, F.white], [2.22, 0.245, 0.2, F.paint], [2.08, 0.31, 0.14, F.white]]) K.add(wing({ span: 2.12, chord: c, camber: 0.03, t: 0.035, sweep: 0.1, seg: 14 }), (p) => (Math.abs(p.x) < 0.2 ? F.black : col), { at: [0, y, z], rot: [-0.12, 0, 0] });
  K.add(plate([[-0.42, 0], [0.24, 0], [0.18, 0.14], [-0.4, 0.3]], 0.035), F.paint, { at: [1.06, 0.12, 2.3], ...M }); K.add(plate([[-0.14, 0], [0.12, 0], [0.12, 0.18], [-0.12, 0.2]], 0.03), F.black, { at: [0.12, 0.18, 2.36], ...M });
  K.add(plate([[-0.3, 0], [0.26, 0], [0.12, 0.3], [-0.3, 0.22]], 0.025), F.carbon, { at: [0.62, 0.16, 0.92], rot: [0, 0.18, 0], ...M });
  // halo, air box, shark fin
  K.add(tube([[-0.36, 0.78, -0.5], [-0.38, 1.12, -0.25], [-0.22, 1.17, 0.35], [0, 1.15, 0.52], [0.22, 1.17, 0.35], [0.38, 1.12, -0.25], [0.36, 0.78, -0.5]], 0.04, 30, 9), F.black); K.add(tube([[0, 1.15, 0.52], [0, 0.78, 0.78]], 0.035, 1, 8), F.black);
  K.add(loft([{ z: -1.3, y: 1.0, w: 0.05, h: 0.05, d: 0.2 }, { z: -0.92, y: 1.12, w: 0.14, h: 0.14, d: 0.24 }, { z: -0.72, y: 1.18, w: 0.17, h: 0.15, d: 0.2 }], { rings: 12, sides: 20 }), (c, n, { u }) => (u >= 0.99 ? F.black : F.paint));
  K.add(plate([[-2.1, 0.62], [-0.95, 0.98], [-0.9, 1.2], [-1.95, 1.12]], 0.035), (c) => (c.z < -1.7 ? F.white : F.paint));
  // rear wing
  for (const [y, c, a, col] of [[1.42, 0.42, -0.16, F.paint], [1.53, 0.2, -0.5, F.white], [0.86, 0.3, -0.1, F.carbon]]) K.add(wing({ span: 1.72, chord: c, camber: 0.05, t: 0.045, seg: 10 }), col, { at: [0, y, y > 1.5 ? -2.42 : -2.18], rot: [a, 0, 0] });
  K.add(plate([[-0.42, 0], [0.32, 0.1], [0.3, 0.8], [-0.46, 0.84]], 0.04), (c) => (c.y > 1.25 ? F.white : F.paint), { at: [0.87, 0.78, -2.2], ...M });
  K.add(tube([[0.1, 0.62, -1.95], [0.13, 1.0, -2.18], [0.13, 1.4, -2.2]], 0.03, 8, 7), F.black, M);
  for (let i = -3; i <= 3; i++) K.add(plate([[-0.3, 0], [0.22, 0], [-0.3, 0.2]], 0.02), F.black, { at: [i * 0.17, 0.17, -2.0] });
  K.add(box(0.1, 0.2, 0.05, 0.02), F.brake, { at: [0, 0.55, -2.22] }); K.add(box(0.03, 0.34, 0.03, 0.01, 1), F.brake, { at: [0.87, 1.15, -2.66], ...M });
  K.add(lathe([[0.07, 0], [0.1, 0], [0.09, 0.4], [0.05, 0.42], [0.06, 0.05]], 18), F.copper, { at: [0.16, 0.62, -2.24], rot: [PI / 2 - 0.12, 0, 0], ...M });
  K.add(box(0.13, 0.05, 0.05, 0.02), F.lens, { at: [0.44, 0.6, 0.62], rot: [0, 0.2, 0], ...M });
  K.add(box(0.13, 0.07, 0.06, 0.03), F.paint, { at: [0.5, 0.84, 0.62], ...M }); K.add(tube([[0.38, 0.74, 0.56], [0.48, 0.83, 0.6]], 0.014, 1, 5), F.black, M);
  suspension(K, f, [0.24, 0.5, 1.6], { spring: F.red, up: 0.08 }); suspension(K, r, [0.26, 0.52, -1.5], { spring: F.red, up: 0.2 });
  seat(K, [0, 0.4, -0.6], { w: 0.3, h: 0.66 });
  steering(K, [0, 0.86, 0.22], 0.15, -0.4); driver(K, [0, 0.36, -0.36], { s: 0.92, hands: { w: 0.14, y: 0.88, z: 0.2 }, suit: F.white, sleeve: F.paint });
  const w = { style: 'twin', spokes: 7, rim: F.black, slick: true, cap: F.gold, tyreLine: F.yellow };
  return { K, front: { at: f, o: { R: 0.38, W: 0.36, ...w } }, rear: { at: r, o: { R: 0.44, W: 0.5, ...w, rimR: 0.27 } }, exhausts: [[0.16, 0.64, -2.28], [-0.16, 0.64, -2.28]] };
}

/** Duchess: the 1950s cigar. Polished barrel body, chrome grille, wire wheels, a row of pipes down each side. */
function retro() {
  const K = new Kart('retro'), f = [0.93, 0.43, 1.52], r = [0.93, 0.47, -1.42], ivory = F.cream;
  K.add(loft([{ z: -2.45, y: 0.62, w: 0.03, h: 0.03 }, { z: -2.25, y: 0.62, w: 0.2, h: 0.19 }, { z: -1.6, y: 0.65, w: 0.44, h: 0.38, d: 0.36 }, { z: -0.75, y: 0.62, w: 0.55, h: 0.36, d: 0.38 }, { z: 0.0, y: 0.6, w: 0.56, h: 0.27, d: 0.36 }, { z: 0.7, y: 0.62, w: 0.52, h: 0.34, d: 0.36 }, { z: 1.4, y: 0.61, w: 0.44, h: 0.34, d: 0.32 }, { z: 1.95, y: 0.58, w: 0.35, h: 0.29, d: 0.26 }, { z: 2.12, y: 0.57, w: 0.31, h: 0.25, d: 0.23 }].map((s) => ({ ...s, n: 2.2, m: 2.2 })), { rings: 52, sides: 44 }), (c, n, { u, v }) => (u >= 0.995 ? F.black : (v > 0.178 && v < 0.205) || (v > 0.295 && v < 0.322) || (v > 0.23 && v < 0.27 && c.z < 1.9) ? ivory : F.paint));
  // grille, badge, bonnet straps, louvres
  K.add(torus(1, 0.09, 10, 34), F.chrome, { at: [0, 0.58, 2.12], s: [0.32, 0.255, 0.5] });
  for (let i = -5; i <= 5; i++) { const x = i * 0.05, h = 0.235 * Math.sqrt(1 - (x / 0.31) ** 2); K.add(tube([[x, 0.58 - h, 2.13], [x, 0.58, 2.17], [x, 0.58 + h, 2.13]], 0.011, 6, 5), F.chrome); }
  K.add(ball(0.05, 12, 8), F.gold, { at: [0, 0.87, 2.1] });
  for (const z of [1.72, 0.78]) K.add(torus(1, 0.016, 5, 40), F.tan, { at: [0, z > 1 ? 0.6 : 0.62, z], s: z > 1 ? [0.392, 0.325, 2.4] : [0.522, 0.36, 2.4] });
  for (let i = 0; i < 7; i++) K.add(box(0.03, 0.2, 0.035, 0.012, 1), F.paintDark, { at: [0.482 - i * 0.004, 0.72, 1.44 - i * 0.09], rot: [0, 0, 0.32], ...M });
  // round headlights on stalks, tail lamps, bumpers
  K.add(lathe([[0.001, 0], [0.07, 0.02], [0.14, 0.12], [0.165, 0.24], [0.15, 0.25], [0.001, 0.25]], 22), F.chrome, { at: [0.46, 0.78, 1.74], rot: [PI / 2, 0, 0], ...M }); K.add(ball(0.145, 18, 10), F.lens, { at: [0.46, 0.78, 1.975], s: [1, 1, 0.35], ...M }); K.add(tube([[0.36, 0.62, 1.8], [0.46, 0.68, 1.85]], 0.026, 1, 6), F.chrome, M);
  lamp(K, [0.26, 0.72, -2.12], 0.065);
  K.add(tube([[-0.62, 0.33, 2.02], [-0.42, 0.3, 2.3], [0, 0.29, 2.38], [0.42, 0.3, 2.3], [0.62, 0.33, 2.02]], 0.045, 20, 9), F.chrome); K.add(tube([[0.3, 0.3, 2.33], [0.3, 0.46, 2.0]], 0.03, 1, 6), F.chrome, M);
  // six pipes into one long side exhaust
  for (let i = 0; i < 4; i++) K.add(tube([[0.46, 0.62, 1.22 - i * 0.2], [0.66, 0.6, 1.17 - i * 0.2], [0.72, 0.48, 1.02 - i * 0.2]], 0.036, 9, 8), F.chrome, M);
  K.add(tube([[0.72, 0.48, 1.06], [0.73, 0.46, 0], [0.72, 0.45, -0.8], [0.64, 0.43, -1.0]], 0.066, 16, 11), F.chrome, M); K.add(tube([[0.64, 0.43, -1.0], [0.6, 0.41, -1.6], [0.62, 0.4, -2.14]], 0.05, 12, 10), F.chrome, M);
  for (const z of [0.3, -0.3]) K.add(torus(0.074, 0.014, 5, 16), F.dark, { at: [0.728, 0.455, z], ...M });
  // cockpit rim, aero screen, head fairing with fin, mirrors, roundel
  K.add(loft([{ z: -0.85, y: 0, w: 0.16, h: 0.03 }, { z: -0.62, y: 0.02, w: 0.38, h: 0.05 }, { z: 0, y: -0.03, w: 0.42, h: 0.05 }, { z: 0.42, y: 0.01, w: 0.34, h: 0.05 }, { z: 0.6, y: 0.02, w: 0.12, h: 0.03 }], { rings: 16, sides: 24 }), F.tan, { at: [0, 0.875, -0.02] });
  K.add(loft([{ z: 0.44, y: 0.88, w: 0.36, h: 0.3, d: 0.01 }, { z: 0.52, y: 0.88, w: 0.35, h: 0.25, d: 0.01 }, { z: 0.74, y: 0.9, w: 0.25, h: 0.02, d: 0.01 }], { rings: 10, sides: 26 }), (c, n) => (n.z < -0.8 ? null : c.z < 0.47 ? F.chrome : F.glass));
  K.add(loft([{ z: -1.9, y: 0.86, w: 0.03, h: 0.02 }, { z: -1.4, y: 0.98, w: 0.12, h: 0.14, d: 0.2 }, { z: -0.95, y: 1.06, w: 0.19, h: 0.24, d: 0.26 }, { z: -0.8, y: 1.08, w: 0.16, h: 0.2, d: 0.26 }], { rings: 18, sides: 22 }), (c, n, { v }) => (v > 0.21 && v < 0.29 ? ivory : F.paint));
  K.add(cyl(0.09, 0.075, 0.05, 16), F.chrome, { at: [0.52, 1.0, 0.56], rot: [PI / 2, 0, 0], ...M }); K.add(tube([[0.44, 0.86, 0.5], [0.52, 0.96, 0.55]], 0.014, 1, 5), F.chrome, M);
  K.add(cyl(0.21, 0.21, 0.06, 26), ivory, { at: [0.535, 0.64, -0.92], rot: [0, 0, PI / 2 + 0.04], ...M });
  K.add(cyl(0.1, 0.1, 0.05, 16), F.chrome, { at: [0.2, 0.99, -1.5], rot: [0.12, 0, -0.45] });
  suspension(K, f, [0.42, 0.5, 1.5], { spring: F.chrome, up: 0.14 }); K.add(tube([[-0.86, 0.47, -1.42], [0.86, 0.47, -1.42]], 0.055, 1, 10), F.dark); suspension(K, r, [0.46, 0.56, -1.4], { spring: F.chrome, up: 0.16 });
  seat(K, [0, 0.46, -0.7], { w: 0.33, h: 0.62, finish: F.tan, trim: F.tan });
  steering(K, [0, 1.03, 0.24], 0.21, -0.45); driver(K, [0, 0.5, -0.42], { s: 0.92, hands: { w: 0.2, y: 1.06, z: 0.22 }, suit: ivory, sleeve: F.tan, gear: 'goggles' });
  const w = { W: 0.27, style: 'wire', rim: F.chrome, tyreLine: F.white, cap: F.chrome };
  return { K, front: { at: f, o: { R: 0.43, ...w } }, rear: { at: r, o: { R: 0.47, ...w, W: 0.33 } }, exhausts: [[0.62, 0.4, -2.18], [-0.62, 0.4, -2.18]] };
}

/** Boulder: the off-road monster. Knobbly giant tyres, a stubby pick-up body high above them, cage, stacks, light bar. */
function monster() {
  const K = new Kart('monster'), f = [0.98, 0.6, 1.42], r = [0.98, 0.6, -1.36];
  // ladder chassis and body
  for (const d of [-1, 1]) K.add(box(0.12, 0.16, 3.7, 0.03), F.dark, { at: [d * 0.34, 0.68, 0] });
  for (const z of [1.7, 0.6, -0.5, -1.65]) K.add(box(0.7, 0.1, 0.12, 0.03), F.dark, { at: [0, 0.68, z] });
  const cab = loft([{ z: -2.0, y: 1.02, w: 0.6, h: 0.18, d: 0.2 }, { z: -1.9, y: 1.02, w: 0.68, h: 0.23, d: 0.25 }, { z: -0.9, y: 1.02, w: 0.7, h: 0.23, d: 0.27 }, { z: -0.6, y: 1.0, w: 0.7, h: 0.18, d: 0.26 }, { z: 0.3, y: 1.0, w: 0.7, h: 0.19, d: 0.26 }, { z: 0.6, y: 1.03, w: 0.68, h: 0.25, d: 0.27 }, { z: 1.5, y: 1.0, w: 0.62, h: 0.24, d: 0.24 }, { z: 1.95, y: 0.96, w: 0.56, h: 0.19, d: 0.2 }, { z: 2.05, y: 0.95, w: 0.48, h: 0.14, d: 0.14 }].map((s) => ({ ...s, n: 6, m: 5 })), { rings: 44, sides: 44 });
  K.add(cab, (c, n, { u, v }) => { if (n.y < -0.5) return F.black; const side = Math.abs(n.x) > 0.6; if (side) { const k = c.z * 0.55 + c.y; return k > 0.98 && k < 1.12 && c.z > -1.7 && c.z < 1.1 ? F.orange : k > 0.9 && k <= 0.98 && c.z > -1.7 && c.z < 1.1 ? F.black : F.paint; } return n.y > 0.5 && c.z > 0.7 && Math.abs(c.x) > 0.14 && Math.abs(c.x) < 0.27 ? F.black : F.paint; });
  // bonnet scoop with a blower
  K.add(box(0.36, 0.1, 0.52, 0.03), F.black, { at: [0, 1.28, 1.1] }); K.add(box(0.3, 0.16, 0.36, 0.04), F.steel, { at: [0, 1.38, 1.1] }); for (let i = 0; i < 6; i++) K.add(box(0.33, 0.02, 0.38, 0.006, 1), F.dark, { at: [0, 1.32 + i * 0.026, 1.1] });
  K.add(loft([{ z: 0.82, y: 1.5, w: 0.16, h: 0.05 }, { z: 1.1, y: 1.53, w: 0.2, h: 0.09 }, { z: 1.34, y: 1.53, w: 0.21, h: 0.11 }].map((s) => ({ ...s, n: 5, m: 5 })), { rings: 10, sides: 20 }), (c, n, { u }) => (u >= 0.99 ? F.black : F.chrome));
  // arches over the wheels
  const arch = (z) => { const p = []; for (let i = 0; i <= 10; i++) { const a = PI * 0.06 + (i / 10) * PI * 0.88; p.push([0, 0.62 + Math.sin(a) * 0.72, z + Math.cos(a) * 0.72]); } for (let i = 0; i < 10; i++) { const a = p[i], b = p[i + 1], my = (a[1] + b[1]) / 2, mz = (a[2] + b[2]) / 2, L = Math.hypot(b[1] - a[1], b[2] - a[2]); K.add(box(0.42, 0.05, L * 1.08, 0.02, 1), F.black, { at: [0.86, my, mz], rot: [-Math.atan2(b[1] - a[1], b[2] - a[2]), 0, 0], ...M }); } };
  arch(1.42); arch(-1.36);
  // roll cage with a light bar, bull bar, bed rails, spare wheel
  for (const d of [-1, 1]) K.add(tube([[d * 0.6, 1.18, 0.62], [d * 0.54, 1.72, 0.16], [d * 0.52, 1.98, -0.1], [d * 0.52, 2.0, -0.72], [d * 0.58, 1.86, -0.92], [d * 0.62, 1.2, -1.75]], 0.05, 28, 9), F.black);
  for (const [y, z] of [[1.99, -0.1], [2.0, -0.72], [1.52, 0.33]]) K.add(tube([[-0.53, y, z], [0.53, y, z]], 0.045, 1, 9), F.black); K.add(tube([[-0.55, 1.88, -0.9], [0.6, 1.24, -1.7]], 0.036, 1, 8), F.black); K.add(tube([[0.55, 1.88, -0.9], [-0.6, 1.24, -1.7]], 0.036, 1, 8), F.black);
  K.add(box(1.02, 0.16, 0.12, 0.04), F.black, { at: [0, 2.09, -0.06] }); for (let i = 0; i < 4; i++) K.add(cyl(0.066, 0.06, 0.05, 16), F.lens, { at: [-0.375 + i * 0.25, 2.09, 0.01], rot: [PI / 2, 0, 0] });
  K.add(tube([[-0.5, 0.72, 2.12], [-0.52, 1.0, 2.24], [-0.44, 1.2, 2.18], [0.44, 1.2, 2.18], [0.52, 1.0, 2.24], [0.5, 0.72, 2.12]], 0.05, 30, 9), F.chrome); K.add(tube([[-0.5, 0.88, 2.2], [0.5, 0.88, 2.2]], 0.04, 1, 8), F.chrome); K.add(box(0.86, 0.12, 0.05, 0.03), F.black, { at: [0, 0.95, 2.05] }); K.add(plate([[-0.3, 0], [0.12, 0.2], [0.14, 0.24], [-0.3, 0.05]], 0.9), F.steel, { at: [0, 0.56, 1.98] });
  K.add(box(0.2, 0.13, 0.06, 0.03), F.black, { at: [0.36, 1.05, 2.03], ...M }); K.add(box(0.16, 0.09, 0.05, 0.03), F.lens, { at: [0.36, 1.05, 2.06], ...M }); K.add(box(0.12, 0.24, 0.05, 0.02), F.brake, { at: [0.53, 1.06, -2.0], ...M });
  K.add(box(1.3, 0.13, 0.12, 0.04), F.steel, { at: [0, 0.76, -2.06] });
  K.add(torus(0.3, 0.13, 10, 24), F.rubber, { at: [0, 1.42, -1.42], rot: [1.15, 0, 0] }); K.add(cyl(0.2, 0.2, 0.12, 18), F.orange, { at: [0, 1.42, -1.42], rot: [1.15 - PI / 2, 0, 0] });
  // exhaust stacks
  K.add(cyl(0.075, 0.075, 0.9, 16), F.chrome, { at: [0.72, 1.5, -1.02], ...M }); K.add(tube([[0.72, 1.92, -1.02], [0.72, 2.03, -1.05], [0.72, 2.1, -1.2]], 0.075, 8, 12), F.chrome, M); for (let i = 0; i < 6; i++) K.add(torus(0.082, 0.012, 5, 16), F.dark, { at: [0.72, 1.3 + i * 0.08, -1.02], rot: [PI / 2, 0, 0], ...M });
  // long-travel suspension: axles, links, twin coil-overs
  for (const [z, s] of [[1.42, 1], [-1.36, -1]]) { K.add(tube([[-0.86, 0.6, z], [0.86, 0.6, z]], 0.075, 1, 12), F.dark); K.add(ball(0.17, 16, 12), F.orange, { at: [0, 0.6, z] }); K.add(tube([[0.62, 0.58, z], [0.36, 0.66, z - s * 0.72]], 0.04, 1, 8), F.orange, M); }
  suspension(K, f, [0.44, 0.76, 1.42], { spring: F.yellow, up: 0.34 }); suspension(K, r, [0.44, 0.76, -1.36], { spring: F.yellow, up: 0.34 });
  K.add(box(0.94, 0.07, 1.06, 0.03), F.black, { at: [0, 1.17, -0.16] });
  seat(K, [0, 1.14, -0.7], { w: 0.34, h: 0.62 }); steering(K, [0, 1.5, 0.2], 0.2, -0.55); driver(K, [0, 1.06, -0.46], { s: 0.92, hands: { w: 0.18, y: 1.54, z: 0.18 }, suit: F.orange, sleeve: F.black });
  const w = { R: 0.6, W: 0.52, rimR: 0.31, knobs: 15, style: 'spoke', spokes: 6, rim: F.steel, cap: F.orange };
  return { K, front: { at: f, o: w }, rear: { at: r, o: w }, exhausts: [[0.72, 2.12, -1.24], [-0.72, 2.12, -1.24]] };
}

/** Peanut: the little one. An egg on small wheels with round fenders, big friendly lamps, a luggage rack and a flag. */
function compact() {
  const K = new Kart('compact'), f = [0.82, 0.34, 1.18], r = [0.82, 0.34, -1.14], ivory = F.cream;
  K.add(loft([{ z: -1.95, y: 0.62, w: 0.12, h: 0.12, d: 0.12 }, { z: -1.8, y: 0.63, w: 0.42, h: 0.34, d: 0.32 }, { z: -1.2, y: 0.66, w: 0.62, h: 0.42, d: 0.42 }, { z: -0.6, y: 0.62, w: 0.68, h: 0.24, d: 0.4 }, { z: 0.1, y: 0.6, w: 0.68, h: 0.2, d: 0.38 }, { z: 0.6, y: 0.64, w: 0.64, h: 0.38, d: 0.4 }, { z: 1.3, y: 0.62, w: 0.54, h: 0.34, d: 0.36 }, { z: 1.8, y: 0.56, w: 0.34, h: 0.2, d: 0.24 }, { z: 1.95, y: 0.54, w: 0.1, h: 0.08, d: 0.08 }].map((s) => ({ ...s, n: 2.4, m: 2.8 })), { rings: 50, sides: 44 }), (c, n, { v }) => (c.y < 0.4 ? F.black : c.y < 0.56 ? ivory : v > 0.225 && v < 0.275 && c.z > 0.6 ? ivory : F.paint));
  K.add(tube([[-0.69, 0.555, 0], [-0.62, 0.555, 1.02], [-0.36, 0.555, 1.78], [0, 0.555, 1.97], [0.36, 0.555, 1.78], [0.62, 0.555, 1.02], [0.69, 0.555, 0], [0.63, 0.555, -1.1], [0.42, 0.555, -1.8], [0, 0.555, -1.97], [-0.42, 0.555, -1.8], [-0.63, 0.555, -1.1]], 0.02, 70, 6, true), F.chrome);
  // round fenders
  const fend = (z) => K.add(loft([{ z: -0.6, y: -0.24, w: 0.1, h: 0.04 }, { z: -0.46, y: 0.02, w: 0.21, h: 0.12, d: 0.08 }, { z: 0, y: 0.16, w: 0.24, h: 0.17, d: 0.08 }, { z: 0.46, y: 0.02, w: 0.21, h: 0.12, d: 0.08 }, { z: 0.6, y: -0.24, w: 0.1, h: 0.04 }], { rings: 22, sides: 24 }), (c, n) => (n.y < -0.4 ? F.black : F.paint), { at: [0.84, 0.58, z], ...M });
  fend(1.18); fend(-1.14);
  K.add(box(0.2, 0.07, 1.1, 0.03), F.black, { at: [0.78, 0.33, 0.02], ...M }); for (let i = 0; i < 5; i++) K.add(box(0.16, 0.015, 0.03, 0.005, 1), F.steel, { at: [0.8, 0.372, -0.34 + i * 0.17], ...M });
  // face: big lamps, smile grille, bumper
  K.add(lathe([[0.001, 0], [0.1, 0.02], [0.18, 0.12], [0.205, 0.26], [0.18, 0.28], [0.001, 0.28]], 24), F.paint, { at: [0.4, 0.78, 1.42], rot: [PI / 2 - 0.12, 0, 0], ...M }); K.add(torus(0.185, 0.024, 7, 26), F.chrome, { at: [0.4, 0.813, 1.69], rot: [-0.12, 0, 0], ...M }); K.add(ball(0.178, 20, 12), F.lens, { at: [0.4, 0.812, 1.685], s: [1, 1, 0.4], ...M });
  K.add(tube([[-0.26, 0.68, 1.83], [-0.13, 0.62, 1.9], [0, 0.6, 1.925], [0.13, 0.62, 1.9], [0.26, 0.68, 1.83]], 0.026, 16, 7), F.chrome);
  K.add(tube([[-0.76, 0.38, 1.62], [-0.4, 0.36, 2.0], [0, 0.35, 2.1], [0.4, 0.36, 2.0], [0.76, 0.38, 1.62]], 0.055, 22, 10), F.chrome); K.add(tube([[-0.76, 0.4, -1.62], [-0.4, 0.38, -2.0], [0, 0.37, -2.08], [0.4, 0.38, -2.0], [0.76, 0.4, -1.62]], 0.055, 22, 10), F.chrome);
  lamp(K, [0.4, 0.74, -1.84], 0.085);
  // cockpit rim and screen
  K.add(loft([{ z: -0.92, y: 0.06, w: 0.2, h: 0.04 }, { z: -0.72, y: 0.04, w: 0.46, h: 0.06 }, { z: 0, y: -0.02, w: 0.53, h: 0.06 }, { z: 0.42, y: 0.04, w: 0.44, h: 0.06 }, { z: 0.6, y: 0.08, w: 0.16, h: 0.04 }], { rings: 16, sides: 24 }), F.black, { at: [0, 0.83, -0.05] });
  K.add(loft([{ z: 0.42, y: 0.92, w: 0.46, h: 0.42, d: 0.01 }, { z: 0.52, y: 0.92, w: 0.45, h: 0.35, d: 0.01 }, { z: 0.8, y: 0.96, w: 0.32, h: 0.03, d: 0.01 }], { rings: 10, sides: 28 }), (c, n) => (n.z < -0.8 ? null : c.z < 0.46 ? F.chrome : F.glass));
  // luggage rack with a suitcase and a rolled blanket; whip aerial with a pennant
  for (const x of [-0.3, 0, 0.3]) K.add(tube([[x, 1.02, -0.95], [x, 1.12, -1.05], [x, 1.1, -1.7], [x, 0.94, -1.74]], 0.018, 12, 6), F.chrome); for (const z of [-1.05, -1.4, -1.7]) K.add(tube([[-0.36, 1.12, z], [0.36, 1.12, z]], 0.018, 1, 6), F.chrome);
  K.add(box(0.6, 0.24, 0.42, 0.05), F.tan, { at: [0, 1.26, -1.36] }); for (const x of [-0.17, 0.17]) K.add(box(0.05, 0.255, 0.435, 0.02, 1), F.black, { at: [x, 1.26, -1.36] }); K.add(tube([[-0.08, 1.38, -1.36], [0, 1.43, -1.36], [0.08, 1.38, -1.36]], 0.015, 8, 5), F.black); K.add(cyl(0.1, 0.1, 0.62, 16), F.paint, { at: [0, 1.46, -1.36], rot: [0, 0, PI / 2] });
  K.add(tube([[-0.5, 0.9, -1.55], [-0.53, 1.5, -1.7], [-0.55, 2.05, -1.98]], 0.012, 10, 5), F.black); K.add(plate([[0, 0], [0, 0.24], [-0.42, 0.12]], 0.02, 0.005), F.yellow, { at: [-0.55, 1.82, -1.92] });
  K.add(tube([[0.24, 0.36, -1.5], [0.26, 0.34, -1.95], [0.27, 0.36, -2.16]], 0.055, 8, 11), F.chrome);
  suspension(K, f, [0.46, 0.42, 1.12], { spring: F.yellow, up: 0.1 }); suspension(K, r, [0.46, 0.42, -1.1], { spring: F.yellow, up: 0.1 });
  seat(K, [0, 0.5, -0.66], { w: 0.4, h: 0.7, finish: ivory }); steering(K, [0, 1.06, 0.2], 0.21, -0.5); driver(K, [0, 0.52, -0.4], { s: 0.98, hands: { w: 0.19, y: 1.1, z: 0.18 }, suit: F.blue, sleeve: F.white });
  const w = { R: 0.34, W: 0.28, style: 'dish', cap: ivory, rim: F.chrome, tyreLine: F.white, rimR: 0.2 };
  return { K, front: { at: f, o: w }, rear: { at: r, o: w }, exhausts: [[0.27, 0.36, -2.2]] };
}

export const DESIGNS = { classic, ion, apex, retro, monster, compact };
export async function buildKart(id) {
  const d = DESIGNS[id](), piv = {};
  for (const [end, name] of [['front', 'front'], ['rear', 'rear']]) for (const side of [1, -1]) { const node = `wheel-${name}-${side > 0 ? 'left' : 'right'}`, [x, y, z] = d[end].at; wheel(d.K, node, side, d[end].o); piv[node] = [x * side, y, z]; }
  const marks = Object.fromEntries(d.exhausts.map((p, i) => [`exhaust-${i + 1}`, p]));
  const raw = d.K.tris, count = (o) => Object.values(o).reduce((s, n) => s + n.idx.length / 3, 0);
  const far = await d.K.simplify(0.02, 0.022), near = await d.K.simplify(0.2, 0.0018);
  d.K.nodes = { ...near, ...Object.fromEntries(Object.entries(far).map(([k, v]) => [k + '~far', v])) };
  return { raw, tris: count(near), far: count(far), glb: d.K.glb(piv, marks, { frontRadius: d.front.o.R, rearRadius: d.rear.o.R }) };
}
