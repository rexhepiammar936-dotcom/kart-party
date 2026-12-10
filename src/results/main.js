// Public results page: leaderboards per track and the latest races. Data from /api/results (cached 30 s).
import { TRACK_INFO, fmtTime } from '../shared/results.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const params = new URLSearchParams(location.search);
let track = TRACK_INFO[params.get('track')] ? params.get('track') : 'meadow';
let laps = parseInt(params.get('laps'), 10) || 3;

const when = (ts) => {
  const d = new Date(ts), now = Date.now(), s = (now - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
const dot = (c) => (c ? `<i class="dot" style="background:${esc(c)}"></i>` : '<i class="dot cpu"></i>');

function board(el, rows, empty) {
  el.innerHTML = rows.length
    ? rows.map((r, i) => `<li class="${i === 0 ? 'top' : ''}"><span class="rk">${i === 0 ? '🏆' : i + 1}</span>${dot(r.color)}<span class="nm">${esc(r.name)}</span>
        <span class="tm">${fmtTime(r.ms / 1000)}</span><span class="wh">${when(r.ts)}</span></li>`).join('')
    : `<li class="empty">${empty}</li>`;
}

function render(d) {
  $('tracks').innerHTML = Object.entries(TRACK_INFO).map(([id, t]) => {
    const n = d.counts.find((c) => c.track === id)?.n || 0;
    return `<button data-t="${id}" class="${id === track ? 'on' : ''}">${esc(t.name)} <small>${n} race${n === 1 ? '' : 's'}</small></button>`;
  }).join('');
  $('lapsTrack').textContent = TRACK_INFO[track].name;
  const opts = [...new Set([...d.lapCounts, laps, 3])].sort((a, b) => a - b);
  $('lapsSel').innerHTML = opts.map((n) => `<option ${n === laps ? 'selected' : ''}>${n}</option>`).join('');
  board($('bestLaps'), d.bestLaps, 'No laps saved on this track yet.');
  board($('bestRaces'), d.bestRaces, `No finished ${laps}-lap races on this track yet.`);
  $('recent').innerHTML = d.recent.length ? d.recent.map((r) => `
    <article class="race">
      <h3>${esc(TRACK_INFO[r.track]?.name || r.track)} <small>${r.laps} lap${r.laps === 1 ? '' : 's'} · ${esc(r.difficulty)} CPUs${r.items ? '' : ' · no items'} · ${when(r.ts)}</small></h3>
      <table><tr><th></th><th>Driver</th><th>Time</th><th>Best lap</th></tr>
      ${r.entries.map((e) => `<tr class="${e.human ? '' : 'cpu'}"><td>${e.finished ? e.position : '–'}</td><td>${dot(e.color)}${esc(e.name)}${e.human ? '' : ' <em>CPU</em>'}</td>
        <td>${e.finished ? fmtTime(e.time_ms / 1000) : 'DNF'}</td><td>${e.best_lap_ms != null ? fmtTime(e.best_lap_ms / 1000) : '—'}</td></tr>`).join('')}
      </table>
    </article>`).join('') : '<p class="muted">No races saved yet. Finish a race and it shows up here.</p>';
}

async function load() {
  $('msg').textContent = '';
  try {
    const r = await fetch(`/api/results?track=${track}&laps=${laps}`);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error === 'daily_limit' ? 'The free daily limit has been reached. Results are back after 00:00 UTC.' : 'Results are not available right now.');
    render(d);
  } catch (e) {
    $('msg').textContent = e.message.startsWith('The') || e.message.startsWith('Results') ? e.message : 'Could not load results. Check your connection.';
  }
}

function go() {
  history.replaceState(null, '', `?track=${track}&laps=${laps}`);
  load();
}
$('tracks').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { track = b.dataset.t; go(); } });
$('lapsSel').addEventListener('change', (e) => { laps = +e.target.value; go(); });
load();
setInterval(() => { if (!document.hidden) load(); }, 30000);
