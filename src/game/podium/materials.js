// Materials and helpers shared by every part of the victory ceremony, so gold is the same gold everywhere.
import * as THREE from 'three';

export const FONT = '"Saira Variable", system-ui, sans-serif';
export const PLACE = [
  { label: '1st', metal: 0xffb42a, dark: 0x8a5a08, css: '#ffc93a' },
  { label: '2nd', metal: 0xcfd6df, dark: 0x5d6672, css: '#dfe5ec' },
  { label: '3rd', metal: 0xe08144, dark: 0x6b3514, css: '#e8965a' },
];
/** @param keep registers something to dispose with the podium */
export function makeMaterials(keep) {
  const std = (o) => keep(new THREE.MeshStandardMaterial(o)), basic = (c) => keep(new THREE.MeshBasicMaterial({ color: c }));
  return {
    metal: PLACE.map((p) => std({ color: p.metal, metalness: 0.88, roughness: 0.22, emissive: p.metal, emissiveIntensity: 0.1 })),
    brushed: PLACE.map((p) => std({ color: p.metal, metalness: 0.9, roughness: 0.42 })),
    glow: PLACE.map((p) => basic(p.metal)),
    body: std({ color: 0x24262d, metalness: 0.55, roughness: 0.34 }),
    trim: std({ color: 0x3b3e48, metalness: 0.7, roughness: 0.3 }),
    marble: std({ color: 0x15161a, metalness: 0.2, roughness: 0.16 }),
    truss: std({ color: 0x8c929c, metalness: 0.9, roughness: 0.35 }),
  };
}
export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** Text that shrinks until it fits `max` pixels. Returns the width used. */
export function fitText(g, text, x, y, max, size, weight, style = '') {
  do { g.font = `${style} ${weight} ${size}px ${FONT}`; size -= 2; } while (g.measureText(text).width > max && size > 18);
  g.fillText(text, x, y);
  return g.measureText(text).width;
}
export const checkerTex = (nx, ny, a = '#f4f2ea', b = '#17181c') => {
  const t = canvasTex(nx * 16, ny * 16, (g) => { for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { g.fillStyle = (x + y) & 1 ? a : b; g.fillRect(x * 16, y * 16, 16, 16); } });
  t.magFilter = THREE.NearestFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;
export const easeInOut = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const overshoot = (x) => { x = clamp01(x) - 1; return 1 + 2.2 * x * x * x + 1.2 * x * x; };
