// What the power-ups look like on the TV. Reads ItemSystem state every frame and reacts to its events;
// it never changes gameplay. Everything is procedural Three.js geometry (no extra model files), built
// once and reused: boxes and coins are InstancedMeshes, projectiles/traps come from per-type pools,
// explosions from a small fixed pool, particles from the shared particle systems.
import * as THREE from 'three';
import { pointsMaterial } from './particles.js';
import { ITEMS } from './tuning.js';

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3();
const tmpC = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1);
const USE_COLOR = { mushroom: 0xff6a3a, turbo3: 0xff9a2e, turbo2: 0xff9a2e, turbo1: 0xff9a2e, banana: 0xffe14a, oil: 0x8a6ad0, rocket: 0xff5a4a, bomb: 0xff5a2a, shield: 0x58d2ff, star: 0xffe14a, magnet: 0xff6a6a, snowball: 0xcfeeff };

/** One face of an item box: clear glass with a bright frame and a diagonal shine (tinted per box). */
function boxTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.moveTo(18, 70); g.lineTo(70, 18); g.lineTo(96, 18); g.lineTo(18, 96); g.fill();
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 15; g.strokeRect(6, 6, 116, 116);
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.strokeRect(21, 21, 86, 86);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** The "?" inside a box; it always faces the viewer, so it can be read from any side. */
function questionMaterial() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.font = '900 108px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = 18; g.strokeStyle = '#2a1650'; g.strokeText('?', 64, 68); g.fillStyle = '#ffffff'; g.fillText('?', 64, 68);
  const m = pointsMaterial(false);
  const t = new THREE.CanvasTexture(c); t.flipY = false; // point sprites count from the top
  m.uniforms.map = { value: t };
  m.fragmentShader = `uniform sampler2D map; varying vec3 vC; varying float vA;
    void main(){ vec4 t = texture2D(map, gl_PointCoord); if (t.a * vA < 0.05) discard; gl_FragColor = vec4(t.rgb, t.a * vA);\n#include <colorspace_fragment>\n}`;
  return m;
}

function sheenTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 6; i++) {
    const grd = g.createRadialGradient(64 + (i - 3) * 6, 64, 8 + i * 9, 64, 64, 20 + i * 9);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(0.5, `hsla(${(i * 60 + 180) % 360},90%,60%,0.5)`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

/** Fresnel glow bubble (shield). */
function bubbleMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, t: { value: 0 }, a: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float t; uniform float a; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      float hex(vec2 p){ p = abs(p); return max(dot(p, vec2(0.5, 0.8660254)), p.x); }
      void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.4);
        vec2 uv = vec2(atan(vP.x, vP.z) * 3.0, vP.y * 4.2), r = vec2(1.0, 1.7320508), h = r * 0.5;
        vec2 q1 = mod(uv, r) - h, q2 = mod(uv - h, r) - h; float d = min(hex(q1), hex(q2));
        float edge = smoothstep(0.40, 0.49, d), wave = 0.5 + 0.5 * sin(vP.y * 5.0 - t * 5.0);
        gl_FragColor = vec4(color * (0.3 + f * 1.5 + edge * (0.35 + wave * 0.8)), (0.06 + f * 0.8 + edge * (0.12 + wave * 0.25)) * a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

export class ItemVisuals {
  constructor(scene, items, fx) {
    this.scene = scene;
    this.items = items;
    this.fx = fx; // {sparks, flames, smoke}
    this.group = new THREE.Group();
    scene.add(this.group);
    this.disposables = [];
    const keep = (x) => { this.disposables.push(x); return x; };
    this.time = 0;

    // ---- item boxes: tinted glass cubes, a "?" inside that always faces you, and a glow ----
    const nb = items.boxes.length;
    this.boxTex = keep(boxTexture());
    this.boxMesh = new THREE.InstancedMesh(keep(new THREE.BoxGeometry(1.6, 1.6, 1.6)), keep(new THREE.MeshBasicMaterial({
      map: this.boxTex, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })), nb);
    this.boxMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.boxMesh.frustumCulled = false;
    this.boxMesh.renderOrder = 4;
    this.group.add(this.boxMesh);
    this.boxAnim = items.boxes.map(() => ({ scale: 1, pickT: -9, backT: -9 }));
    this.glowPos = new Float32Array(nb * 3); this.glowCol = new Float32Array(nb * 3);
    this.glowA = new Float32Array(nb).fill(0.6); this.glowS = new Float32Array(nb).fill(4.2);
    const gg = keep(new THREE.BufferGeometry());
    gg.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3).setUsage(THREE.DynamicDrawUsage));
    gg.setAttribute('pcolor', new THREE.BufferAttribute(this.glowCol, 3).setUsage(THREE.DynamicDrawUsage));
    gg.setAttribute('palpha', new THREE.BufferAttribute(this.glowA, 1).setUsage(THREE.DynamicDrawUsage));
    gg.setAttribute('psize', new THREE.BufferAttribute(this.glowS, 1));
    this.glowMat = keep(pointsMaterial(true));
    this.glow = new THREE.Points(gg, this.glowMat);
    this.glow.frustumCulled = false; this.glow.renderOrder = 5;
    this.group.add(this.glow);
    const qg = keep(new THREE.BufferGeometry());
    this.qA = new Float32Array(nb).fill(1); this.qS = new Float32Array(nb).fill(1.5);
    qg.setAttribute('position', gg.attributes.position); qg.setAttribute('pcolor', gg.attributes.pcolor);
    qg.setAttribute('palpha', new THREE.BufferAttribute(this.qA, 1).setUsage(THREE.DynamicDrawUsage));
    qg.setAttribute('psize', new THREE.BufferAttribute(this.qS, 1).setUsage(THREE.DynamicDrawUsage));
    this.qMat = keep(questionMaterial()); keep(this.qMat.uniforms.map.value);
    this.marks = new THREE.Points(qg, this.qMat);
    this.marks.frustumCulled = false; this.marks.renderOrder = 6;
    this.group.add(this.marks);

    // ---- coins ----
    this.coinMesh = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 18).rotateX(Math.PI / 2)),
      keep(new THREE.MeshStandardMaterial({ color: 0xffc634, metalness: 0.7, roughness: 0.28, emissive: 0xb87400, emissiveIntensity: 0.75 })), items.coins.length);
    this.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coinMesh.frustumCulled = false;
    this.group.add(this.coinMesh);

    // ---- projectile / trap prefabs (geometry + materials shared by every copy) ----
    const yellow = keep(new THREE.MeshStandardMaterial({ color: 0xffd93b, roughness: 0.5 }));
    const brown = keep(new THREE.MeshStandardMaterial({ color: 0x5a3a1a, roughness: 0.8 }));
    const cream = keep(new THREE.MeshStandardMaterial({ color: 0xfff2b0, roughness: 0.7 }));
    const banana = new THREE.Group(); // an opened peel: four flaps around an upright stub
    const flapGeo = keep(new THREE.SphereGeometry(1, 8, 6).scale(0.13, 0.05, 0.36).translate(0, 0, 0.34));
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group(); arm.rotation.y = i * Math.PI / 2 + 0.3;
      const flap = new THREE.Mesh(flapGeo, yellow), inner = new THREE.Mesh(flapGeo, cream);
      flap.rotation.x = inner.rotation.x = 0.28; flap.position.y = 0.22; inner.position.y = 0.245; inner.scale.set(0.78, 0.9, 0.9);
      arm.add(flap, inner); banana.add(arm);
    }
    const stub = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.06, 0.15, 0.42, 7)), yellow); stub.position.y = 0.38; stub.rotation.z = 0.15;
    const tip = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.045, 0.06, 0.1, 6)), brown); tip.position.set(-0.035, 0.62, 0);
    banana.add(stub, tip); banana.scale.setScalar(1.75);

    const oil = new THREE.Group();
    const shape = new THREE.Shape();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2, r = 1 + 0.16 * Math.sin(a * 3) + 0.1 * Math.cos(a * 5 + 1);
      i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const blob = new THREE.Mesh(keep(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2)),
      keep(new THREE.MeshStandardMaterial({ color: 0x0b0a10, roughness: 0.08, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -3 })));
    blob.position.y = 0.13;
    const sheen = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2)),
      keep(new THREE.MeshBasicMaterial({ map: keep(sheenTexture()), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })));
    sheen.position.y = 0.15; sheen.name = 'sheen';
    oil.add(blob, sheen);
    oil.scale.set(ITEMS.oilRadius, 1, ITEMS.oilRadius);

    const white = keep(new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4, metalness: 0.3 }));
    const red = keep(new THREE.MeshStandardMaterial({ color: 0xe0302a, roughness: 0.4, emissive: 0x400000 }));
    const rocket = new THREE.Group();
    const body = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.24, 0.24, 1.3, 10).rotateX(Math.PI / 2)), white);
    const nose = new THREE.Mesh(keep(new THREE.ConeGeometry(0.24, 0.55, 10).rotateX(Math.PI / 2)), red); nose.position.z = 0.92;
    const finGeo = keep(new THREE.BoxGeometry(0.05, 0.42, 0.38));
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(finGeo, red); f.position.z = -0.5; f.rotation.z = (i * Math.PI) / 2; f.position.x = Math.sin((i * Math.PI) / 2) * 0.26; f.position.y = Math.cos((i * Math.PI) / 2) * 0.26; f.rotation.z = -(i * Math.PI) / 2; rocket.add(f); }
    const glowCone = new THREE.Mesh(keep(new THREE.ConeGeometry(0.2, 0.9, 8).rotateX(-Math.PI / 2)),
      keep(new THREE.MeshBasicMaterial({ color: 0xffa23a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })));
    glowCone.position.z = -1.05; glowCone.name = 'flame';
    const band = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.25, 0.25, 0.16, 10).rotateX(Math.PI / 2)), red); band.position.z = 0.25;
    const eye = new THREE.Mesh(keep(new THREE.SphereGeometry(0.09, 8, 6)), keep(new THREE.MeshStandardMaterial({ color: 0x3ab6ff, roughness: 0.1, metalness: 0.4 }))); eye.position.set(0, 0.22, 0.5);
    const spin = new THREE.Group(); spin.name = 'spin'; // rolls around its own axis in flight
    spin.add(body, nose, band, eye, ...rocket.children);
    rocket.add(spin, glowCone); rocket.scale.setScalar(1.45);

    const bomb = new THREE.Group();
    const ball = new THREE.Mesh(keep(new THREE.SphereGeometry(0.55, 16, 12)), keep(new THREE.MeshStandardMaterial({ color: 0x1c2233, roughness: 0.35, metalness: 0.4, emissive: 0xff2010, emissiveIntensity: 0 })));
    ball.name = 'ball';
    const cap = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.17, 0.2, 0.2, 10)), keep(new THREE.MeshStandardMaterial({ color: 0x9aa0aa, metalness: 0.8, roughness: 0.3 })));
    cap.position.y = 0.56;
    const fuse = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 5)), brown); fuse.position.set(0.05, 0.75, 0); fuse.rotation.z = -0.4;
    // Blast-radius ring on the road, shown shortly before it goes off
    const danger = new THREE.Mesh(keep(new THREE.RingGeometry(0.93, 1, 40).rotateX(-Math.PI / 2)), keep(new THREE.MeshBasicMaterial({ color: 0xff3a1e, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
    danger.name = 'danger'; danger.visible = false;
    const round = new THREE.Group(); round.name = 'round'; round.add(ball, cap, fuse);
    bomb.add(round, danger);

    const snowball = new THREE.Group();
    const snowMat = keep(new THREE.MeshStandardMaterial({ color: 0xf4fbff, roughness: 0.9, emissive: 0x9fd8ff, emissiveIntensity: 0.25 }));
    snowball.add(new THREE.Mesh(keep(new THREE.IcosahedronGeometry(0.55, 1)), snowMat));
    const fallback = new THREE.Mesh(keep(new THREE.OctahedronGeometry(0.6)), keep(new THREE.MeshBasicMaterial({ color: 0xff66ff })));
    this.prefabs = { banana, oil, rocket, bomb, snowball, fallback };
    this.pools = {};
    this.live = new Map(); // object id -> Object3D

    // ---- explosions: flash sphere + ground ring, fixed pool ----
    const flashGeo = keep(new THREE.SphereGeometry(1, 14, 10));
    const ringGeo = keep(new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2));
    this.booms = [];
    for (let i = 0; i < 8; i++) {
      const flash = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xfff1c0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      flash.visible = ring.visible = false;
      this.disposables.push(flash.material, ring.material);
      this.group.add(flash, ring);
      this.booms.push({ flash, ring, age: 9, r: 1, kind: 'bomb' });
    }

    // ---- per-car decorations (shield bubble, magnet ring) ----
    this.bubbleGeo = keep(new THREE.SphereGeometry(1, 24, 16));
    const mRed = keep(new THREE.MeshStandardMaterial({ color: 0xe5322b, roughness: 0.3, metalness: 0.2, emissive: 0x5a0a08 })), mTip = keep(new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.25, metalness: 0.7, emissive: 0x334455 }));
    this.magnet = new THREE.Group();
    const bow = new THREE.Mesh(keep(new THREE.TorusGeometry(0.42, 0.15, 8, 16, Math.PI)), mRed);
    const legGeo = keep(new THREE.CylinderGeometry(0.15, 0.15, 0.3, 8)), tipGeo = keep(new THREE.CylinderGeometry(0.155, 0.155, 0.2, 8));
    for (const d of [-1, 1]) { const leg = new THREE.Mesh(legGeo, mRed), t = new THREE.Mesh(tipGeo, mTip); leg.position.set(d * 0.42, -0.15, 0); t.position.set(d * 0.42, -0.38, 0); this.magnet.add(leg, t); }
    this.magnet.add(bow); this.magnet.rotation.x = 0.35;
    this.iceGeo = keep(new THREE.IcosahedronGeometry(1, 1));
    this.iceMat = keep(new THREE.MeshStandardMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.5, roughness: 0.08, metalness: 0.1, emissive: 0x2a78a8, emissiveIntensity: 0.5, flatShading: true, depthWrite: false }));
    this.bubbleMats = [];
  }

  /** Adds a shield bubble and a magnet ring to a car (called when the car object is made). */
  decorate(o) {
    const mat = bubbleMaterial(0x58d2ff);
    this.bubbleMats.push(mat);
    const bubble = new THREE.Mesh(this.bubbleGeo, mat);
    const b = o.box, top = b.max.y; // sized to this kart
    o.bub = [Math.max(b.max.x, 1.05) * 1.42, top * 0.74, (b.max.z - b.min.z) * 0.64];
    bubble.scale.set(...o.bub); bubble.position.y = top * 0.48; bubble.visible = false; bubble.renderOrder = 6;
    const ring = new THREE.Group(); // spins; the horseshoe inside keeps its tilt
    ring.add(this.magnet.clone(true));
    ring.position.y = 2.35; ring.visible = false;
    const ice = new THREE.Mesh(this.iceGeo, this.iceMat);
    ice.scale.set(1.5, 1.05, 3); ice.position.y = 0.6; ice.visible = false; ice.renderOrder = 5;
    o.root.add(bubble, ring, ice);
    o.bubble = bubble; o.magnetRing = ring; o.ice = ice; o.popT = 9;
    // Materials whose emissive we tint while the star is active.
    o.starMats = [];
    const seen = new Set();
    o.body.traverse((m) => { if (m.isMesh && m.material.emissive && !seen.has(m.material)) { seen.add(m.material); o.starMats.push({ m: m.material, e: m.material.emissive.clone(), i: m.material.emissiveIntensity }); } });
    o.starOn = false;
  }

  // ---- events from the item system ----
  onEvent(e, karts, kartObjs) {
    const fx = this.fx;
    if (e.t === 'box') {
      const b = this.items.boxes[e.box];
      this.boxAnim[e.box].pickT = this.time;
      for (let i = 0; i < 26; i++) {
        tmpC.setHSL(Math.random(), 0.9, 0.6);
        const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 5;
        fx.sparks.emit(b.x, b.y + 1.4, b.z, Math.cos(a) * sp, 2 + Math.random() * 5, Math.sin(a) * sp, 0.5 + Math.random() * 0.3, tmpC, 6, 0.6);
      }
    } else if (e.t === 'boxBack') {
      this.boxAnim[e.box].backT = this.time;
      const b = this.items.boxes[e.box];
      for (let i = 0; i < 14; i++) { tmpC.setHSL(i / 14, 0.9, 0.65); const a = (i / 14) * Math.PI * 2; fx.sparks.emit(b.x + Math.cos(a) * 1.7, b.y + 1.3, b.z + Math.sin(a) * 1.7, -Math.cos(a) * 4, 0.6, -Math.sin(a) * 4, 0.35, tmpC, 0, 0.45); }
    } else if (e.t === 'coin') {
      const c = this.items.coins[e.coin];
      tmpC.set(0xffe27a);
      for (let i = 0; i < 10; i++) fx.sparks.emit(c.x, c.y, c.z, (Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4, 0.35, tmpC, 4, 0.35);
    } else if (e.t === 'spawn') {
      this.spawn(e.obj);
    } else if (e.t === 'despawn') {
      const m = this.live.get(e.id);
      if (m) { m.visible = false; this.live.delete(e.id); (this.pools[m.userData.type] ||= []).push(m); }
      if (e.type === 'banana' && e.why === 'hit') {
        tmpC.set(0xffe14a);
        for (let i = 0; i < 14; i++) fx.sparks.emit(e.x, e.y + 0.3, e.z, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6, 0.45, tmpC, 9, 0.4);
      }
    } else if (e.t === 'boom' && e.kind === 'snow') {
      // A puff of snow, not fire
      tmpC.set(0xeaf6ff);
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 6;
        fx.smoke.emit(e.x, e.y, e.z, Math.cos(a) * sp, 1 + Math.random() * 4, Math.sin(a) * sp, 0.6 + Math.random() * 0.4, tmpC, 6, 0.45, 1.5);
      }
    } else if (e.t === 'boom') {
      this.explosion(e.x, e.y, e.z, e.kind === 'bomb' ? ITEMS.bombBlast : 2.6, e.kind);
    } else if (e.t === 'block') {
      const k = karts[e.slot];
      if (e.by === 'shield' && kartObjs?.[e.slot]) kartObjs[e.slot].popT = 0; // the bubble bursts outward
      for (let i = 0; i < 30; i++) {
        if (e.by === 'shield') tmpC.set(0x7fe2ff); else tmpC.setHSL(Math.random(), 1, 0.6);
        const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI;
        fx.sparks.emit(k.x, k.y + 1, k.z, Math.cos(a) * Math.sin(b) * 9, Math.cos(b) * 6 + 2, Math.sin(a) * Math.sin(b) * 9, 0.4 + Math.random() * 0.2, tmpC, 3, 0.55);
      }
    } else if (e.t === 'hit' && e.kind === 'oil') {
      const k = karts[e.slot];
      tmpC.set(0x15131c);
      for (let i = 0; i < 16; i++) fx.smoke.emit(k.x, k.y + 0.3, k.z, (Math.random() - 0.5) * 5, 1 + Math.random() * 2, (Math.random() - 0.5) * 5, 0.6, tmpC, 8, 0.6);
    } else if (e.t === 'hit' && e.kind === 'snowball') {
      const k = karts[e.slot];
      tmpC.set(0xdff4ff);
      for (let i = 0; i < 26; i++) fx.smoke.emit(k.x, k.y + 0.8, k.z, (Math.random() - 0.5) * 9, 1 + Math.random() * 4, (Math.random() - 0.5) * 9, 0.7, tmpC, 6, 0.5, 1);
    } else if (e.t === 'use') {
      // A quick ring in the item's colour
      const k = karts[e.slot], col = USE_COLOR[e.item] || 0xffe27a, boost = e.item === 'mushroom' || e.item.startsWith('turbo');
      for (let i = 0; i < 22; i++) {
        tmpC.set(col); if (i % 3 === 0) tmpC.lerp(WHITE, 0.6);
        const a = (i / 22) * Math.PI * 2;
        fx.sparks.emit(k.x, k.y + 1, k.z, Math.cos(a) * 7 + k.vx, 0.5, Math.sin(a) * 7 + k.vz, 0.32, tmpC, 0, 0.5);
      }
      if (boost) { // kick of flame and dust from the back
        const sx = Math.sin(k.heading), sz = Math.cos(k.heading);
        for (let i = 0; i < 16; i++) { tmpC.setHSL(0.04 + Math.random() * 0.08, 1, 0.55); fx.flames.emit(k.x - sx * 2.6, k.y + 0.6, k.z - sz * 2.6, -sx * 6 + (Math.random() - 0.5) * 7, Math.random() * 3, -sz * 6 + (Math.random() - 0.5) * 7, 0.3, tmpC, 0, 1); }
      }
    }
  }

  spawn(obj) {
    const pool = (this.pools[obj.type] ||= []);
    let m = pool.pop();
    if (!m) {
      m = (this.prefabs[obj.type] || this.prefabs.fallback).clone(true);
      if (obj.type === 'bomb') { const ball = m.getObjectByName('ball'); ball.material = ball.material.clone(); this.disposables.push(ball.material); }
      m.userData.type = obj.type;
      m.userData.base = m.scale.x;
      this.group.add(m);
    }
    m.visible = true;
    m.userData.obj = obj;
    m.userData.rot = Math.random() * Math.PI * 2;
    this.live.set(obj.id, m);
    this.place(m, obj);
  }

  /** Position between the last two physics steps (a = 0..1), like the cars. */
  place(m, o, a = 1) {
    const x = o.px === undefined ? o.x : o.px + (o.x - o.px) * a, z = o.pz === undefined ? o.z : o.pz + (o.z - o.pz) * a, y = o.py === undefined || o.y === undefined ? (o.y ?? 0) : o.py + (o.y - o.py) * a;
    m.position.set(x, y, z);
    if (o.type === 'rocket') m.rotation.set(0, o.heading, 0);
    else if (o.type === 'banana') m.rotation.set(0, m.userData.rot, 0);
    if (o.type !== 'oil') m.scale.setScalar(m.userData.base * Math.min(1, 0.25 + (o.age || 0) * 4)); // grows out of the car
  }

  explosion(x, y, z, r, kind) {
    const b = this.booms.find((q) => q.age > 1.2) || this.booms[0];
    b.age = 0; b.r = r; b.kind = kind;
    b.flash.position.set(x, y + 0.5, z); b.ring.position.set(x, y + 0.2, z);
    b.flash.visible = b.ring.visible = true;
    const n = kind === 'bomb' ? 90 : 45;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, up = Math.random();
      const sp = (kind === 'bomb' ? 8 : 5) * (0.5 + Math.random());
      tmpC.setHSL(0.02 + Math.random() * 0.1, 1, 0.5 + Math.random() * 0.2);
      this.fx.flames.emit(x, y + 0.6, z, Math.cos(a) * sp, up * sp * 1.2, Math.sin(a) * sp, 0.35 + Math.random() * 0.45, tmpC, 2, 1.2 + Math.random(), 2.5);
    }
    // Glowing bits that arc away and bounce into the smoke
    for (let i = 0; i < n / 2; i++) {
      const a = Math.random() * Math.PI * 2, sp = (kind === 'bomb' ? 13 : 8) * (0.4 + Math.random() * 0.8);
      tmpC.setHSL(0.09 + Math.random() * 0.05, 1, 0.65);
      this.fx.sparks.emit(x, y + 0.8, z, Math.cos(a) * sp, 4 + Math.random() * 8, Math.sin(a) * sp, 0.6 + Math.random() * 0.5, tmpC, 16, 0.4);
    }
    tmpC.set(0x3a3a40);
    for (let i = 0; i < n / 2; i++) {
      const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 3;
      this.fx.smoke.emit(x, y + 0.8, z, Math.cos(a) * sp, 2 + Math.random() * 3, Math.sin(a) * sp, 1 + Math.random() * 0.8, tmpC, -0.5, 1.6, 1.5);
    }
  }

  /** Per frame: animate boxes, coins, objects, explosions and car decorations. */
  update(dt, karts, kartObjs, alpha = 1) {
    this.time += dt;
    const t = this.time;
    const items = this.items;
    // Boxes
    items.boxes.forEach((b, i) => {
      const an = this.boxAnim[i];
      let s;
      if (!b.active) s = Math.max(0, 1 - (t - an.pickT) * 6);                          // collected: shrink fast
      else { const u = Math.min(1, (t - an.backT) * 2.5); s = u >= 1 ? 1 : 1 + Math.sin(u * Math.PI * 2.5) * (1 - u) * 0.5 - (1 - u) * (1 - u); s = Math.max(0, s); }
      const spin = b.active ? 0 : (t - an.pickT) * 14;
      const y = b.y + 1.35 + Math.sin(t * 2 + i * 1.7) * 0.22;
      tmpE.set(0.4, t * 0.9 + i + spin, 0.2);
      tmpM.compose(tmpV.set(b.x, y, b.z), tmpQ.setFromEuler(tmpE), tmpS.setScalar(Math.max(0.0001, s)));
      this.boxMesh.setMatrixAt(i, tmpM);
      tmpC.setHSL((t * 0.12 + i * 0.13) % 1, 0.95, 0.56);
      this.boxMesh.setColorAt(i, tmpC);
      this.glowPos[i * 3] = b.x; this.glowPos[i * 3 + 1] = y; this.glowPos[i * 3 + 2] = b.z;
      this.glowCol[i * 3] = tmpC.r; this.glowCol[i * 3 + 1] = tmpC.g; this.glowCol[i * 3 + 2] = tmpC.b;
      this.glowA[i] = 0.55 * s * (0.8 + 0.2 * Math.sin(t * 4 + i));
      this.qA[i] = s > 0.05 ? 1 : 0; this.qS[i] = 1.55 * Math.min(1.25, s);
    });
    this.boxMesh.instanceMatrix.needsUpdate = true;
    if (this.boxMesh.instanceColor) this.boxMesh.instanceColor.needsUpdate = true;
    const ga = this.glow.geometry.attributes;
    ga.position.needsUpdate = ga.pcolor.needsUpdate = ga.palpha.needsUpdate = true;
    const qa = this.marks.geometry.attributes; qa.palpha.needsUpdate = qa.psize.needsUpdate = true;
    // Coins
    items.coins.forEach((c, i) => {
      const s = c.active ? 1 : 0.0001;
      tmpE.set(0, t * 3 + i * 0.5, 0);
      tmpM.compose(tmpV.set(c.x, c.y + 0.9 + Math.sin(t * 3 + i) * 0.12, c.z), tmpQ.setFromEuler(tmpE), tmpS.setScalar(s));
      this.coinMesh.setMatrixAt(i, tmpM);
      if (c.active && c.pull >= 0 && Math.random() < dt * 30) {
        tmpC.set(0x8fe3ff);
        this.fx.sparks.emit(c.x, c.y + 0.9, c.z, 0, 0.5, 0, 0.25, tmpC, 0, 0.5);
      }
    });
    this.coinMesh.instanceMatrix.needsUpdate = true;
    // Projectiles and traps
    for (const m of this.live.values()) {
      const o = m.userData.obj;
      this.place(m, o, alpha);
      if (o.type === 'rocket') {
        m.getObjectByName('spin').rotation.z += dt * 9;
        const fx = Math.sin(o.heading), fz = Math.cos(o.heading);
        m.getObjectByName('flame').scale.set(1, 1, 0.7 + Math.random() * 0.6);
        tmpC.setHSL(0.07 + Math.random() * 0.05, 1, 0.55);
        this.fx.flames.emit(o.x - fx * 1.5, o.y, o.z - fz * 1.5, -fx * 6 + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, -fz * 6 + (Math.random() - 0.5) * 2, 0.2, tmpC, 0, 0.9);
        if (Math.random() < 0.6) { tmpC.set(0xcfcfd4); this.fx.smoke.emit(o.x - fx * 1.8, o.y, o.z - fz * 1.8, (Math.random() - 0.5), 0.6, (Math.random() - 0.5), 0.8, tmpC, -0.4, 0.7, 1.2); }
      } else if (o.type === 'bomb') {
        const left = Math.max(0, o.life) / ITEMS.bombFuse;
        const blink = Math.sin(t * (6 + (1 - left) * 30)) > 0 ? 1 : 0;
        m.getObjectByName('ball').material.emissiveIntensity = blink * (0.4 + (1 - left) * 1.6);
        const big = 1 + blink * 0.12 + (1 - left) * 0.25, round = m.getObjectByName('round'); // swells before it blows
        round.scale.setScalar(big); round.rotation.y += dt * 3;
        const danger = m.getObjectByName('danger');
        danger.visible = left < 0.45 && blink > 0;
        danger.scale.setScalar(ITEMS.bombBlast / Math.max(0.1, m.scale.x)); danger.position.y = 0.2 - (o.y - (o.ground ?? o.y - 0.55));
        tmpC.set(0xffd27a);
        if (Math.random() < 0.7) this.fx.sparks.emit(o.x + 0.1, o.y + 0.9, o.z, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, 0.25, tmpC, 6, 0.3);
      } else if (o.type === 'oil') {
        const sh = m.getObjectByName('sheen'); if (sh) sh.rotation.y += dt * 0.6;
        const fade = Math.min(1, o.life / 2, (o.age || 0) * 3); m.scale.set(ITEMS.oilRadius * (0.6 + 0.4 * fade), 1, ITEMS.oilRadius * (0.6 + 0.4 * fade));
      } else if (o.type === 'snowball') {
        m.rotation.x += dt * 12;
        tmpC.set(0xe8f6ff);
        if (Math.random() < dt * 70) this.fx.smoke.emit(m.position.x, m.position.y, m.position.z, (Math.random() - 0.5) * 1.5, 0.6, (Math.random() - 0.5) * 1.5, 0.6, tmpC, 1.5, 0.45, 1);
      } else if (o.type === 'banana') {
        m.visible = o.life > 2 || Math.sin(t * 20) > 0; // blinks before it disappears
      }
    }
    // Explosions
    for (const b of this.booms) {
      if (!b.flash.visible) continue;
      b.age += dt;
      const u = b.age / 0.6;
      if (u >= 1) { b.flash.visible = b.ring.visible = false; continue; }
      b.flash.scale.setScalar(b.r * (0.25 + 0.75 * Math.sqrt(u)));
      b.flash.material.opacity = (1 - u) * 0.9;
      b.flash.material.color.setHSL(0.08 - u * 0.06, 1, 0.6 - u * 0.2);
      b.ring.scale.setScalar(b.r * (0.3 + u * 1.2));
      b.ring.material.opacity = (1 - u) * 0.8;
    }
    // Car decorations
    karts.forEach((k, i) => {
      const o = kartObjs[i];
      if (!o.bubble) return;
      const shieldOn = k.shieldT > 0;
      o.popT += dt;
      const pop = o.popT / 0.28;               // burst: grows and fades for a moment after it took a hit
      o.bubble.visible = pop < 1 || (shieldOn && (k.shieldT > 2 || Math.sin(t * 25) > -0.3));
      if (o.bubble.visible) {
        o.bubble.material.uniforms.t.value = t;
        o.bubble.material.uniforms.a.value = pop < 1 ? 1.6 * (1 - pop) : 1;
        const p = pop < 1 ? 1 + pop * 0.7 : 1 + Math.sin(t * 5) * 0.03;
        o.bubble.scale.set(o.bub[0] * p, o.bub[1] * p, o.bub[2] * p);
      }
      o.ice.visible = k.frozenT > 0 && k.starT <= 0;
      if (o.ice.visible) o.ice.rotation.z = k.frozenT < 0.35 ? Math.sin(t * 70) * 0.05 : 0; // shakes just before it breaks
      o.magnetRing.visible = k.magnetT > 0;
      if (k.magnetT > 0) {
        o.magnetRing.rotation.y = t * 4;
        o.magnetRing.position.y = o.box.max.y + 0.75 + Math.sin(t * 5) * 0.1;
        if (Math.random() < dt * 25) {
          const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 6;
          tmpC.set(0x7fdcff);
          this.fx.sparks.emit(k.x + Math.cos(a) * r, k.y + 1, k.z + Math.sin(a) * r, -Math.cos(a) * r * 2.5 + k.vx, 0, -Math.sin(a) * r * 2.5 + k.vz, 0.38, tmpC, 0, 0.35);
        }
      }
      const star = k.starT > 0 || k.frozenT > 0;
      if (k.frozenT > 0 && k.starT <= 0) {
        // Frozen by a snowball: icy blue, with a few ice sparkles
        tmpC.setRGB(0.55, 0.85, 1);
        for (const s of o.starMats) { s.m.emissive.copy(tmpC); s.m.emissiveIntensity = 0.8; }
        if (Math.random() < dt * 20) { tmpC.set(0xdff6ff); this.fx.sparks.emit(k.x + (Math.random() - 0.5) * 2, k.y + 1 + Math.random(), k.z + (Math.random() - 0.5) * 4, 0, 0.8, 0, 0.5, tmpC, 0, 0.4); }
      } else if (star) {
        const fade = k.starT < 1.5 ? (Math.sin(t * 30) > 0 ? 1 : 0.2) : 1;
        tmpC.setHSL((t * 1.5) % 1, 1, 0.5);
        for (const s of o.starMats) { s.m.emissive.copy(tmpC); s.m.emissiveIntensity = 0.9 * fade; }
        if (Math.random() < dt * 40) {
          tmpC.setHSL(Math.random(), 1, 0.65);
          const a = Math.random() * Math.PI * 2;
          this.fx.sparks.emit(k.x + Math.cos(a) * 1.6, k.y + 0.4 + Math.random() * 1.4, k.z + Math.sin(a) * 2.6, k.vx * 0.8, 1.5, k.vz * 0.8, 0.5, tmpC, 0, 0.5);
        }
      } else if (o.starOn) {
        for (const s of o.starMats) { s.m.emissive.copy(s.e); s.m.emissiveIntensity = s.i; }
      }
      o.starOn = star;
    });
  }

  /** The additive glow sprites also need the split-screen viewport height. */
  setViewportHeight(h) { this.glowMat.uniforms.scale.value = this.qMat.uniforms.scale.value = h * 0.5; }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const d of this.disposables) d.dispose?.();
    for (const m of this.bubbleMats) m.dispose();
    this.boxMesh.dispose(); this.coinMesh.dispose();
    this.live.clear(); this.pools = {};
  }
}

