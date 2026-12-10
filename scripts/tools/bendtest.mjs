// Check the bend maths on the model's actual vertices: kerb outer radius should become constant,
// entry edge should be exactly z = 0, exit edge exactly on the 90° line.
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
const R = 26, SEG = Math.PI / 12;
function bend(x, z, turn) { const dx = x - R; let a = Math.atan2(z, -dx); if (a < -Math.PI / 2 && turn >= Math.PI) a += 2 * Math.PI; const nseg = Math.round(turn / SEG); const k = Math.min(nseg - 1, Math.max(0, Math.floor(a / SEG))); const phi = (k + 0.5) * SEG; const d = dx * -Math.cos(phi) + z * Math.sin(phi); const t = dx * Math.sin(phi) + z * Math.cos(phi); const half = SEG / 2; const a2 = Math.min(turn, Math.max(0, phi + (t / (R * Math.sin(half))) * half)); const r2 = R + (d - R * Math.cos(half)); return [R - r2 * Math.cos(a2), r2 * Math.sin(a2)]; }
for (const [file, turn] of [['corner-90', Math.PI / 2], ['corner-45', Math.PI / 4], ['hairpin-180', Math.PI]]) {
  const buf = fs.readFileSync(`public/models/gp/${file}.glb`);
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
  gltf.scene.updateMatrixWorld(true); const v = new THREE.Vector3();
  const outer = [], entry = [];
  gltf.scene.traverse((o) => { if (!o.isMesh) return; const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); const [x, z] = bend(v.x, v.z, turn); const r = Math.hypot(x - R, z);
      if (o.material.name === 'trim') { outer.push(r); if (Math.abs(z) < 1.5 && x < 13) entry.push(z); } } });
  console.log(file.padEnd(12), 'asphalt radius', Math.min(...outer).toFixed(3), '..', Math.max(...outer).toFixed(3), '| entry-edge z', Math.min(...entry).toFixed(4), '..', Math.max(...entry).toFixed(4));
}
