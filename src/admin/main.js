// Admin page: tabs, the list of rooms, saved results, settings for new rooms and usage of the free plan.
import '@fontsource-variable/saira/standard.css';
import '@fontsource-variable/saira/standard-italic.css';
import { TRACK_INFO, fmtTime } from '../shared/results.js';
import { $, api, ask, check, esc, fmt, plural, problem, put, trackMap, when } from './ui.js';
import { DEFAULTS, netForm, raceForm } from './forms.js';
import { STATES, closeRoom, openRoom } from './room.js';

let dash = null, rooms = [], loadedAt = 0, notice = '', shown = '';
const page = () => location.hash.slice(1).split('/')[0] || 'rooms';
const chosen = () => (page() === 'rooms' ? location.hash.split('/')[1] || null : null);

// ---- pages ----
function show() {
  const p = ['rooms', 'results', 'new', 'usage'].includes(page()) ? page() : 'rooms';
  document.querySelectorAll('.page').forEach((m) => { m.hidden = m.id !== p; });
  document.querySelectorAll('#tabs a').forEach((a) => { if (a.hash === '#' + p) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  problem('');
  if (p === 'rooms') showRooms(); else closeRoom();
  if (p === 'results') loadResults();
  if (p !== 'results') refresh();
}
addEventListener('hashchange', show);

async function refresh() {
  loadedAt = Date.now();
  try { dash = await api('dashboard'); } catch (e) { problem(e.message.startsWith('Failed') ? 'No connection to the server.' : e.message); return; }
  rooms = dash.live.sort((a, b) => b.tvConnected - a.tvConnected); // rooms in use first
  if (page() === 'rooms') showRooms();
  renderUsage(dash);
  if (page() !== 'new' || !defaults) renderDefaults(dash);
}
// The open room is live by itself; the list of rooms is asked for now and then, only while the page is visible.
setInterval(() => {
  if (document.visibilityState !== 'visible' || page() === 'results' || page() === 'new') return;
  if (Date.now() - loadedAt >= (chosen() || page() === 'usage' ? 30000 : 8000)) refresh();
}, 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && page() === 'rooms') refresh(); });

// ---- rooms ----
function showRooms() {
  if (!dash) return;
  let c = chosen();
  if (!c && rooms.length === 1 && !notice) { c = rooms[0].code; history.replaceState(null, '', `#rooms/${c}`); } // only one: open it
  put($('roomList'), rooms.map((r) => `<a href="#rooms/${esc(r.code)}" ${r.code === c ? 'aria-current="true"' : ''}><b>${esc(r.code)}</b>
    <span>${r.tvConnected ? STATES[r.state] || '' : '<span class="warn">TV disconnected</span>'}<br>${r.players.length ? plural(r.players.length, 'player') : 'No players yet'}</span></a>`).join('') || '<p class="hint">None</p>');
  $('room').hidden = !c; $('noRoom').hidden = !!c;
  if (!c) {
    closeRoom();
    put($('noRoom'), rooms.length ? `<h2>${notice || 'Choose a room'}</h2><p>Pick one of the open rooms to control its race, its players and its settings.</p>`
      : `<h2>${notice || 'No rooms are open'}</h2><p>Open <b>${esc(location.host)}</b> on the TV. Its room appears here within a few seconds.</p>`);
    return;
  }
  notice = '';
  if (shown !== c) { shown = c; const a = $('roomList').querySelector('[aria-current]'); if (a) $('roomList').scrollLeft = a.offsetLeft - $('roomList').offsetLeft; }
  openRoom(c, {
    onView(v) { const i = rooms.findIndex((r) => r.code === v.code); if (i < 0) rooms.push(v); else rooms[i] = { ...rooms[i], ...v }; showRooms(); },
    onGone(code) { rooms = rooms.filter((r) => r.code !== code); notice = `Room ${esc(code)} is closed`; history.replaceState(null, '', '#rooms'); showRooms(); setTimeout(refresh, 1500); },
  });
}

// ---- new rooms ----
let defaults = null;
const defForm = raceForm($('defOpts'), (c) => { Object.assign(defaults.opts, c); saveDefaults(); });
const defNet = netForm($('defNet'), 'Save for new rooms', async (n) => defNet.update((await api('settings', n)).settings, true));
function renderDefaults(d) {
  defaults = { on: d.roomDefaults.on, opts: { ...DEFAULTS, ...d.roomDefaults.opts } };
  defForm.update(defaults.opts); defNet.update(d.settings); showDefaults();
}
function showDefaults() {
  document.querySelectorAll('[data-def]').forEach((b) => { const on = (b.dataset.def === 'on') === defaults.on; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
  $('defOpts').hidden = !defaults.on; $('defHead').hidden = !defaults.on;
}
let defT = 0;
function saveDefaults() {
  $('defNote').textContent = 'Saving…';
  clearTimeout(defT);
  defT = setTimeout(async () => { try { await api('room-defaults', defaults); $('defNote').textContent = 'Saved'; } catch (e) { $('defNote').textContent = `Not saved. ${e.message}`; } }, 400);
}
document.querySelector('.choice').addEventListener('click', (e) => { const b = e.target.closest('[data-def]'); if (b && defaults) { defaults.on = b.dataset.def === 'on'; showDefaults(); saveDefaults(); } });

// ---- results ----
let res = null;
$('raceTrack').innerHTML = '<option value="">All tracks</option>' + Object.entries(TRACK_INFO).map(([id, t]) => `<option value="${id}">${esc(t.name)}</option>`).join('');
$('raceTrack').addEventListener('change', renderResults);
async function loadResults() { try { res = await api('results'); renderResults(); } catch (e) { problem(e.message); } }
const dot = (c) => `<i class="dot" style="background:${esc(c)}"></i>`;
function renderResults() {
  const t = $('raceTrack').value, list = res.races.filter((r) => !t || r.track === t);
  put($('races'), list.map((r) => `<article><header><h3>${esc(TRACK_INFO[r.track]?.name || r.track)}</h3><span>${plural(r.laps, 'lap')}, room ${esc(r.code)}<br>${when(r.ts)}</span></header>
    <table>${r.entries.map((e) => `<tr><td>${e.finished ? e.position : ''}</td><td>${dot(e.color)}${esc(e.name)}${e.human ? '' : ' <small>CPU</small>'}</td><td>${e.finished ? fmtTime(e.time_ms / 1000) : 'Did not finish'}</td><td>${e.best_lap_ms != null ? fmtTime(e.best_lap_ms / 1000) : ''}</td></tr>`).join('')}</table>
    <button type="button" class="plain red" data-race="${r.id}">Delete race</button></article>`).join('') || '<p class="hint">No races saved here yet.</p>');
  put($('ghosts'), Object.entries(TRACK_INFO).map(([id, tr]) => { const g = res.ghosts.find((x) => x.track === id); return `<div class="tile">${trackMap(id)}<span>${esc(tr.name)}</span><small>${g ? `${esc(g.name)}, ${fmtTime(g.time_ms / 1000)}` : 'No record yet'}</small>${g ? `<button type="button" class="plain red" data-ghost="${id}">Delete</button>` : ''}</div>`; }).join(''));
  put($('cups'), res.cups.map((c) => `<article><header><h3>${esc(c.name)}</h3><span>${when(c.ts)}</span></header><table>${c.entries.map((e) => `<tr><td>${e.place}</td><td>${dot(e.color)}${esc(e.name)}${e.human ? '' : ' <small>CPU</small>'}</td><td>${plural(e.points, 'point')}</td></tr>`).join('')}</table>
    <button type="button" class="plain red" data-cup="${c.id}">Delete cup result</button></article>`).join('') || '<p class="hint">No cups finished yet.</p>');
}
$('results').addEventListener('click', async (e) => {
  const d = e.target.closest('button')?.dataset;
  const [path, body, title, text] = d?.race ? ['race-delete', { id: +d.race }, 'Delete this race?', 'Its times also leave the leaderboards.']
    : d?.ghost ? ['ghost-delete', { track: d.ghost }, `Delete the ghost of ${TRACK_INFO[d.ghost].name}?`, 'The next record lap becomes the new ghost.']
      : d?.cup ? ['cup-delete', { id: +d.cup }, 'Delete this cup result?', 'The races of the cup stay saved.'] : [];
  if (!path || !(await ask(title, `${text} This can't be undone.`, 'Delete'))) return;
  try { await api(path, body); loadResults(); } catch (err) { problem(err.message); }
});

// ---- usage ----
function renderUsage(d) {
  const t = d.today, h = (ms) => `${fmt(ms / 3600000, 1)} h`, reset = new Date(d.now); reset.setUTCHours(24, 0, 0, 0);
  $('bar').style.width = Math.min(100, t.pct) + '%'; $('bar').className = t.pct > 90 ? 'bad' : t.pct > 70 ? 'warn' : '';
  put($('budget'), t.limit_hit ? "<b>Today's free limit has been reached.</b>" : `<b>${fmt(t.pct, 1)} % used.</b> Enough for about ${fmt(t.hoursLeft, 1)} more hours of racing with 4 players.`);
  const f = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  put($('today'), f(plural(t.races, 'race'), 'finished today') + f(h(t.race_ms), 'of racing today') + f(plural(t.rooms, 'room'), 'opened today') + f(plural(t.peak_players, 'player'), 'at the same time, at most') + f(reset.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), 'the limit starts again'));
  const hist = [...d.history].reverse(), W = 600, H = 120, bw = W / 30;
  put($('chart'), `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Share of the free plan used per day">${hist.map((r, i) => { const b = Math.max(1, Math.min(1, r.pct / 100) * H); return `<rect x="${i * bw + 2}" y="${H - b}" width="${bw - 4}" height="${b}" fill="${r.limit_hit ? '#d8322a' : '#2a2c31'}"><title>${r.day}: ${fmt(r.pct, 1)} %</title></rect>`; }).join('')}</svg><p class="hint">Share of the free plan used per day. The top of the chart is the daily limit.</p>`);
  put($('history'), '<tr><th>Day (UTC)</th><th>Used</th><th>Racing</th><th>Races</th><th>Rooms</th><th>Messages</th><th></th></tr>' + d.history.map((r) => `<tr><td>${r.day}</td><td>${fmt(r.pct, 1)} %</td><td>${h(r.race_ms)}</td><td>${r.races}</td><td>${r.rooms}</td><td>${fmt(r.msgs)}</td><td>${r.limit_hit ? '<b class="red">Limit reached</b>' : ''}</td></tr>`).join(''));
  const KIND = { connection_errors: 'Connection errors', frequent_reconnects: 'Phones keep reconnecting', limit_hit: 'Free limit reached', results_rejected: 'Results refused', admin_login_failed: 'Wrong admin password' };
  $('clearProblems').hidden = !d.problems.length;
  put($('problems'), d.problems.length ? '<tr><th>When</th><th>Room</th><th>What</th><th>Details</th></tr>' + d.problems.map((p) => `<tr><td>${when(p.ts)}</td><td>${esc(p.code)}</td><td>${esc(KIND[p.kind] || p.kind)}</td><td>${esc(p.detail.replace(/_/g, ' '))}</td></tr>`).join('') : '<tr><td>None in the last 30 days.</td></tr>');
}
$('clearProblems').addEventListener('click', async () => {
  if (!(await ask('Clear the list of problems?', "This can't be undone.", 'Clear list'))) return;
  try { await api('problems-clear', {}); refresh(); } catch (e) { problem(e.message); }
});

show();
