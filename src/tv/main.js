// TV page: lobby (room code + QR, live input bars, budget overlay) and the race.
import qrcode from 'qrcode-generator';
import { RoomClient } from './room-client.js';
import { MAX_PLAYERS, BTN, worstCaseRate, projectedHours , CAR_TYPES } from '../shared/config.js';
import { store } from '../shared/net-util.js';
import { loadModels } from '../game/models.js';
import { Game, sfx } from '../game/game.js';
import { CUPS, cleanRaces, DEFAULT_RACES, MAX_RACES } from '../shared/results.js';
import { cleanGameOpts } from '../shared/game-opts.js';

const $ = (id) => document.getElementById(id);
const room = new RoomClient();
let publicUrl = location.origin;
let debugOn = false; // press D

function isLocalHost(host) {
  return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?)/.test(host);
}

async function loadConfig() {
  try {
    const r = await fetch('/api/config', { cache: 'no-store' });
    const j = await r.json();
    if (j.publicUrl) publicUrl = j.publicUrl.replace(/\/+$/, '');
  } catch {}
  const host = new URL(publicUrl).hostname;
  if (isLocalHost(host)) {
    $('urlWarn').hidden = false;
    $('urlWarn').textContent = 'This address only works on this computer or network. Set PUBLIC_URL (or open the public site) so phones on mobile data can join.';
  }
}

function renderCode(code) {
  $('code').textContent = code;
  const url = `${publicUrl}/${code}`;
  $('joinUrl').textContent = url.replace(/^https?:\/\//, '');
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

// ---- slots ----
const BTN_NAMES = [['ACCEL', 'Gas'], ['BRAKE', 'Brake'], ['DRIFT', 'Drift'], ['ITEM', 'Item'], ['PAUSE', 'Pause']];
const slotEls = [];
function buildSlots() {
  const wrap = $('slots');
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const el = document.createElement('div');
    el.className = 'slot empty';
    el.innerHTML = `
      <div class="slot-head"><div class="swatch"></div><div class="pname">Player ${i + 1}</div><div class="pstate">Waiting…</div></div>
      <div class="steer"><div class="mid"></div><div class="raw"></div><div class="smooth"></div></div>
      <div class="btns">${BTN_NAMES.map(([k, n]) => `<span data-b="${k}">${n}</span>`).join('')}</div>
      <div class="meta">&nbsp;</div>`;
    wrap.appendChild(el);
    slotEls.push({
      root: el, swatch: el.querySelector('.swatch'), name: el.querySelector('.pname'), state: el.querySelector('.pstate'),
      raw: el.querySelector('.raw'), smooth: el.querySelector('.smooth'), meta: el.querySelector('.meta'),
      btns: Object.fromEntries([...el.querySelectorAll('.btns span')].map((s) => [s.dataset.b, s])),
    });
  }
}

function renderPlayers() {
  room.players.forEach((p, i) => {
    const s = slotEls[i];
    s.root.classList.toggle('empty', !p);
    s.root.classList.toggle('away', !!p && !p.connected);
    s.name.textContent = p ? `${p.name} ${CAR_TYPES[p.car || 'balanced']?.icon || ''}` : `Player ${i + 1}`;
    s.name.title = p ? `${CAR_TYPES[p.car || 'balanced']?.name} car` : '';
    s.swatch.style.background = p ? p.color : '#444';
    s.root.style.borderColor = p?.connected ? p.color : 'transparent';
    s.state.textContent = !p ? 'Waiting…' : p.connected ? 'Connected' : 'Disconnected';
    s.state.className = 'pstate ' + (!p ? '' : p.connected ? 'ok' : 'bad');
  });
}

function bar(el, v) {
  const w = Math.abs(v) * 50;
  el.style.width = w + '%';
  el.style.left = v >= 0 ? '50%' : 50 - w + '%';
}

function frame() {
  const now = performance.now();
  room.players.forEach((p, i) => {
    const s = slotEls[i];
    if (!p) return;
    const inp = p.input;
    bar(s.raw, inp.steerTarget);
    bar(s.smooth, room.steerValue(i, now));
    const b = room.buttons(i);
    for (const [k] of BTN_NAMES) s.btns[k].classList.toggle('on', !!(b & BTN[k]));
    s.meta.textContent = `seq ${inp.seq}  ·  ${room.playerRate(i, now).toFixed(1)} msg/s  ·  last ${inp.recvAt ? ((now - inp.recvAt) / 1000).toFixed(1) + 's ago' : '—'}`;
  });
  renderDebug();
  requestAnimationFrame(frame);
}

function renderDebug() {
  const el = $('debug');
  el.classList.toggle('hidden', !debugOn);
  if (!debugOn) return;
  const r = room.roomRate();
  const hrs = room.projectedHours();
  const st = room.settings;
  const worst = worstCaseRate(st);
  const cls = (ok) => (ok ? 'good' : 'badv');
  el.innerHTML =
    `room ${room.code}  state ${room.state}\n` +
    `incoming msg/s (room counter): <span class="${cls(r == null || r <= 50)}">${r == null ? '—' : r.toFixed(1)}</span>\n` +
    `projected hours/day at this rate: <span class="${cls(hrs == null || hrs >= 10)}">${hrs == null ? '—' : hrs === Infinity ? '∞' : hrs.toFixed(1)}</span>\n` +
    `TV messages sent: ${room.sentCount}   room total: ${room.roomCount ?? '—'}\n` +
    `settings: steer ${st.steerHz} Hz, threshold ${st.steerThreshold}, TV ${st.tvHz} Hz\n` +
    `worst case 4 phones: ${worst} msg/s → ${projectedHours(worst).toFixed(1)} h/day` +
    (game ? `\nFPS ${game.fps.toFixed(0)}  render scale ${Math.round((game.opts.renderScale || 1) * 100)} % ([ and ] to change)` : '');
}

// ---- wiring ----
room.addEventListener('code', (e) => renderCode(e.detail));
room.addEventListener('status', (e) => { $('conn').textContent = e.detail.text; $('conn').className = 'conn ' + (e.detail.ok ? 'ok' : 'bad'); });
room.addEventListener('players', renderPlayers);
room.addEventListener('banner', (e) => { $('banner').hidden = !e.detail; $('banner').textContent = e.detail || ''; });
room.addEventListener('buttons', (e) => {
  if (game) return;
  // In the lobby, pressing Drift on a phone makes it buzz (tests the round trip and haptics).
  if (e.detail.changed & BTN.DRIFT && e.detail.buttons & BTN.DRIFT) room.event(e.detail.slot, { haptic: [30, 40, 30] });
});
addEventListener('keydown', (e) => {
  if (e.key === 'd' || e.key === 'D') debugOn = !debugOn;
  if (!game && e.key === 'Enter' && !$('startBtn').disabled) startRace();
});

// ---- race start ----
let models = null;
let game = null;
const opts = Object.assign({ mode: 'single', track: 'meadow', laps: 3, difficulty: 'normal', split: 'side', items: 'on', catchUp: 'off', ghost: 'on', weather: 'day' }, store.get('kp_tv_opts', {}));
$('optMode').value = opts.mode;
opts.races = cleanRaces(opts.races) || [...DEFAULT_RACES];
const cupName = () => (opts.mode === 'custom' ? 'Custom Cup' : CUPS[opts.mode]?.name);
const syncMode = () => {
  const custom = opts.mode === 'custom';
  $('optTrack').disabled = !!CUPS[opts.mode];
  $('optTrack').closest('label').hidden = custom; // the race list replaces the track picker
  $('racesBtn').hidden = !custom;
  if (!custom) openRaces(false);
};
$('optTrack').value = opts.track; $('optLaps').value = opts.laps; $('optDiff').value = opts.difficulty; $('optSplit').value = opts.split;
$('optItems').value = opts.items; $('optCatch').value = opts.catchUp; $('optGhost').value = opts.ghost; $('optWeather').value = opts.weather; $('optSound').value = sfx.muted ? 'off' : 'on';
// ---- custom cup: race list (how many, which tracks, in what order) ----
const TRACK_OPTS = [...$('optTrack').options].map((o) => [o.value, o.textContent]);
function renderRaces() {
  const r = opts.races, n = r.length;
  $('racesList').innerHTML = r.map((t, i) => `<li data-i="${i}"><span class="n">${i + 1}.</span>
    <select aria-label="Race ${i + 1}">${TRACK_OPTS.map(([v, l]) => `<option value="${v}" ${v === t ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <button data-a="up" title="Play earlier" ${i === 0 ? 'disabled' : ''}>↑</button><button data-a="down" title="Play later" ${i === n - 1 ? 'disabled' : ''}>↓</button>
    <button data-a="del" title="Remove" ${n === 1 ? 'disabled' : ''}>✕</button></li>`).join('');
  $('racesCount').textContent = `${n} race${n > 1 ? 's' : ''}`;
  $('racesSum').textContent = `${n} race${n > 1 ? 's' : ''}`;
  $('raceAdd').disabled = n >= MAX_RACES;
}
function racesChanged() { store.set('kp_tv_opts', opts); renderRaces(); settingsSummary(); updateStart(); setTimeout(reportOpts); }
function openRaces(open) { $('racesPanel').hidden = !open; $('racesBtn').setAttribute('aria-expanded', String(open)); }
$('racesBtn').addEventListener('click', () => openRaces($('racesPanel').hidden));
$('racesClose').addEventListener('click', () => openRaces(false));
$('racesList').addEventListener('change', (e) => { const i = +e.target.closest('li').dataset.i; opts.races[i] = e.target.value; racesChanged(); });
$('racesList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const r = opts.races, i = +b.closest('li').dataset.i;
  if (b.dataset.a === 'del' && r.length > 1) r.splice(i, 1);
  else if (b.dataset.a === 'up' && i > 0) [r[i - 1], r[i]] = [r[i], r[i - 1]];
  else if (b.dataset.a === 'down' && i < r.length - 1) [r[i + 1], r[i]] = [r[i], r[i + 1]];
  racesChanged();
});
$('raceAdd').addEventListener('click', () => {
  if (opts.races.length >= MAX_RACES) return;
  const used = new Set(opts.races); // suggest a track that isn't in the list yet
  opts.races.push((TRACK_OPTS.find(([v]) => !used.has(v)) || TRACK_OPTS[0])[0]);
  racesChanged();
});
$('raceShuffle').addEventListener('click', () => {
  const r = opts.races;
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  racesChanged();
});
$('raceAll').addEventListener('click', () => { opts.races = TRACK_OPTS.map(([v]) => v); racesChanged(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('racesPanel').hidden) openRaces(false); });
addEventListener('pointerdown', (e) => { if (!$('racesPanel').hidden && !e.target.closest('#racesPanel, #racesBtn')) openRaces(false); });
renderRaces();
$('optMode').addEventListener('change', (e) => { if (e.target.value === 'custom') { openSettings(false); openRaces(true); } }); // pick the races right away

for (const [id, key, num] of [['optTrack', 'track'], ['optLaps', 'laps', true], ['optDiff', 'difficulty'], ['optSplit', 'split'], ['optItems', 'items'], ['optCatch', 'catchUp'], ['optMode', 'mode'], ['optGhost', 'ghost'], ['optWeather', 'weather']]) {
  $(id).addEventListener('change', (e) => { opts[key] = num ? +e.target.value : e.target.value; store.set('kp_tv_opts', opts); syncMode(); updateStart(); });
}
syncMode();
// Settings popup (mode, weather, ghost, catch-up, sound, 2-player split); the button shows what's not default.
function settingsSummary() {
  const parts = [];
  if (opts.mode === 'trial') parts.push('Time trial');
  else if (opts.mode !== 'single') parts.push(cupName());
  if (opts.weather !== 'day') parts.push($('optWeather').selectedOptions[0].textContent.replace(/ \(.*\)/, ''));
  if (opts.catchUp === 'on') parts.push('Catch-up');
  if (opts.ghost === 'off') parts.push('No ghost');
  if (sfx.muted) parts.push('Muted');
  $('settingsSum').textContent = parts.join(' · ');
}
const openSettings = (open) => { $('settingsPanel').hidden = !open; $('settingsBtn').setAttribute('aria-expanded', String(open)); if (!open) settingsSummary(); };
$('settingsBtn').addEventListener('click', () => openSettings($('settingsPanel').hidden));
$('settingsClose').addEventListener('click', () => openSettings(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('settingsPanel').hidden) openSettings(false); });
addEventListener('pointerdown', (e) => { if (!$('settingsPanel').hidden && !e.target.closest('#settingsPanel, #settingsBtn')) openSettings(false); });
document.querySelectorAll('#settingsPanel select').forEach((el) => el.addEventListener('change', () => setTimeout(settingsSummary)));
settingsSummary();

// ---- settings shared with the room / admin page ----
const OPT_IDS = { mode: 'optMode', track: 'optTrack', laps: 'optLaps', difficulty: 'optDiff', items: 'optItems', weather: 'optWeather', ghost: 'optGhost', catchUp: 'optCatch', split: 'optSplit', sound: 'optSound' };
const currentOpts = () => ({ mode: opts.mode, track: opts.track, laps: opts.laps, difficulty: opts.difficulty, items: opts.items, weather: opts.weather,
  ghost: opts.ghost, catchUp: opts.catchUp, split: opts.split, sound: sfx.muted ? 'off' : 'on', races: opts.races });
let lastSent = '';
function reportOpts(force) {
  const o = currentOpts(), s = JSON.stringify(o);
  if (s !== lastSent || force) { lastSent = s; room.sendOpts(o); }
}
room.addEventListener('hello', () => reportOpts(true));
Object.values(OPT_IDS).forEach((id) => $(id).addEventListener('change', () => setTimeout(reportOpts)));
room.addEventListener('opts', (e) => {
  const o = cleanGameOpts(e.detail);
  for (const [k, v] of Object.entries(o)) {
    if (k === 'sound') { if ((v === 'off') !== sfx.muted) sfx.toggleMute(); $('optSound').value = v; continue; }
    if (k === 'races') { opts.races = v; renderRaces(); continue; }
    opts[k] = v;
    $(OPT_IDS[k]).value = String(v);
  }
  store.set('kp_tv_opts', opts);
  syncMode(); settingsSummary(); updateStart();
  reportOpts(true);
  const msg = game ? 'Race settings changed by the admin. They apply from the next race.' : 'Race settings changed by the admin.';
  $('banner').hidden = false; $('banner').textContent = msg;
  clearTimeout(window.__optT); window.__optT = setTimeout(() => { if ($('banner').textContent === msg) $('banner').hidden = true; }, 6000);
});
$('optSound').addEventListener('change', (e) => { if ((e.target.value === 'off') !== sfx.muted) sfx.toggleMute(); });
function updateStart() {
  const n = room.players.filter((p) => p?.connected).length;
  const b = $('startBtn');
  b.disabled = !models || n === 0 || !!game;
  const what = opts.mode === 'custom' ? `Start Custom Cup · ${opts.races.length} race${opts.races.length > 1 ? 's' : ''}` : CUPS[opts.mode] ? `Start ${CUPS[opts.mode].name}` : opts.mode === 'trial' ? 'Start time trial' : 'Start race';
  b.textContent = !models ? 'Loading…' : n === 0 ? 'Waiting for players…' : `${what} (${n} player${n > 1 ? 's' : ''}${opts.mode === 'trial' || opts.difficulty === 'off' || n === 4 ? '' : ` + ${4 - n} CPU`})`;
}
room.addEventListener('players', updateStart);
$('startBtn').addEventListener('click', startRace);
room.addEventListener('admin', (e) => { if (e.detail === 'start' && !$('startBtn').disabled) startRace(); });
function startRace() {
  if (game || !models) return;
  // Grand Prix: one Game per race; the cup state (which race, points) is passed from race to race.
  const def = opts.mode === 'custom' ? { name: 'Custom Cup', tracks: [...opts.races] } : CUPS[opts.mode];
  const gp = def ? { cup: opts.mode, name: def.name, tracks: def.tracks, index: 0, points: [0, 0, 0, 0] } : null;
  launch(gp);
}
function launch(gp) {
  $('game').hidden = false;
  sfx.ensure(); // the Start click/Enter press allows audio
  const track = gp ? gp.tracks[gp.index] : opts.track;
  game = new Game({
    container: $('game'), room, models, gp,
    onNext: (next) => { game = null; launch(next); },
    options: { track, laps: opts.laps, difficulty: opts.difficulty, stacked: opts.split === 'stacked', renderScale: opts.renderScale || 1, items: opts.items !== 'off', mode: gp ? 'cup' : opts.mode, catchUp: opts.catchUp === 'on', ghost: opts.ghost !== 'off',
      weather: opts.weather === 'random' ? ['day', 'day', 'sunset', 'night', 'rain'][Math.floor(Math.random() * 5)] : opts.weather },
    onExit: () => { game = null; window.__kpGame = null; $('game').hidden = true; updateStart(); },
  });
  window.__kpGame = game; // handy for debugging in the browser console
  updateStart();
}
loadModels().then((m) => { models = m; updateStart(); }).catch((e) => { $('startBtn').textContent = 'Could not load models'; console.error(e); });

buildSlots();
renderPlayers();
await loadConfig();
room.start();
requestAnimationFrame(frame);
