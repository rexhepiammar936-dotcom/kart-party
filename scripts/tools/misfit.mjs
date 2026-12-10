import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { cornerSegmentOf } from '../../src/game/track-mesh.js';
const [file, turnDeg] = [process.argv[2], +process.argv[3]];
const turn = turnDeg * Math.PI / 180, R = 26, SEG = Math.PI / 12, ch = R * Math.sin(SEG / 2);
const buf = fs.readFileSync(file);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
gltf.scene.updateMatrixWorld(true);
gltf.scene.traverse((o) => { if (!o.isMesh) return;
  const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry; const p = g.attributes.position; const v = new THREE.Vector3();
  let misfit = 0, total = 0; const ex = [];
  for (let i = 0; i + 2 < p.count; i += 3) { const tri = [0, 1, 2].map((j) => { v.fromBufferAttribute(p, i + j).applyMatrix4(o.matrixWorld); return [v.x, v.z, v.y]; });
    total++; const k = cornerSegmentOf(tri, turn); const ph = (k + 0.5) * SEG;
    const e = Math.max(...tri.map(([x, z]) => Math.abs((x - R) * Math.sin(ph) + z * Math.cos(ph)) - ch));
    if (e > 0.05) { misfit++; if (ex.length < 3) ex.push(tri.map((t) => t.map((n) => +n.toFixed(2)))); } }
  console.log(o.material.name, 'triangles', total, 'not fitting one segment:', misfit, ex.length ? JSON.stringify(ex) : '');
});
