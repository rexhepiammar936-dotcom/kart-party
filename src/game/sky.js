// The sky: gradient dome with sun/moon, drifting clouds and stars, and two rings of low-poly horizon
// shapes (mountains, mesas, hills, islands, a skyline or a volcano) that give each track its own place.
// It is drawn after the solid scenery, only where nothing covers it, and follows each view's camera.
import * as THREE from 'three';

const hash = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth looping noise over `period` cells. */
const loopNoise = (x, period, seed) => {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), h = (k) => hash((((k % period) + period) % period) + seed * 57);
  return h(i) * (1 - u) + h(i + 1) * u;
};

let cloudTex = null;
function clouds() {
  if (cloudTex) return cloudTex;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = hash(i) * S, y = hash(i + 50) * S, w = 14 + hash(i + 90) * 22;
    for (let j = 0; j < 9; j++) {
      const px = x + (hash(i * 9 + j) - 0.5) * w * 3.4, py = y + (hash(i * 7 + j + 300) - 0.5) * w * 1.1, r = w * (0.45 + hash(i + j * 3) * 0.6);
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        if (px + dx < -r || px + dx > S + r || py + dy < -r || py + dy > S + r) continue;
        const rg = g.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, r);
        rg.addColorStop(0, 'rgba(255,255,255,0.34)'); rg.addColorStop(0.6, 'rgba(255,255,255,0.2)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg; g.fillRect(px + dx - r, py + dy - r, r * 2, r * 2);
      }
    }
  }
  cloudTex = new THREE.CanvasTexture(c);
  cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping;
  return cloudTex;
}

/** Height profile (0..1) of a horizon ring at u in 0..1. */
const SHAPES = {
  hills: (u, s) => 0.25 + 0.55 * loopNoise(u * 9, 9, s) + 0.2 * loopNoise(u * 23, 23, s + 3),
  mountains: (u, s) => 0.2 + 0.6 * (1 - Math.abs(2 * loopNoise(u * 13, 13, s) - 1)) + 0.25 * loopNoise(u * 41, 41, s + 5),
  mesas: (u, s) => { const n = loopNoise(u * 14, 14, s); return 0.12 + (n > 0.56 ? 0.75 + 0.1 * loopNoise(u * 40, 40, s) : n > 0.5 ? (n - 0.5) * 12.5 * 0.8 : 0.1 * n); },
  islands: (u, s) => Math.max(0, loopNoise(u * 11, 11, s) - 0.5) * 1.7,
  skyline: (u, s) => 0.15 + 0.85 * Math.pow(hash(Math.floor(u * 90) + s * 31), 1.6),
  volcano: (u, s) => { const d = Math.abs(u - 0.62); const cone = Math.max(0, 1 - d * 9); return Math.max(Math.min(cone * 1.25, 0.95), 0.12 + 0.3 * loopNoise(u * 17, 17, s)); },
};
const HORIZON = {
  meadow: ['hills', 34, 0x6fa06a], dunes: ['mesas', 38, 0xb8734a], alpine: ['mountains', 80, 0x7d93ad, 0xffffff], woods: ['hills', 42, 0xa8763c],
  volcano: ['volcano', 105, 0x4a3430], lagoon: ['islands', 32, 0x4d9a78], city: ['skyline', 62, 0x7f93ab], snow: ['mountains', 95, 0x93a9c4, 0xffffff],
};

export class Sky {
  /** @param o {horizon, zenith, sunDir, sunColor, glow, cloud, stars, trackId, dim} */
  constructor(o) {
    this.group = new THREE.Group();
    this.group.name = 'sky';
    this.disposables = [];
    this.uniforms = {
      horizon: { value: new THREE.Color(o.horizon) }, zenith: { value: new THREE.Color(o.zenith) },
      sunDir: { value: o.sunDir.clone().normalize() }, sunColor: { value: new THREE.Color(o.sunColor) }, glow: { value: o.glow },
      cloudCol: { value: new THREE.Color(o.cloudColor ?? 0xffffff) }, cloud: { value: o.cloud }, stars: { value: o.stars ? 1 : 0 }, t: { value: 0 }, map: { value: clouds() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform vec3 horizon, zenith, sunDir, sunColor, cloudCol; uniform float glow, cloud, stars, t; uniform sampler2D map; varying vec3 d;
        void main(){ vec3 n = normalize(d); float h = max(n.y, 0.0);
          vec3 c = mix(horizon, zenith, pow(min(1.0, h * 1.5), 0.62));
          float s = max(dot(n, sunDir), 0.0);
          c += sunColor * (pow(s, 6.0) * 0.16 + pow(s, 48.0) * 0.4) * glow + sunColor * smoothstep(0.9988, 0.9994, s);
          if (stars > 0.5 && h > 0.02) { vec3 g = floor(n * 130.0); float r = fract(sin(dot(g, vec3(12.99, 78.23, 37.72))) * 43758.55); vec3 f = fract(n * 130.0) - 0.5; c += vec3(0.9, 0.95, 1.0) * step(0.9965, r) * smoothstep(0.4, 0.0, length(f)) * smoothstep(0.02, 0.25, h); }
          if (cloud > 0.0 && h > 0.015) { vec2 uv = n.xz / (h + 0.18) * 0.32; float a = texture2D(map, uv + vec2(t * 0.0022, 0.0)).a + texture2D(map, uv * 1.9 + vec2(t * 0.0035, 0.3)).a * 0.4;
            c = mix(c, cloudCol, smoothstep(0.38, 1.15, a) * cloud * smoothstep(0.015, 0.16, h)); }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const geo = new THREE.SphereGeometry(1, 32, 16);
    this.dome = new THREE.Mesh(geo, mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = 10;
    this.group.add(this.dome);
    this.disposables.push(mat, geo);
    const hz = HORIZON[o.trackId];
    if (hz) { this.ring(hz, o, 3, 0.62, 1, 11); this.ring([hz[0] === 'volcano' ? 'hills' : hz[0], hz[1], hz[2], hz[3]], o, 8, 0.36, 0.55, 12); }
  }

  ring([shape, height, color, cap], o, seed, haze, scale, order) {
    const N = shape === 'skyline' ? 360 : 200, R = 300, pos = [], col = [], idx = [];
    const base = new THREE.Color(o.horizon), body = new THREE.Color(color).multiplyScalar(o.dim ?? 1).lerp(base, haze), top = new THREE.Color(cap ?? color).multiplyScalar((o.dim ?? 1) * (cap ? 1 : 1.12)).lerp(base, haze);
    for (let i = 0; i <= N; i++) {
      const u = i / N, a = u * Math.PI * 2, h = SHAPES[shape](u % 1, seed) * height * scale;
      const x = Math.cos(a) * R, z = Math.sin(a) * R, jag = cap ? 0.55 + 0.25 * hash(i + seed) : 0.7;
      // rows: far below the horizon, just above it (hazy), body, tip
      for (const [y, c] of [[-14, base], [h * 0.06, base], [h * jag, body], [h, top]]) {
        pos.push(x, y, z);
        const f = 0.94 + 0.12 * hash(i * 3 + seed); // light and dark faces
        col.push(c.r * f, c.g * f, c.b * f);
      }
      if (i < N) for (let r = 0; r < 3; r++) { const p = i * 4 + r, q = p + 4; idx.push(p, q, p + 1, q, q + 1, p + 1); }
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ vertexColors: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 c; void main(){ c = color; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: 'varying vec3 c; void main(){ gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}' });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = order;
    this.group.add(mesh);
    this.disposables.push(g, m);
  }

  update(time) { this.uniforms.t.value = time; }

  /** Small blurred environment map of this sky, so paint, glass and coins get reflections. */
  environment(renderer, groundColor) {
    const pm = new THREE.PMREMGenerator(renderer), s = new THREE.Scene();
    const dome = new THREE.Mesh(this.dome.geometry, this.dome.material);
    dome.frustumCulled = false;
    const gm = new THREE.MeshBasicMaterial({ color: groundColor }), gg = new THREE.CircleGeometry(60, 20).rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(gg, gm); floor.position.y = -2;
    s.add(dome, floor);
    const rt = pm.fromScene(s, 0.02, 0.1, 200);
    pm.dispose(); gm.dispose(); gg.dispose();
    this.disposables.push(rt);
    return rt.texture;
  }

  dispose() { this.group.parent?.remove(this.group); for (const d of this.disposables) d.dispose(); }
}
