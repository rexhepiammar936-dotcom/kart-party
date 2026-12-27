import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { KARTS, cleanKart } from '../src/shared/config.js';
import { KART } from '../src/game/tuning.js';

const PARTS = ['body', 'driver', 'wheel-front-left', 'wheel-front-right', 'wheel-rear-left', 'wheel-rear-right'];
for (const id of Object.keys(KARTS)) {
  test(`kart ${id}: file has every part near and far, wheels on the ground, right size, pictures exist`, () => {
    const b = readFileSync(new URL(`../public/models/karts/${id}.glb`, import.meta.url));
    const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
    const root = j.nodes[j.scenes[0].nodes[0]], node = (n) => root.children.map((i) => j.nodes[i]).find((x) => x.name === n);
    const prim = (n) => j.meshes[j.nodes[node(n).children[0]].mesh].primitives[0], pos = (n) => j.accessors[prim(n).attributes.POSITION];
    let near = 0, far = 0;
    for (const p of PARTS) { near += j.accessors[prim(p).indices].count / 3; far += j.accessors[prim(p + '~far').indices].count / 3; assert.ok(prim(p).attributes._PBR !== undefined); }
    assert.ok(near < 30000 && far < 11000, `${near} / ${far} triangles`);
    assert.ok(b.length < 750 * 1024, `${b.length} bytes`);
    for (const w of PARTS.slice(2)) { const [, y] = node(w).translation, r = root.extras[w.includes('front') ? 'frontRadius' : 'rearRadius']; assert.ok(Math.abs(y - r) < 0.03, `${w} touches the ground`); }
    const box = pos('body'), S = 0.0005, len = (box.max[2] - box.min[2]) * S;
    assert.ok(len > 3.8 && len < KART.halfLength * 2 + 0.3, `length ${len.toFixed(2)} m fits the collision shape`);
    assert.ok(node('exhaust-1'), 'has an exhaust marker');
    for (const f of [id, id + '-paint']) assert.ok(existsSync(new URL(`../public/karts/${f}.webp`, import.meta.url)));
  });
}
test('kart choice: unknown values fall back to a real kart', () => { assert.equal(cleanKart('monster'), 'monster'); assert.equal(cleanKart('__proto__'), 'classic'); assert.equal(cleanKart(undefined), 'classic'); });
