import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
const file = process.argv[2];
const buf = fs.readFileSync(file);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
const scene = gltf.scene; scene.updateMatrixWorld(true);
// Print, per material, the vertices near the entry (z < 1.5): their x and z, to see the entry edge shape
const v = new THREE.Vector3();
scene.traverse((o) => { if (!o.isMesh) return; const pos = o.geometry.attributes.position; const near = [];
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); if (v.z < 1.2) near.push([+v.x.toFixed(2), +v.z.toFixed(2)]); }
  near.sort((a, b) => a[0] - b[0]);
  const uniq = [...new Map(near.map((p) => [p.join(','), p])).values()];
  console.log(o.material.name, 'attr normalized:', pos.normalized, 'array:', pos.array.constructor.name, 'node scale:', o.scale.x.toFixed(2), '| entry-area points (x,z):', JSON.stringify(uniq.slice(0, 40)));
});
