import '@fontsource-variable/saira/standard.css';
import '@fontsource-variable/saira/standard-italic.css';
// TV page: lobby (room code + QR, live input bars, budget overlay) and the race.
import qrcode from 'qrcode-generator';
import { RoomClient } from './room-client.js';
import { MAX_PLAYERS, BTN, worstCaseRate, projectedHours, KARTS } from '../shared/config.js';
import { kartPic } from '../shared/kart-pic.js';
import { store } from '../shared/net-util.js';
import { loadModels } from '../game/models.js';
import { Game, sfx } from '../game/game.js';
import { TRACKS } from '../game/track.js';
import { Garage } from './garage.js';
import { CUPS, TRACK_INFO, cleanRaces, DEFAULT_RACES } from '../shared/results.js';
import { createRaceEditor, racesLabel } from '../shared/race-list.js';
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
  $('joinUrl').replaceChildren(...url.replace(/^https?:\/\//, '').split(/(?<=[./])/).flatMap((s) => [s, document.createElement('wbr')])); // a long address breaks after a dot, not inside a word
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  // Smaller second code: the public results page.
  const res = `${publicUrl}/results`;
  const rq = qrcode(0, 'M');
  rq.addData(res);
  rq.make();
  $('resQr').innerHTML = rq.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  $('resUrl').textContent = res.replace(/^https?:\/\//, '');
}

// ---- the garage behind it all ----
let garage = null;
try {
  garage = new Garage({ holder: $('garage'), onLayout: (bays) => bays.forEach((b, i) => { // name plates under the karts
    const st = slotEls[i]?.root.style;
    if (st) { st.left = `${b.x}px`; st.top = `${b.y}px`; st.width = `${b.w * 0.9}px`; }
  }) });
  garage.steer = (i) => (room.players[i]?.connected ? room.steerValue(i) : 0);
  garage.buttons = (i) => room.buttons(i);
} catch (e) { console.error(e); }
/** Draws the lobby's garage, or if this computer can't, leaves the plain lobby with pictures of the karts. */
function showGarage() {
  const box = (sel) => document.querySelector(sel).getBoundingClientRect();
  try {
    if (!garage) throw new Error('no garage');
    const free = () => { const tall = innerWidth < innerHeight * 1.2; garage.setFree({ l: tall ? 0 : box('.join').right, r: innerWidth, t: tall ? box('.join').bottom : 0, b: box('.racebar').top - slotEls[0].root.offsetHeight - 14 }); };
    if (!garage.watch) { garage.watch = new ResizeObserver(free); for (const s of ['.join', '.racebar', '#app']) garage.watch.observe(document.querySelector(s)); }
    garage.asked = opts.quality; garage.start(opts.quality); free(); garage.setTrack(TRACKS[opts.track]);
    document.body.classList.add('has-garage');
  } catch (e) { console.error(e); garage = null; document.body.classList.remove('has-garage'); }
}

// ---- slots ----
const BTN_NAMES = [['ACCEL', 'Gas'], ['BRAKE', 'Brake'], ['DRIFT', 'Drift'], ['ITEM', 'Item']];
const slotEls = [];
function buildSlots() {
  const wrap = $('slots');
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const el = document.createElement('div');
    el.className = 'slot empty';
    el.innerHTML = `<div class="slot-head"><div class="swatch"></div><div class="pname">Open</div><div class="pstate">Waiting…</div></div>
      <div class="steer"><div class="mid"></div><div class="raw"></div><div class="smooth"></div></div>
      <div class="btns">${BTN_NAMES.map(([k, n]) => `<span data-b="${k}">${n}</span>`).join('')}</div>
      <div class="meta">&nbsp;</div><div class="slot-kart"></div>`;
    wrap.appendChild(el);
    slotEls.push({
      root: el, swatch: el.querySelector('.swatch'), name: el.querySelector('.pname'), pic: el.querySelector('.slot-kart'), state: el.querySelector('.pstate'),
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
    s.name.textContent = p ? p.name : 'Open';
    s.name.title = p ? KARTS[p.kart]?.name : '';
    const pic = p ? `${p.kart}|${p.color}` : '';
    if (s.pic._k !== pic) { s.pic._k = pic; s.pic.innerHTML = p ? kartPic(p.kart, p.color) : ''; }
    s.swatch.style.background = p ? p.color : '#444';
    s.root.style.setProperty('--pc', p ? p.color : 'transparent');
    s.state.textContent = !p ? (room.locked ? 'Room is locked' : 'Scan to join') : p.connected ? 'Ready' : 'Phone disconnected';
    s.state.className = 'pstate ' + (!p ? '' : p.connected ? 'ok' : 'bad');
  });
  garage?.sync(room.players);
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
    if (debugOn) s.meta.textContent = `seq ${inp.seq}  ·  ${room.playerRate(i, now).toFixed(1)} msg/s  ·  last ${inp.recvAt ? ((now - inp.recvAt) / 1000).toFixed(1) + 's ago' : '—'}`;
  });
  renderDebug();
  requestAnimationFrame(frame);
}

function renderDebug() {
  const el = $('debug');
  el.classList.toggle('hidden', !debugOn);
  $('slots').classList.toggle('debug-on', debugOn); // the per-player line on the cards shows only with D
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
    room.players.map((p, i) => (p ? `\nP${i + 1} ${p.name.replace(/[&<>]/g, '')}: seq ${p.input.seq}, ${room.playerRate(i).toFixed(1)} msg/s, last ${p.input.recvAt ? ((performance.now() - p.input.recvAt) / 1000).toFixed(1) + 's ago' : '—'}` : '')).join('') +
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
const opts = Object.assign({ mode: 'single', track: 'meadow', laps: 3, difficulty: 'normal', split: 'side', items: 'on', catchUp: 'off', ghost: 'on', weather: 'day', quality: 'auto', grace: 20, equal: 'off', direct: 'on' }, store.get('kp_tv_opts', {}));
$('optMode').value = opts.mode;
opts.races = cleanRaces(opts.races) || [...DEFAULT_RACES];
const cupName = () => (opts.mode === 'custom' ? 'Custom Cup' : CUPS[opts.mode]?.name);
const syncMode = () => {
  const custom = opts.mode === 'custom';
  $('optTrack').disabled = !!CUPS[opts.mode];
  $('optTrack').closest('label').hidden = custom; // the race list replaces the track picker
  $('racesBox').hidden = !custom;
  if (!custom) openRaces(false);
};
$('optTrack').value = opts.track; $('optLaps').value = opts.laps; $('optDiff').value = opts.difficulty; $('optSplit').value = opts.split;
$('optItems').value = opts.items; $('optCatch').value = opts.catchUp; $('optEqual').value = opts.equal; $('optGhost').value = opts.ghost; $('optWeather').value = opts.weather; $('optQuality').value = opts.quality; $('optSound').value = sfx.muted ? 'off' : 'on';
// ---- custom cup: race list (how many, which tracks, in what order) ----
const TRACK_OPTS = [...$('optTrack').options].map((o) => [o.value, o.textContent]);
const racesEd = createRaceEditor($('racesEditor'), TRACK_OPTS, (r) => { opts.races = [...r]; racesChanged(); });
function renderRaces() {
  racesEd.set(opts.races);
  $('racesCount').textContent = $('racesSum').textContent = racesLabel(opts.races.length);
  // The race order, shown in the race card (long lists are cut short).
  const name = (t) => TRACK_OPTS.find(([v]) => v === t)?.[1].replace(/ \(.*\)/, '') || t;
  const show = opts.races.length > 3 ? opts.races.slice(0, 2) : opts.races;
  $('racesPreview').textContent = show.map(name).join(', ') + (show.length < opts.races.length ? ` and ${opts.races.length - show.length} more` : '');
}
function racesChanged() { store.set('kp_tv_opts', opts); renderRaces(); settingsSummary(); updateStart(); setTimeout(reportOpts); }
function openRaces(open) { $('racesPanel').hidden = !open; $('racesBtn').setAttribute('aria-expanded', String(open)); }
$('racesBtn').addEventListener('click', () => openRaces($('racesPanel').hidden));
$('racesClose').addEventListener('click', () => openRaces(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('racesPanel').hidden) openRaces(false); });
addEventListener('pointerdown', (e) => { if (!$('racesPanel').hidden && !e.target.closest('#racesPanel, #racesBtn')) openRaces(false); });
renderRaces();
$('optMode').addEventListener('change', (e) => { if (e.target.value === 'custom') { openSettings(false); openRaces(true); } }); // pick the races right away

for (const [id, key, num] of [['optTrack', 'track'], ['optLaps', 'laps', true], ['optDiff', 'difficulty'], ['optSplit', 'split'], ['optItems', 'items'], ['optCatch', 'catchUp'], ['optEqual', 'equal'], ['optMode', 'mode'], ['optGhost', 'ghost'], ['optWeather', 'weather'], ['optQuality', 'quality']]) {
  $(id).addEventListener('change', (e) => { opts[key] = num ? +e.target.value : e.target.value; store.set('kp_tv_opts', opts); syncMode(); updateStart(); });
}
syncMode();
// Settings popup (mode, weather, ghost, catch-up, sound, 2-player split); the button shows what's not default.
function settingsSummary() {
  const parts = [];
  if (opts.mode === 'trial') parts.push('Time trial');
  else if (opts.mode !== 'single') parts.push(cupName());
  if (opts.items === 'off') parts.push('No items');
  if (opts.weather !== 'day') parts.push($('optWeather').selectedOptions[0].textContent.replace(/ \(.*\)/, ''));
  if (opts.equal === 'on') parts.push('Equal karts');
  if (opts.catchUp === 'on') parts.push('Catch-up');
  if (opts.ghost === 'off') parts.push('No ghost');
  if (sfx.muted) parts.push('Muted');
  if (opts.quality !== 'auto') parts.push(`${opts.quality === 'low' ? 'Low' : 'High'} graphics`);
  $('settingsSum').textContent = parts.join(', ') || 'Mode, weather, sound';
  $('settingsBtn').title = parts.join(', ');
}
const openSettings = (open) => { $('settingsPanel').hidden = !open; $('settingsBtn').setAttribute('aria-expanded', String(open)); if (!open) settingsSummary(); };
$('settingsBtn').addEventListener('click', () => openSettings($('settingsPanel').hidden));
$('settingsClose').addEventListener('click', () => openSettings(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('settingsPanel').hidden) openSettings(false); });
addEventListener('pointerdown', (e) => { if (!$('settingsPanel').hidden && !e.target.closest('#settingsPanel, #settingsBtn')) openSettings(false); });
document.querySelectorAll('#settingsPanel select').forEach((el) => el.addEventListener('change', () => setTimeout(settingsSummary)));
settingsSummary();

// ---- settings shared with the room / admin page ----
const OPT_IDS = { mode: 'optMode', track: 'optTrack', laps: 'optLaps', difficulty: 'optDiff', items: 'optItems', weather: 'optWeather', ghost: 'optGhost', catchUp: 'optCatch', equal: 'optEqual', split: 'optSplit', sound: 'optSound', quality: 'optQuality' };
const currentOpts = () => ({ mode: opts.mode, track: opts.track, laps: opts.laps, difficulty: opts.difficulty, items: opts.items, weather: opts.weather,
  ghost: opts.ghost, catchUp: opts.catchUp, equal: opts.equal, split: opts.split, quality: opts.quality, grace: opts.grace, direct: opts.direct, sound: sfx.muted ? 'off' : 'on', races: opts.races });
let lastSent = '';
function reportOpts(force) {
  if (room.direct.on !== (opts.direct !== 'off')) room.direct.enable(opts.direct !== 'off');
  const o = currentOpts(), s = JSON.stringify(o);
  if (s !== lastSent || force) { lastSent = s; room.sendOpts(o); }
}
room.addEventListener('hello', () => reportOpts(true));
Object.values(OPT_IDS).forEach((id) => $(id).addEventListener('change', () => setTimeout(reportOpts)));
/** A calm message at the top of the TV for a while (problems use the red banner directly). */
let noticeT = 0;
function notice(text, ms, big = false) {
  const b = $('notice');
  b.textContent = text; b.hidden = false; b.classList.toggle('big', big);
  clearTimeout(noticeT);
  noticeT = setTimeout(() => { b.hidden = true; }, ms);
}
room.addEventListener('opts', (e) => {
  const o = cleanGameOpts(e.detail.opts);
  for (const [k, v] of Object.entries(o)) {
    if (k === 'sound') { if ((v === 'off') !== sfx.muted) sfx.toggleMute(); $('optSound').value = v; continue; }
    if (k === 'races') { opts.races = v; renderRaces(); continue; }
    opts[k] = v;
    if (OPT_IDS[k]) $(OPT_IDS[k]).value = String(v);
  }
  store.set('kp_tv_opts', opts);
  syncMode(); settingsSummary(); updateStart();
  reportOpts(true);
  const msg = game ? 'Race settings changed by the admin. They apply from the next race.' : 'Race settings changed by the admin.';
  if (!e.detail.quiet) notice(msg, 6000);
});
$('optSound').addEventListener('change', (e) => { if ((e.target.value === 'off') !== sfx.muted) sfx.toggleMute(); });
function updateStart() {
  garage?.setTrack(TRACKS[opts.track]);
  if (garage?.on && garage.asked !== opts.quality) showGarage(); // graphics setting changed
  const n = room.players.filter((p) => p?.connected).length;
  const b = $('startBtn');
  b.disabled = !models || n === 0 || !!game;
  const cup = opts.mode === 'custom' ? { name: 'Custom Cup', n: opts.races.length } : CUPS[opts.mode] ? { name: CUPS[opts.mode].name, n: CUPS[opts.mode].tracks.length } : null;
  const what = cup ? `Start ${cup.name}` : opts.mode === 'trial' ? 'Start time trial' : 'Start race';
  const cpus = opts.mode === 'trial' || opts.difficulty === 'off' || n === 4 ? '' : ` and ${4 - n} CPU racer${4 - n > 1 ? 's' : ''}`;
  const sub = !models ? '' : n === 0 ? '' : [cup && racesLabel(cup.n), `${n} player${n > 1 ? 's' : ''}${cpus}`].filter(Boolean).join(', ');
  b.innerHTML = `<span>${!models ? 'Loading…' : n === 0 ? 'Waiting for players…' : what}</span>${sub ? `<small>${sub}</small>` : ''}`;
}
room.addEventListener('players', updateStart);
$('startBtn').addEventListener('click', startRace);
room.addEventListener('admin', ({ detail: { cmd, arg } }) => { // race control from the admin page
  if (cmd === 'say') { if (arg) notice(arg, 10000, true); }
  else if (cmd === 'start') { if (!$('startBtn').disabled) startRace(); }
  else game?.adminCommand(cmd, arg);
});
function startRace() {
  if (game || launching || !models) return;
  // Grand Prix: one Game per race; the cup state (which race, points) is passed from race to race.
  const def = opts.mode === 'custom' ? { name: 'Custom Cup', tracks: [...opts.races] } : CUPS[opts.mode];
  const gp = def ? { cup: opts.mode, name: def.name, tracks: def.tracks, index: 0, points: [0, 0, 0, 0] } : null;
  launch(gp);
}
let launching = false;
function launch(gp) {
  if (launching) return;
  launching = true;
  $('game').hidden = false;
  garage?.stop();
  sfx.ensure(); // the Start click/Enter press allows audio
  const track = gp ? gp.tracks[gp.index] : opts.track;
  // Building a track takes a moment: show its name first, then build once that is on screen.
  const load = document.createElement('div');
  load.className = 'loading';
  load.innerHTML = `<div><b></b><span>Preparing the track</span><i></i></div>`;
  load.querySelector('b').textContent = TRACK_INFO[track]?.name || track;
  $('game').append(load);
  updateStart();
  const build = () => {
    launching = false;
    load.remove();
    try {
      game = new Game({
        container: $('game'), room, models, gp,
        onNext: (next) => { game = null; launch(next); },
        options: { track, laps: opts.laps, difficulty: opts.difficulty, stacked: opts.split === 'stacked', renderScale: opts.renderScale || 1, items: opts.items !== 'off', mode: gp ? 'cup' : opts.mode, catchUp: opts.catchUp === 'on', equal: opts.equal === 'on', ghost: opts.ghost !== 'off', quality: opts.quality, grace: opts.grace,
          onSound: () => { $('optSound').value = sfx.muted ? 'off' : 'on'; settingsSummary(); reportOpts(); },
          weather: opts.weather === 'random' ? ['day', 'day', 'sunset', 'night', 'rain'][Math.floor(Math.random() * 5)] : opts.weather },
        onExit: () => { game = null; window.__kpGame = null; $('game').hidden = true; updateStart(); showGarage(); },
      });
      window.__kpGame = game; // handy for debugging in the browser console
    } catch (e) {
      // e.g. no WebGL: go back to the lobby and say so instead of a black screen
      console.error(e);
      game = null; $('game').innerHTML = ''; $('game').hidden = true; room.setState('lobby'); showGarage();
      alert('The race could not start on this computer. Check that hardware acceleration is on in the browser settings.');
    }
    updateStart();
  };
  // Two frames so the name is really painted; the timer covers a hidden tab, where frames don't run.
  let done = false; const go = () => { if (!done) { done = true; build(); } };
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(go, 30)));
  setTimeout(go, 600);
}
loadModels().then((m) => { models = m; updateStart(); if (garage) { garage.models = m; garage.sync(room.players); } }).catch((e) => { $('startBtn').textContent = 'Could not load models'; console.error(e); });

buildSlots();
await Promise.race([Promise.all(['900 20px', 'italic 900 20px'].map((f) => document.fonts.load(`${f} "Saira Variable"`))), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
showGarage();
renderPlayers();
await loadConfig();
room.start();
requestAnimationFrame(frame);
