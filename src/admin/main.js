import { SAFE_RANGES, projectedHours, worstCaseRate } from '../shared/config.js';
import { TRACK_INFO, fmtTime } from '../shared/results.js';
import { GAME_OPTS } from '../shared/game-opts.js';
import { DEFAULT_RACES } from '../shared/results.js';
import { createRaceEditor, racesLabel } from '../shared/race-list.js';

/** Race settings form for one room (prefilled with what its TV reported). */
function optsForm(r) {
  const o = r.gameOpts || {};
  const races = o.races || DEFAULT_RACES;
  const sel = (k, def) => `<label>${def.label} <select data-k="${k}">${Object.entries(def.values).map(([v, t]) =>
    `<option value="${v}" ${String(o[k]) === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  return `<form class="room-opts" data-code="${esc(r.code)}">
    ${Object.entries(GAME_OPTS).map(([k, def]) => sel(k, def)).join('')}
    <label class="races">Custom cup <input type="hidden" data-k="races" value="${esc(races.join(','))}">
      <button type="button" class="ghost races-btn" data-races title="${esc(races.map((t) => GAME_OPTS.track.values[t] || t).join(' → '))}">🏁 Races (${races.length})</button></label>
    <button type="submit">Apply to this room</button>
    <span class="muted note">${r.gameOpts ? 'Showing the TV\'s current settings.' : 'This TV hasn\'t reported its settings yet (older page).'} Changes reach the TV at once and count from its next race.</span>
  </form>`;
}

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n, d = 0) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }));
const hrs = (ms) => fmt(ms / 3600000, 2) + ' h';
const stat = (value, label) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`;
const time = (ms) => new Date(ms).toLocaleString();

async function api(path, body) {
  const r = await fetch('/admin/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  if (r.status === 401) { location.reload(); throw new Error('unauthorized'); }
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

let settingsLoaded = false;

function render(d) {
  const t = d.today;
  $('day').textContent = d.day;
  $('updated').textContent = 'Updated ' + new Date(d.now).toLocaleTimeString();

  const pct = Math.min(100, t.pct);
  $('bar').style.width = pct + '%';
  $('bar').className = pct > 90 ? 'bad' : pct > 70 ? 'warn' : '';
  const reset = new Date(Date.UTC(new Date(d.now).getUTCFullYear(), new Date(d.now).getUTCMonth(), new Date(d.now).getUTCDate() + 1));
  const untilMs = reset - d.now;
  $('budget').innerHTML =
    stat(fmt(t.pct, 1) + ' %', 'of the daily Durable Objects request limit') +
    stat(fmt(t.usedRequests) + ' / ' + fmt(d.limits.doRequestsPerDay), 'DO requests used (estimate)') +
    stat(fmt(t.msgs), 'incoming WebSocket messages (20 = 1 request)') +
    stat(fmt(t.hoursLeft, 1) + ' h', `4-player racing left today (at ${fmt(t.rateUsed, 1)} msg/s, ${t.rateMeasured ? 'measured today' : 'worst case for current settings'})`) +
    stat(reset.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), `daily reset (00:00 UTC) in ${Math.floor(untilMs / 3600000)} h ${Math.floor(untilMs / 60000) % 60} min, your local time`) +
    stat(t.limit_hit ? '<span class="off">Yes</span>' : '<span class="on">No</span>', 'free limit hit today');

  $('play').innerHTML =
    stat(hrs(t.race_ms), 'racing played') + stat(fmt(t.races), 'races finished') +
    stat(fmt(t.rooms), 'rooms created') + stat(fmt(t.peak_players), 'peak simultaneous players');

  // Don't redraw the rooms while someone is editing a room's settings.
  if ($('live').querySelector('form.dirty') || $('live').contains(document.activeElement) || $('racesDlg').open) return renderRest(d);
  $('live').innerHTML = d.live.length ? d.live.map((r) => `
    <div class="room">
      <h3>${esc(r.code)} <span class="pill">${esc(r.state)}</span>
        <span class="${r.tvConnected ? 'on' : 'off'}">TV ${r.tvConnected ? 'connected' : 'disconnected'}</span>
        ${r.state === 'lobby' && r.tvConnected && r.players.length ? `<button data-start="${esc(r.code)}">Start race</button>` : ''}
        <button class="danger" data-close="${esc(r.code)}">Close room</button></h3>
      <div class="muted">Players: ${r.players.length ? r.players.map((p) => `<span class="${p.connected ? 'on' : 'off'}">${esc(p.name)} (${p.connected ? 'connected' : 'disconnected'})</span>
        <button class="kick" data-kick="${esc(r.code)}" data-slot="${p.slot}" data-name="${esc(p.name)}">Kick</button>`).join(' · ') : 'none'}</div>
      <div class="muted">Race time: ${r.raceStartedAt ? fmt((d.now - r.raceStartedAt) / 1000) + ' s (current race)' : '—'} ·
        ${fmt(r.msgsPerSec, 1)} incoming msg/s · avg phone→TV→phone latency ${r.latencyMs == null ? '—' : r.latencyMs + ' ms'} ·
        ${r.live ? "status live" : `last report ${fmt((d.now - r.updated) / 1000)} s ago`}</div>
      ${optsForm(r)}
    </div>`).join('') : '<p class="muted">No active rooms. (A new room shows up within about 10 seconds.)</p>';
  renderRest(d);
}

function renderRest(d) {

  // 30-day chart: % of free budget per day.
  const hist = [...d.history].reverse();
  const w = 600, h = 140, bw = w / 30;
  $('chart').innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Percent of free budget per day">
    <line x1="0" x2="${w}" y1="${h * 0.1}" y2="${h * 0.1}" stroke="#d33" stroke-dasharray="4 3"/>
    ${hist.map((r, i) => {
      const bh = Math.min(1, r.pct / 100) * h * 0.9;
      return `<rect x="${i * bw + 2}" y="${h - bh}" width="${bw - 4}" height="${bh}" fill="${r.limit_hit ? '#d33' : '#2e9e57'}"><title>${r.day}: ${fmt(r.pct, 1)} %</title></rect>`;
    }).join('')}</svg><div class="muted">Bars: % of the daily free request limit (red dashed line = 100 %).</div>`;

  $('history').innerHTML = '<tr><th>Day (UTC)</th><th>Messages</th><th>% of free budget</th><th>Hours played</th><th>Races</th><th>Rooms</th><th>Limit hit</th></tr>' +
    d.history.map((r) => `<tr><td>${r.day}</td><td>${fmt(r.msgs)}</td><td>${fmt(r.pct, 1)} %</td><td>${hrs(r.race_ms)}</td><td>${r.races}</td><td>${r.rooms}</td><td>${r.limit_hit ? '<b class="off">yes</b>' : 'no'}</td></tr>`).join('');

  $('problems').innerHTML = d.problems.length
    ? '<tr><th>Time</th><th>Room</th><th>Problem</th><th>Detail</th></tr>' + d.problems.map((p) => `<tr><td>${time(p.ts)}</td><td>${esc(p.code)}</td><td>${esc(p.kind)}</td><td>${esc(p.detail)}</td></tr>`).join('')
    : '<tr><td class="muted">No problems recorded in the last 30 days.</td></tr>';

  if (!settingsLoaded) {
    settingsLoaded = true;
    const f = $('settingsForm');
    for (const [k, [lo, hi]] of Object.entries(SAFE_RANGES)) { f[k].min = lo; f[k].max = hi; f[k].value = d.settings[k]; }
    updateProj();
  }
}

function updateProj() {
  const f = $('settingsForm');
  const net = { steerHz: +f.steerHz.value, steerThreshold: +f.steerThreshold.value, tvHz: +f.tvHz.value };
  const r = worstCaseRate(net);
  const h = projectedHours(r);
  $('proj').innerHTML = `Worst case with 4 phones: <b>${r} msg/s</b> → <b class="${h >= 10 ? 'on' : 'off'}">${fmt(h, 1)} hours/day</b> of racing.`;
}
$('settingsForm').addEventListener('input', updateProj);
$('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const r = await api('settings', { steerHz: +f.steerHz.value, steerThreshold: +f.steerThreshold.value, tvHz: +f.tvHz.value });
    for (const k of Object.keys(r.settings)) f[k].value = r.settings[k];
    $('saveMsg').textContent = 'Saved. New rooms will use these values.';
    updateProj();
  } catch (err) { $('saveMsg').textContent = 'Could not save: ' + err.message; }
});

document.addEventListener('click', async (e) => {
  const code = e.target?.dataset?.close;
  if (!code) return;
  if (!confirm(`Close room ${code}? Everyone in it will be disconnected.`)) return;
  try { await api('close', { code }); refresh(); } catch (err) { alert('Could not close the room: ' + err.message); }
});

async function refresh() {
  try { render(await api('dashboard')); }
  catch (err) { $('updated').textContent = 'Could not load: ' + err.message; }
  try { renderRaces((await api('races')).races); } catch { /* shown by the dashboard error */ }
}

function renderRaces(races) {
  $('races').innerHTML = races.length
    ? '<tr><th>When</th><th>Room</th><th>Track</th><th>Laps</th><th>Drivers (time · best lap)</th><th></th></tr>' + races.map((r) => `<tr>
      <td>${esc(time(r.ts))}</td><td>${esc(r.code)}</td><td>${esc(TRACK_INFO[r.track]?.name || r.track)}</td><td>${r.laps}</td>
      <td>${r.entries.map((e) => `${e.finished ? e.position + '. ' : 'DNF '}${esc(e.name)}${e.human ? '' : ' (CPU)'} ${e.finished ? fmtTime(e.time_ms / 1000) : ''} · ${e.best_lap_ms != null ? fmtTime(e.best_lap_ms / 1000) : '—'}`).join('<br>')}</td>
      <td><button class="ghost danger" data-del="${r.id}">Delete</button></td></tr>`).join('')
    : '<tr><td class="muted">No races saved yet.</td></tr>';
}
$('ghostTrack').innerHTML = Object.entries(TRACK_INFO).map(([id, t]) => `<option value="${id}">${esc(t.name)}</option>`).join('');
$('ghostDel').addEventListener('click', async () => {
  const t = $('ghostTrack').value;
  if (!confirm(`Delete the record-lap ghost for ${TRACK_INFO[t].name}? The next record lap will become the new ghost.`)) return;
  try { await api('ghost-delete', { track: t }); alert('Deleted.'); } catch (err) { alert('Could not delete: ' + err.message); }
});
$('races').addEventListener('click', async (e) => {
  const id = e.target.closest('[data-del]')?.dataset.del;
  if (!id || !confirm('Delete this race permanently? Its times will be removed from the leaderboards.')) return;
  try { await api('race-delete', { id: +id }); refresh(); } catch (err) { alert('Could not delete: ' + err.message); }
});

// Refresh every 30 s, only while the tab is visible.
refresh();
setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 10000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });

// Room settings forms
$('live').addEventListener('change', (e) => e.target.closest('form.room-opts')?.classList.add('dirty'));
$('live').addEventListener('submit', async (e) => {
  const f = e.target.closest('form.room-opts');
  if (!f) return;
  e.preventDefault();
  const opts = {};
  f.querySelectorAll('select[data-k], input[data-k]').forEach((s) => { opts[s.dataset.k] = s.value; });
  const btn = f.querySelector('button');
  btn.disabled = true; btn.textContent = 'Applying…';
  try {
    const r = await api('room-opts', { code: f.dataset.code, opts });
    btn.textContent = r.tv ? 'Applied ✓' : 'Saved (TV offline: it gets them when it reconnects)';
    f.classList.remove('dirty');
  } catch (err) { btn.textContent = 'Failed: ' + err.message; }
  setTimeout(() => { btn.disabled = false; btn.textContent = 'Apply to this room'; }, 2500);
});

// Start race / kick player
$('live').addEventListener('click', async (e) => {
  const start = e.target.closest('[data-start]'), kick = e.target.closest('[data-kick]');
  if (start) {
    start.disabled = true; start.textContent = 'Starting…';
    try {
      const r = await api('room-start', { code: start.dataset.start });
      start.textContent = r.ok ? 'Started ✓' : !r.tv ? 'TV offline' : `Not in the lobby (${r.state})`;
    } catch (err) { start.textContent = 'Failed: ' + err.message; }
    setTimeout(refresh, 2500);
  }
  if (kick) {
    if (!confirm(`Remove ${kick.dataset.name} from room ${kick.dataset.kick}? They can join again if they want.`)) return;
    kick.disabled = true;
    try {
      const r = await api('kick', { code: kick.dataset.kick, slot: +kick.dataset.slot });
      kick.textContent = r.ok ? 'Kicked ✓' : 'Already gone';
    } catch (err) { kick.textContent = 'Failed: ' + err.message; }
    setTimeout(refresh, 1500);
  }
});

// Custom cup race list: one popup, opened from a room's "Races" button; Done writes the list into that form.
const TRACKS = Object.entries(GAME_OPTS.track.values);
let racesForm = null;
const racesEd = createRaceEditor($('racesDlgEditor'), TRACKS, (r) => { $('racesDlgCount').textContent = racesLabel(r.length); });
$('live').addEventListener('click', (e) => {
  const b = e.target.closest('[data-races]');
  if (!b) return;
  racesForm = b.closest('form.room-opts');
  racesEd.set(racesForm.querySelector('input[data-k=races]').value.split(',').filter(Boolean));
  $('racesDlgCount').textContent = racesLabel(racesEd.races.length);
  $('racesDlgRoom').textContent = racesForm.dataset.code;
  $('racesDlg').showModal();
});
$('racesDlgCancel').addEventListener('click', () => $('racesDlg').close());
$('racesDlgOk').addEventListener('click', () => {
  const r = racesEd.races;
  racesForm.querySelector('input[data-k=races]').value = r.join(',');
  const btn = racesForm.querySelector('[data-races]');
  btn.textContent = `🏁 Races (${r.length})`;
  btn.title = r.map((t) => GAME_OPTS.track.values[t]).join(' → ');
  const mode = racesForm.querySelector('select[data-k=mode]');
  if (mode.value !== 'custom') mode.value = 'custom'; // editing the list means you want the custom cup
  racesForm.classList.add('dirty');
  $('racesDlg').close();
});
