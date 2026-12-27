// The few newer built-ins that the game or three.js may call and TV browsers from 2017-2021 lack.
const add = (o, k, f) => { if (!o[k]) Object.defineProperty(o, k, { value: f, writable: true, configurable: true }); };
function at(i) { i = Math.trunc(i) || 0; return this[i < 0 ? this.length + i : i]; }
for (const C of [Array, String, Float32Array, Uint8Array, Uint16Array, Uint32Array]) add(C.prototype, 'at', at);
add(Array.prototype, 'flat', function (d = 1) { return this.reduce((a, v) => a.concat(d > 0 && Array.isArray(v) ? v.flat(d - 1) : [v]), []); });
add(Array.prototype, 'flatMap', function (f) { return this.map(f).flat(); });
add(Object, 'fromEntries', (list) => { const o = {}; for (const [k, v] of list) o[k] = v; return o; });
add(Object, 'hasOwn', (o, k) => Object.prototype.hasOwnProperty.call(o, k));
add(String.prototype, 'replaceAll', function (a, b) { return a instanceof RegExp ? this.replace(a, b) : this.split(a).join(b); });
add(Element.prototype, 'replaceChildren', function (...n) { this.textContent = ''; this.append(...n); });
if (!window.queueMicrotask) window.queueMicrotask = (f) => Promise.resolve().then(f);
if (!window.structuredClone) window.structuredClone = (o) => JSON.parse(JSON.stringify(o));
if (!window.WeakRef) window.WeakRef = class { constructor(o) { this.o = o; } deref() { return this.o; } };
if (!window.FinalizationRegistry) window.FinalizationRegistry = class { register() {} unregister() {} };
add(CanvasRenderingContext2D.prototype, 'roundRect', function (x, y, w, h, r = 0) {
  r = Math.min(Array.isArray(r) ? r[0] : r, w / 2, h / 2);
  this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
});
