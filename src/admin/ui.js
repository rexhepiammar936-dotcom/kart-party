// Small shared pieces of the admin page.
import { buildCourse } from '../game/pieces.js';
import { TRACKS } from '../game/track.js';

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fmt = (n, d = 0) => (n == null || !Number.isFinite(n) ? '–' : n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }));
export const when = (ms) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Changes the page only when something is different, so focus and open menus survive live updates. */
export function put(el, html) { if (el._h !== html) { el._h = html; el.innerHTML = html; } }

export async function api(path, body) {
  const r = await fetch('/admin/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  if (r.status === 401) { location.reload(); throw new Error('You are logged out.'); }
  if (!r.ok) throw new Error(r.status === 503 ? 'The free daily limit has been reached. It resets at 00:00 UTC.' : `The server answered with error ${r.status}.`);
  return r.json();
}

export function problem(text) { $('problem').hidden = !text; $('problem').textContent = text || ''; }

/** "Are you sure?" Resolves to true or false. */
export function ask(title, text, yes) {
  const d = $('ask');
  d.querySelector('h3').textContent = title; d.querySelector('p').textContent = text;
  const y = d.querySelector('[value=yes]'); y.textContent = yes;
  d.returnValue = '';
  d.showModal();
  return new Promise((done) => {
    d.onclick = (e) => { const b = e.target.closest('button'); if (b) d.close(b.value); else if (e.target === d) d.close('no'); };
    d.onclose = () => done(d.returnValue === 'yes');
  });
}

// ---- tracks as small maps ----
const maps = {};
export function trackMap(id) {
  if (maps[id]) return maps[id];
  const def = TRACKS[id], pts = buildCourse(def.pieces).points.filter((_, i) => i % 6 === 0);
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, h = Math.max(...zs) - z0;
  const s = Math.min(84 / w, 44 / h), ox = (100 - w * s) / 2, oz = (60 - h * s) / 2;
  const d = pts.map((p) => `${(ox + (p.x - x0) * s).toFixed(1)} ${(oz + (p.z - z0) * s).toFixed(1)}`).join('L');
  return (maps[id] = `<svg viewBox="0 0 100 60" aria-hidden="true" style="background:${def.theme.ground}"><path d="M${d}Z" fill="none" stroke="#fff" stroke-width="6.5" stroke-linejoin="round"/><path d="M${d}Z" fill="none" stroke="#2a2c31" stroke-width="4.3" stroke-linejoin="round"/></svg>`);
}

/** Arrow keys move inside a group of choices, like normal radio buttons. */
document.addEventListener('keydown', (e) => {
  const g = e.target.closest?.('[role=radiogroup]');
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!g || !step || e.target.getAttribute('role') !== 'radio') return;
  e.preventDefault();
  const all = [...g.querySelectorAll('[role=radio]:not(:disabled)')], next = all[(all.indexOf(e.target) + step + all.length) % all.length];
  next.focus(); next.click();
});
export const radio = (group, value, on, inner, cls = '') => `<button type="button" role="radio" class="${cls}" data-g="${group}" data-v="${esc(value)}" aria-checked="${on}" tabindex="${on ? 0 : -1}">${inner}</button>`;
export function check(root, group, value) {
  const all = [...root.querySelectorAll(`[data-g="${group}"]`)], any = all.some((b) => b.dataset.v === String(value));
  all.forEach((b, i) => { const on = b.dataset.v === String(value); b.setAttribute('aria-checked', on); b.tabIndex = on || (!any && i === 0) ? 0 : -1; });
}
