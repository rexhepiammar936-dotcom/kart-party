// Builds public/models/karts/*.glb from designs.mjs:  node scripts/karts/build.mjs
// Each file holds the full kart and a light version (nodes ending in "~far") for karts further away.
import { mkdirSync, writeFileSync } from 'node:fs';
import { DESIGNS, buildKart } from './designs.mjs';
const out = new URL('../../public/models/karts/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const id of Object.keys(DESIGNS)) { const { tris, far, raw, glb } = await buildKart(id); writeFileSync(new URL(`${id}.glb`, out), glb); console.log(id.padEnd(9), `${raw} -> ${tris} triangles, far ${far}, ${(glb.length / 1024).toFixed(0)} KB`); }
