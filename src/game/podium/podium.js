// The victory stage shown after a race: its own small scene with the top three cars.
// Round stage with a glowing rim, metallic gold/silver/bronze steps, the winner on a slowly turning
// platform next to a trophy, name boards, a big screen with the winner's name, spotlights, sweeping
// coloured lights, fireworks and confetti. Everything is built from Three.js shapes (no files).
import * as THREE from 'three';
import { Particles } from './particles.js';

// The name boards float above the cars; the big screen hangs higher, and its text keeps to the part that the
// boards can't reach from any camera position. So the two never overlap, whatever the window size.
const SCREEN_Y = 11.6, BOARD_UP = 3.3;
const FONT = '"Saira Variable", system-ui, sans-serif';
/** Text that shrinks until it fits `max` pixels. */
function fitText(g, text, x, y, max, size, weight) {
  do { g.font = `${weight} ${size}px ${FONT}`; size -= 2; } while (g.measureText(text).width > max && size > 18);
  g.fillText(text, x, y);
}
const STEPS = [
  { x: 0, h: 2.2, color: 0xe2b23a, label: '1' },
  { x: -6.2, h: 1.45, color: 0xb9c3d1, label: '2' },
  { x: 6.2, h: 0.95, color: 0xc07a45, label: '3' },
];

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class Podium {
  constructor({ sky = 0x2a3a6a, title = '' } = {}) {
    this.disposables = [];
    const keep = (x) => { this.disposables.push(x); return x; };
    const scene = (this.scene = new THREE.Scene());
    scene.fog = new THREE.Fog(0x10142a, 60, 160);
    // Sky: a gradient dome (evening blue at the top, warm near the horizon)
    const top = new THREE.Color(0x0d1330), mid = new THREE.Color(sky).lerp(new THREE.Color(0x3a2a6a), 0.5), low = new THREE.Color(0xf09a5a);
    const skyMat = keep(new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: top }, mid: { value: mid }, low: { value: low } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP;
        void main(){ float h = vP.y; vec3 c = h > 0.15 ? mix(mid, top, smoothstep(0.15, 0.8, h)) : mix(low, mid, smoothstep(-0.05, 0.15, h)); gl_FragColor = vec4(c, 1.0); }`,
    }));
    scene.add(new THREE.Mesh(keep(new THREE.SphereGeometry(150, 32, 16)), skyMat));
    // Lights
    scene.add(new THREE.HemisphereLight(0x9fb4ff, 0x2a2030, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(8, 20, 18); scene.add(key);
    this.spots = STEPS.map((s, i) => {
      const sp = new THREE.SpotLight(i === 0 ? 0xfff2cc : 0xffffff, i === 0 ? 900 : 500, 40, 0.38, 0.5, 1.4);
      sp.position.set(s.x, 18, 7);
      sp.target.position.set(s.x, s.h, 0);
      scene.add(sp, sp.target);
      return sp;
    });
    this.sweep = [0xff4fa0, 0x4fc3ff].map((c, i) => {
      const sp = new THREE.SpotLight(c, 500, 60, 0.3, 0.6, 1.2);
      sp.position.set(i ? 16 : -16, 14, -6);
      scene.add(sp, sp.target);
      return sp;
    });
    // Ground and the round stage with a glowing rim
    const ground = new THREE.Mesh(keep(new THREE.CircleGeometry(120, 48).rotateX(-Math.PI / 2)), keep(new THREE.MeshStandardMaterial({ color: 0x1a1d2a, roughness: 0.9 })));
    scene.add(ground);
    const stage = new THREE.Mesh(keep(new THREE.CylinderGeometry(15, 15.6, 0.6, 64)), keep(new THREE.MeshStandardMaterial({ color: 0x23263a, roughness: 0.35, metalness: 0.5 })));
    stage.position.y = 0.3; scene.add(stage);
    const rimMat = keep(new THREE.MeshBasicMaterial({ color: 0xffd36a }));
    const rim = new THREE.Mesh(keep(new THREE.TorusGeometry(15.3, 0.12, 8, 96).rotateX(Math.PI / 2)), rimMat);
    rim.position.y = 0.62; scene.add(rim);
    this.rimMat = rimMat;
    // Steps: metallic blocks with a glowing top edge and the number on the front
    for (const s of STEPS) {
      const metal = keep(new THREE.MeshStandardMaterial({ color: s.color, metalness: 0.75, roughness: 0.28 }));
      const face = keep(new THREE.MeshStandardMaterial({ color: s.color, metalness: 0.5, roughness: 0.35,
        map: keep(canvasTex(256, 256, (g, w, h) => {
          g.fillStyle = '#' + new THREE.Color(s.color).getHexString(); g.fillRect(0, 0, w, h);
          g.fillStyle = '#ffffffee'; g.font = '900 190px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.shadowColor = '#0006'; g.shadowBlur = 12; g.fillText(s.label, w / 2, h / 2 + 10);
        })) }));
      const box = new THREE.Mesh(keep(new THREE.BoxGeometry(5.6, s.h, 7)), [metal, metal, metal, metal, face, metal]);
      box.position.set(s.x, 0.6 + s.h / 2, 0);
      scene.add(box);
      const edge = new THREE.Mesh(keep(new THREE.BoxGeometry(5.7, 0.08, 7.1)), keep(new THREE.MeshBasicMaterial({ color: 0xfff1c4 })));
      edge.position.set(s.x, 0.6 + s.h + 0.02, 0);
      scene.add(edge);
    }
    // Turntable for the winner
    this.turntable = new THREE.Group();
    this.turntable.position.set(0, 0.6 + STEPS[0].h + 0.05, 0);
    const disc = new THREE.Mesh(keep(new THREE.CylinderGeometry(3.3, 3.3, 0.1, 48)), keep(new THREE.MeshStandardMaterial({ color: 0x2b2f45, metalness: 0.6, roughness: 0.3 })));
    this.turntable.add(disc);
    scene.add(this.turntable);
    // Trophy next to the winner's step
    const gold = keep(new THREE.MeshStandardMaterial({ color: 0xffcc33, metalness: 0.95, roughness: 0.18, emissive: 0x3a2800 }));
    const prof = [[0, 0], [0.9, 0], [0.9, 0.25], [0.35, 0.35], [0.25, 1.1], [0.45, 1.3], [1.05, 1.6], [1.25, 2.6], [1.2, 2.7], [0, 2.7]].map(([x, y]) => new THREE.Vector2(x, y));
    const trophy = new THREE.Group();
    trophy.add(new THREE.Mesh(keep(new THREE.LatheGeometry(prof, 40)), gold));
    for (const sx of [-1, 1]) {
      const handle = new THREE.Mesh(keep(new THREE.TorusGeometry(0.5, 0.09, 8, 20, Math.PI)), gold);
      handle.position.set(sx * 1.25, 2.05, 0); handle.rotation.z = sx * Math.PI / 2;
      trophy.add(handle);
    }
    const plinth = new THREE.Mesh(keep(new THREE.BoxGeometry(1.4, 0.9, 1.4)), keep(new THREE.MeshStandardMaterial({ color: 0x1a1a22, roughness: 0.4 })));
    plinth.position.y = -0.45; trophy.add(plinth);
    trophy.position.set(3.3, 0.6 + STEPS[0].h + 0.9, 2.2);
    trophy.scale.setScalar(0.72);
    scene.add(trophy);
    this.trophy = trophy;
    // Big screen behind the stage
    this.screenMat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const screen = new THREE.Mesh(keep(new THREE.PlaneGeometry(26, 9)), this.screenMat);
    screen.position.set(0, SCREEN_Y, -9);
    const frame = new THREE.Mesh(keep(new THREE.BoxGeometry(27, 10, 0.6)), keep(new THREE.MeshStandardMaterial({ color: 0x15171f, metalness: 0.5, roughness: 0.5 })));
    frame.position.set(0, SCREEN_Y, -9.35);
    for (const x of [-11, 11]) {
      const leg = new THREE.Mesh(keep(new THREE.BoxGeometry(0.8, SCREEN_Y - 4.5, 0.8)), frame.material);
      leg.position.set(x, (SCREEN_Y - 4.5) / 2, -9.35); scene.add(leg);
    }
    scene.add(frame, screen);
    this.title = title;
    // Name boards above the cars (sprites, set in show())
    this.boards = [0, 1, 2].map(() => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
      sp.scale.set(5, 1.25, 1); scene.add(sp);
      return sp;
    });
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 400);
    this.confetti = new Particles(scene, 900, 0.32, { additive: false, alpha: 1, floor: 0.65 });
    this.fireworks = new Particles(scene, 1500, 0.55, { additive: true });
    this.cars = [];
    this.t = 0;
    this.nextFirework = 0.4;
    this.color = new THREE.Color();
  }

  /** places = [{obj (car root with .body), name, color}] in finishing order (up to 3). */
  show(places) {
    for (const c of this.cars) c.obj.root.parent?.remove(c.obj.root);
    this.cars = places.slice(0, 3).map((p, i) => {
      const s = STEPS[i], o = p.obj;
      o.root.rotation.set(0, i === 0 ? 0 : i === 1 ? 0.45 : -0.45, 0);
      o.body.rotation.set(0, 0, 0); o.body.position.y = 0;
      if (o.flame) o.flame.visible = false;
      if (i === 0) { o.root.position.set(0, 0.05, 0); this.turntable.add(o.root); }
      else { o.root.position.set(s.x, 0.6 + s.h, 0); this.scene.add(o.root); }
      // Name board
      const board = this.boards[i];
      board.material.map?.dispose();
      board.material.map = canvasTex(512, 128, (g, w, h) => {
        g.fillStyle = '#0d1020d8'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 28); g.fill();
        g.fillStyle = p.color; g.beginPath(); g.arc(64, h / 2, 26, 0, 7); g.fill();
        g.textBaseline = 'middle';
        // Place in amber, then the name, made smaller until it fits the board
        g.font = `italic 900 52px ${FONT}`; g.fillStyle = '#ffd34a';
        const place = ['1st', '2nd', '3rd'][i], x0 = 106, x1 = x0 + g.measureText(place).width + 20;
        g.fillText(place, x0, h / 2 + 3);
        g.fillStyle = '#fff'; fitText(g, p.name, x1, h / 2 + 3, w - x1 - 24, 52, 800);
      });
      board.material.needsUpdate = true;
      board.position.set(s.x, 0.6 + s.h + BOARD_UP, 0);
      board.visible = true;
      return { obj: o, phase: i };
    });
    for (let i = this.cars.length; i < 3; i++) this.boards[i].visible = false;
    // The big screen
    const w = places[0];
    this.screenMat.map?.dispose();
    this.screenMat.map = canvasTex(1024, 354, (g, W, H) => {
      const grd = g.createLinearGradient(0, 0, W, H);
      grd.addColorStop(0, '#1b1f3a'); grd.addColorStop(1, '#3a1f4a');
      g.fillStyle = grd; g.fillRect(0, 0, W, H);
      // checkered stripes on both sides
      for (let y = 0; y < H; y += 24) for (let x = 0; x < 72; x += 24) {
        g.fillStyle = ((x + y) / 24) % 2 ? '#ffffff22' : '#00000033';
        g.fillRect(x, y, 24, 24); g.fillRect(W - 72 + x, y, 24, 24);
      }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#ffd84a'; fitText(g, this.title, W / 2, 52, W - 190, 40, 750);
      g.fillStyle = w?.color || '#fff'; 
      g.shadowColor = '#000a'; g.shadowBlur = 18; fitText(g, w ? w.name : '', W / 2, 238, W - 190, 128, 900);
      g.shadowBlur = 0; g.fillStyle = '#ffffff'; fitText(g, '🏆 WINNER 🏆', W / 2, 130, W - 190, 62, 900);
    });
    this.screenMat.needsUpdate = true;
    this.t = 0;
  }

  firework() {
    const x = (Math.random() - 0.5) * 50, y = 18 + Math.random() * 14, z = -20 - Math.random() * 25;
    this.color.setHSL(Math.random(), 1, 0.6);
    const n = 70;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1), sp = 9 + Math.random() * 4;
      this.fireworks.emit(x, y, z, Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp, Math.sin(b) * Math.sin(a) * sp, 1.1 + Math.random() * 0.5, this.color, 5, 0.7, 1.2);
    }
  }

  /** @param free the share of the screen left of the results card */
  draw(renderer, dt, W, H, free = 0.5) {
    this.t += dt;
    const t = this.t;
    // Camera: frames the stage in the left part of the screen (the results card is on the right),
    // with a slow drift.
    const cam = this.camera;
    cam.aspect = W / H; cam.updateProjectionMatrix();
    const halfW = 22 / Math.max(0.36, Math.min(0.6, free)) / 2; // the stage with a margin (x -12..10) fills the free part
    const fit = halfW / (Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) + 2;
    const dist = Math.max(29, fit); // wide windows: far enough back to see the whole screen
    const sway = Math.sin(t * 0.35) * 1.5;
    const lookX = -12 + halfW;
    cam.position.set(lookX + sway, 7 + Math.sin(t * 0.25), dist);
    cam.lookAt(lookX + sway * 0.4, 3.2, 0);
    // Winner turns slowly; others bounce a little; trophy shines
    this.turntable.rotation.y = Math.sin(t * 0.5) * 0.6;
    this.cars.forEach((c, i) => { if (i) c.obj.body.position.y = Math.abs(Math.sin(t * 2.6 + i)) * 0.12; });
    this.trophy.rotation.y = t * 0.8;
    this.rimMat.color.setHSL(0.11 + Math.sin(t * 2) * 0.03, 1, 0.6 + Math.sin(t * 4) * 0.1);
    this.sweep.forEach((sp, i) => {
      const a = t * (0.7 + i * 0.2) + i * Math.PI;
      sp.target.position.set(Math.sin(a) * 10, 0, Math.cos(a) * 6);
      sp.target.updateMatrixWorld();
    });
    // Confetti and fireworks
    if (Math.random() < dt * 70) {
      this.color.setHSL(Math.random(), 0.9, 0.6);
      this.confetti.emit((Math.random() - 0.5) * 24, 16, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 2, -2.2, (Math.random() - 0.5) * 2, 7, this.color, 0.3, 0.32, 0.4);
    }
    this.nextFirework -= dt;
    if (this.nextFirework <= 0) { this.firework(); this.nextFirework = 0.6 + Math.random() * 1.1; }
    this.confetti.update(dt); this.fireworks.update(dt);
    this.confetti.setViewportHeight(H * renderer.getPixelRatio());
    this.fireworks.setViewportHeight(H * renderer.getPixelRatio());
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.render(this.scene, cam);
  }

  dispose() {
    for (const c of this.cars) c.obj.root.parent?.remove(c.obj.root);
    this.confetti.dispose(); this.fireworks.dispose();
    for (const b of this.boards) { b.material.map?.dispose(); b.material.dispose(); }
    this.screenMat.map?.dispose();
    for (const d of this.disposables) d.dispose?.();
  }
}
