import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
const buf = fs.readFileSync(process.argv[2]);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
gltf.scene.updateMatrixWorld(true);
const v = new THREE.Vector3();
gltf.scene.traverse((o) => { if (!o.isMesh) return; const pos = o.geometry.attributes.position; const pts = [];
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); const dx = v.x - 26; pts.push([Math.atan2(v.z, -dx) * 180 / Math.PI, Math.hypot(dx, v.z), v.y]); }
  // outer-edge radius as a function of angle (max r per 2.5-degree bin)
  const bins = {}; for (const [a, r] of pts) { const b = Math.round(a / 2.5) * 2.5; bins[b] = Math.max(bins[b] ?? 0, r); }
  console.log(o.material.name, Object.entries(bins).sort((p, q) => p[0] - q[0]).slice(0, 14).map(([a, r]) => `${a}°:${r.toFixed(2)}`).join(' '));
});
