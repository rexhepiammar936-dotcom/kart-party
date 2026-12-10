// Race list editor for a custom cup (TV lobby and admin page): how many races, which tracks, in what order.
import { MAX_RACES } from './results.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Builds the editor inside `el`. `tracks` = [[id, name], ...]. `onChange(races)` runs after every edit.
 * Returns { races, set(list) }.
 */
export function createRaceEditor(el, tracks, onChange = () => {}) {
  const ed = { races: [tracks[0][0]] };
  el.innerHTML = `<p class="races-hint">Played from top to bottom. A track can be in the list more than once.</p>
    <ol class="races-list"></ol>
    <div class="races-tools">
      <button type="button" class="btn ghost" data-t="add">+ Add race</button>
      <button type="button" class="btn ghost" data-t="shuffle">🔀 Shuffle order</button>
      <button type="button" class="btn ghost" data-t="all">All tracks</button>
    </div>`;
  const list = el.querySelector('.races-list');
  const render = () => {
    const r = ed.races, n = r.length;
    list.innerHTML = r.map((t, i) => `<li data-i="${i}"><span class="n">${i + 1}.</span>
      <select aria-label="Race ${i + 1}">${tracks.map(([v, l]) => `<option value="${esc(v)}" ${v === t ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <button type="button" data-a="up" title="Play earlier" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" data-a="down" title="Play later" ${i === n - 1 ? 'disabled' : ''}>↓</button>
      <button type="button" data-a="del" title="Remove" ${n === 1 ? 'disabled' : ''}>✕</button></li>`).join('');
    el.querySelector('[data-t=add]').disabled = n >= MAX_RACES;
  };
  const changed = () => { render(); onChange(ed.races); };
  ed.set = (races) => { ed.races = [...races]; render(); };
  list.addEventListener('change', (e) => { ed.races[+e.target.closest('li').dataset.i] = e.target.value; changed(); });
  el.addEventListener('click', (e) => {
    const r = ed.races;
    const a = e.target.closest('button[data-a]');
    if (a) {
      const i = +a.closest('li').dataset.i;
      if (a.dataset.a === 'del' && r.length > 1) r.splice(i, 1);
      else if (a.dataset.a === 'up' && i > 0) [r[i - 1], r[i]] = [r[i], r[i - 1]];
      else if (a.dataset.a === 'down' && i < r.length - 1) [r[i + 1], r[i]] = [r[i], r[i + 1]];
      return changed();
    }
    const t = e.target.closest('button[data-t]')?.dataset.t;
    if (t === 'add' && r.length < MAX_RACES) {
      const used = new Set(r); // suggest a track that isn't in the list yet
      r.push((tracks.find(([v]) => !used.has(v)) || tracks[0])[0]);
    } else if (t === 'shuffle') {
      for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
    } else if (t === 'all') ed.races = tracks.map(([v]) => v);
    else return;
    changed();
  });
  render();
  return ed;
}

/** "3 races" */
export const racesLabel = (n) => `${n} race${n === 1 ? '' : 's'}`;
