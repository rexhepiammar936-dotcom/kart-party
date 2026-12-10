// Usage: node analyze.mjs <piece.glb> [cx cz]   (run with cwd = kart-party so 'three' resolves)
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
const file = process.argv[2];
const buf = fs.readFileSync(file);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
gltf.scene.updateMatrixWorld(true);
const byMat = {};
gltf.scene.traverse((o) => {
  if (!o.isMesh) return;
  const pos = o.geometry.attributes.position; const v = new THREE.Vector3();
  const name = o.material.name;
  byMat[name] ??= [];
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); byMat[name].push([v.x, v.y, v.z]); }
});
for (const [m, pts] of Object.entries(byMat)) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), zs = pts.map((p) => p[2]);
  console.log(`${m.padEnd(7)} n=${pts.length} x ${Math.min(...xs).toFixed(3)}..${Math.max(...xs).toFixed(3)} y ${Math.min(...ys).toFixed(3)}..${Math.max(...ys).toFixed(3)} z ${Math.min(...zs).toFixed(3)}..${Math.max(...zs).toFixed(3)}`);
}
if (process.argv[3]) {
  const cx = +process.argv[3], cz = +process.argv[4];
  for (const [m, pts] of Object.entries(byMat)) {
    const d = pts.map((p) => Math.hypot(p[0] - cx, p[2] - cz));
    const a = pts.map((p) => Math.atan2(p[2] - cz, -(p[0] - cx)) * 180 / Math.PI); // angle from the -X direction (entry side), toward +Z
    console.log(`${m.padEnd(7)} dist from (${cx},${cz}) ${Math.min(...d).toFixed(3)}..${Math.max(...d).toFixed(3)}  angle ${Math.min(...a).toFixed(2)}..${Math.max(...a).toFixed(2)}`);
  }
}
