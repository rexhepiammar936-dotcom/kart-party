import '@fontsource-variable/saira/standard.css';
import '@fontsource-variable/saira/standard-italic.css';
// Public results page: leaderboards per track and the latest races. Data from /api/results (cached 30 s).
import { TRACK_INFO, fmtTime } from '../shared/results.js';
import { TrackPath, TRACKS } from '../game/track.js';
import { GHOST_DT } from '../game/tuning.js';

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
  $('cupsCard').hidden = !d.cups?.length;
  $('cups').innerHTML = (d.cups || []).map((c) => `<article class="race cupres"><h3>${esc(c.name)} <small>${when(c.ts)}</small></h3>
    <ol>${c.entries.map((e) => `<li class="${e.place === 1 ? 'top' : ''}">${e.place === 1 ? '🏆' : e.place === 2 ? '🥈' : e.place === 3 ? '🥉' : '4.'} ${dot(e.color)}${esc(e.name)}${e.human ? '' : ' <em>CPU</em>'} <b>${e.points} pts</b></li>`).join('')}</ol></article>`).join('');
  $('recent').innerHTML = d.recent.length ? d.recent.map((r) => `
    <article class="race">
      <h3>${esc(TRACK_INFO[r.track]?.name || r.track)} <small>${r.laps} lap${r.laps === 1 ? '' : 's'} · ${r.difficulty === 'off' ? 'no CPUs' : r.difficulty === 'trial' ? 'time trial' : esc(r.difficulty) + ' CPUs'}${r.items ? '' : ' · no items'} · ${when(r.ts)}</small></h3>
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

// ---- record lap: the track from above with the record holder's car driving the lap ----
let ghost = null, ghostTrack = null, mapT0 = performance.now();
async function loadGhost() {
  ghost = null;
  ghostTrack = new TrackPath(TRACKS[track]);
  $('ghostInfo').textContent = '';
  try {
    const d = await (await fetch(`/api/ghost?track=${track}`)).json();
    ghost = d.ghost;
    $('ghostInfo').textContent = ghost ? `${ghost.name} · ${fmtTime(ghost.t)}` : 'none yet';
  } catch { $('ghostInfo').textContent = ''; }
  mapT0 = performance.now();
}
function drawMap() {
  requestAnimationFrame(drawMap);
  const cv = $('ghostMap'), g = cv.getContext('2d'), t = ghostTrack;
  if (!t) return;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < t.n; i += 8) { x0 = Math.min(x0, t.x[i]); x1 = Math.max(x1, t.x[i]); z0 = Math.min(z0, t.z[i]); z1 = Math.max(z1, t.z[i]); }
  const pad = 24, sc = Math.min((cv.width - pad * 2) / (x1 - x0), (cv.height - pad * 2) / (z1 - z0));
  const ox = (cv.width - (x1 - x0) * sc) / 2, oz = (cv.height - (z1 - z0) * sc) / 2;
  const px = (x) => ox + (x - x0) * sc, pz = (z) => oz + (z - z0) * sc;
  g.clearRect(0, 0, cv.width, cv.height);
  g.lineJoin = 'round';
  for (const [w, c] of [[15 * sc + 6, '#ecebe4'], [15 * sc, '#45484f']]) {
    g.lineWidth = w; g.strokeStyle = c; g.beginPath();
    for (let i = 0; i <= t.n; i += 4) { const j = i % t.n; i ? g.lineTo(px(t.x[j]), pz(t.z[j])) : g.moveTo(px(t.x[j]), pz(t.z[j])); }
    g.closePath(); g.stroke();
  }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(px(t.x[0]), pz(t.z[0]), 4, 0, 7); g.fill();
  if (!ghost) return;
  // The recorded line, then the car moving along it in real time.
  const s = ghost.s, n = s.length / 3;
  g.lineWidth = 2; g.strokeStyle = (ghost.color || '#ffd84a') + 'aa'; g.beginPath();
  for (let i = 0; i < n; i++) i ? g.lineTo(px(s[i * 3] / 10), pz(s[i * 3 + 1] / 10)) : g.moveTo(px(s[0] / 10), pz(s[1] / 10));
  g.stroke();
  const lt = ((performance.now() - mapT0) / 1000) % ghost.t;
  const f = Math.min(n - 1.001, lt / GHOST_DT), i = Math.floor(f), u = f - i;
  const x = (s[i * 3] + (s[i * 3 + 3] - s[i * 3]) * u) / 10, z = (s[i * 3 + 1] + (s[i * 3 + 4] - s[i * 3 + 1]) * u) / 10;
  g.fillStyle = ghost.color || '#ffd84a'; g.strokeStyle = '#fff'; g.lineWidth = 3;
  g.beginPath(); g.arc(px(x), pz(z), 8, 0, 7); g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.font = "700 15px 'Saira Variable', system-ui"; g.fillText(fmtTime(lt), 12, cv.height - 12);
}
requestAnimationFrame(drawMap);

function go() {
  history.replaceState(null, '', `?track=${track}&laps=${laps}`);
  load();
  loadGhost();
}
$('tracks').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { track = b.dataset.t; go(); } });
$('lapsSel').addEventListener('change', (e) => { laps = +e.target.value; go(); });
load();
loadGhost();
setInterval(() => { if (!document.hidden) load(); }, 30000);
