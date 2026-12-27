import '@fontsource-variable/saira/standard.css';
import '@fontsource-variable/saira/standard-italic.css';
// Phone controller.
import { ROOM_CODE_RE, RESERVED_CODES, PLAYER_COLORS, BTN, DEFAULT_NET, NET_CONST , KARTS, cleanKart } from '../shared/config.js';
import { kartPic, kartInfo } from '../shared/kart-pic.js';
import { InputSender } from '../shared/input-sender.js';
import { DirectLink } from './direct.js';
import { wsUrl, checkDailyLimit, backoffMs, limitMessage, store, uuid } from '../shared/net-util.js';
import { Tilt, angleToSteer, screenAngle, deviceUp } from './tilt.js';
import { ITEM_DEFS, ROLL_IDS } from '../game/items.js';
import { KART } from '../game/tuning.js';
import { fmtTime } from '../shared/results.js';
import { TUTORIAL_HTML } from '../shared/tutorial.js';

const $ = (id) => document.getElementById(id);
// Always sideways (see updateRotate): declared first because show() uses it from the start.
let turn = 0;                 // 0, 90 or 270: how far we turn the page
let lastLandscape = 90;       // the last real landscape angle, or which side gravity says is up
let sideVotes = 0;
const show = (id) => { for (const s of ['scrMsg', 'scrJoin', 'scrPad']) $(s).hidden = s !== id; updateRotate(); };

// ---------- persistent state ----------
let myUuid = store.get('kp_uuid', null);
if (!myUuid) { myUuid = uuid(); store.set('kp_uuid', myUuid); }
const profile = store.get('kp_profile', { name: '', color: PLAYER_COLORS[Math.floor(Math.random() * 4)] });
const hadKart = !!profile.kart;
profile.kart = hadKart ? cleanKart(profile.kart) : Object.keys(KARTS)[Math.floor(Math.random() * 6)]; // first time: a random one, so not everybody drives the same
document.documentElement.style.setProperty('--me', profile.color);
const IS_IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// autoCenter: re-centre the tilt automatically whenever the phone is turned to landscape (on by default on iPhone/iPad).
// raceCenter: re-centre during every race countdown, when everyone holds the phone straight (on for everyone).
const settings = Object.assign({ mode: 'tilt', sens: 1, dead: 3, auto: false, vib: true, center: 0, autoCenter: IS_IOS, raceCenter: true }, store.get('kp_settings', {}));
const saveSettings = () => store.set('kp_settings', settings);
const saveProfile = () => store.set('kp_profile', profile);

// ---------- room code from the path ----------
function codeFromPath() {
  const c = location.pathname.replace(/\//g, '').toUpperCase();
  return ROOM_CODE_RE.test(c) && !RESERVED_CODES.has(c) ? c : null;
}
const code = codeFromPath();

function showMessage(text, { codeForm = false, retry = false } = {}) {
  $('msgText').textContent = text;
  $('codeForm').hidden = !codeForm;
  $('msgRetry').hidden = !retry;
  show('scrMsg');
}
$('codeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const c = $('codeInput').value.trim().toUpperCase();
  if (ROOM_CODE_RE.test(c) && !RESERVED_CODES.has(c)) location.href = '/' + c;
  else $('msgText').textContent = 'That is not a valid room code. It has 4 letters, shown on the TV.';
});
$('msgRetry').addEventListener('click', () => location.reload());

// Equal karts (a race setting): every kart drives the same, so don't show bars, abilities or descriptions.
let equal = false;
const showInfo = (el) => { el.innerHTML = equal ? '<p class="ki-equal">All karts drive the same in this room. Pick the one you like best.</p>' : kartInfo(profile.kart); };
function setEqual(on) {
  equal = !!on;
  document.body.classList.toggle('equal-karts', equal);
  for (const id of ['kartsInfo', 'kartsEditInfo']) if ($(id).innerHTML) showInfo($(id));
}

// ---------- kart pickers (painted in the player's colour), with how the chosen kart drives under them ----------
function buildKarts(el, onPick) {
  const info = $(el.id + 'Info');
  showInfo(info);
  el.innerHTML = '';
  for (const [id, k] of Object.entries(KARTS)) {
    const b = document.createElement('button');
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(id === profile.kart));
    b.innerHTML = `${kartPic(id, 'var(--me)')}<b>${k.name}</b><small>${k.desc}</small>`;
    b.addEventListener('click', () => {
      profile.kart = id;
      showInfo(info);
      saveProfile();
      el.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      onPick?.();
    });
    el.appendChild(b);
  }
}

// ---------- no zooming ----------
// iPhones ignore "user-scalable=no", so stop pinch-zoom and double-tap zoom here as well.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = performance.now();
  // A second tap within 350 ms would zoom: cancel it (not in text boxes, so the name stays editable).
  if (now - lastTouchEnd < 350 && !e.target.closest('input, textarea, select')) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

// ---------- colour pickers ----------
// Colours other players already have: colour -> their name. Filled from /api/room (join screen) and the
// room's 'cols' messages (after joining). A taken colour is crossed out and can't be picked.
const taken = new Map();
const COLOR_NAMES = { '#e6402e': 'Red', '#2e7de6': 'Blue', '#f2c12e': 'Yellow', '#36b24a': 'Green', '#a24be0': 'Purple', '#f07e1f': 'Orange', '#1fc4c4': 'Teal', '#e84aa6': 'Pink' };
const colorPickers = []; // [el, onPick, noteEl]
function buildColors(el, onPick, noteEl) {
  if (!colorPickers.some(([e]) => e === el)) colorPickers.push([el, onPick, noteEl]);
  else colorPickers.find(([e]) => e === el)[1] = onPick;
  el.innerHTML = '';
  for (const c of PLAYER_COLORS) {
    const who = taken.get(c);
    const b = document.createElement('button');
    b.style.setProperty('--c', c);
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', who ? `${COLOR_NAMES[c] || c}, taken by ${who}` : COLOR_NAMES[c] || c);
    b.setAttribute('aria-checked', String(c === profile.color));
    b.disabled = !!who;
    if (who) { b.classList.add('taken'); b.innerHTML = `<span class="who">${esc(who)}</span>`; }
    b.addEventListener('click', () => {
      if (taken.has(c)) return;
      profile.color = c;
      document.documentElement.style.setProperty('--me', c); // the kart pictures change colour with it
      saveProfile();
      el.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      if (noteEl) noteEl.textContent = '';
      onPick?.();
    });
    el.appendChild(b);
  }
}
const esc = (t) => String(t).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
/** New list of taken colours: redraw the pickers; if ours was taken, move to the first free one. */
function setTaken(list) {
  taken.clear();
  for (const [c, n] of list) taken.set(c, n);
  let note = '';
  if (taken.has(profile.color)) {
    const was = profile.color;
    const free = PLAYER_COLORS.find((c) => !taken.has(c));
    if (free) {
      profile.color = free; saveProfile();
      document.documentElement.style.setProperty('--me', free); // the kart pictures too
      note = `${COLOR_NAMES[was] || 'That colour'} is taken by ${taken.get(was)}`;
      if (joined) sendProfile();
    }
  }
  for (const [el, onPick, noteEl] of colorPickers) {
    if (!el.isConnected || el.closest('[hidden]')) continue;
    buildColors(el, onPick, noteEl);
    if (noteEl && note) noteEl.textContent = note;
  }
}

// ---------- network ----------
let ws = null;
let mySlot = -1;
let attempt = 0;
let lastRx = 0;
let joined = false;
let net = { ...DEFAULT_NET };
const sender = new InputSender({ net, send: (s) => { if (ws && ws.readyState === 1) ws.send(s); } });

// Straight to the TV when the network allows it; the room stays connected for everything else and as the backup.
let newest = 0; // number of the newest direct update: packets can overtake each other
const link = new DirectLink({
  signal: (d) => { if (ws?.readyState === 1) ws.send(JSON.stringify(['rtc', d])); },
  onMessage: (m) => { if (m[0] === 'b' && m[2] > newest) { newest = m[2]; onMessage(m); } },
  onChange: (up) => {
    newest = 0; sender.rttSmoothed = 0;
    sender.setDirect(up ? (s) => link.send(s) : null);
    clearTimeout(viaT);
    viaT = setTimeout(() => { if (ws?.readyState === 1) ws.send(JSON.stringify(['via', link.up ? 1 : 0, Math.round(sender.rttSmoothed)])); }, 1500);
  },
});
let viaT = 0;

function setConn(ok, text) {
  $('connBox').classList.toggle('ok', ok);
  $('connText').textContent = text;
}

let leftRoom = false; // set by the Leave button: never reconnect after that
function connect() {
  if (leftRoom) return;
  const q = new URLSearchParams({ role: 'phone', uuid: myUuid, name: profile.name, color: profile.color, kart: profile.kart, tut: store.get('kp_tutorial', false) ? '1' : '0' });
  const sock = new WebSocket(wsUrl(`/ws/${code}?${q}`));
  ws = sock;
  let opened = false;
  let fatal = false;
  setConn(false, attempt ? 'Reconnecting…' : 'Connecting…');
  sock.onopen = () => { opened = true; lastRx = performance.now(); };
  sock.onmessage = (ev) => {
    lastRx = performance.now();
    if (ev.data === 'pong') return;
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m[0] === 'err') { fatal = handleError(m[1]); return; }
    if (m[0] === 'b' && link.up) return; // the direct updates are newer
    onMessage(m);
  };
  sock.onclose = async () => {
    if (ws !== sock || fatal || leftRoom) return;
    setConn(false, 'Reconnecting…');
    if (!opened && (await checkDailyLimit())) {
      showMessage(limitMessage(), { retry: true });
      return;
    }
    setTimeout(connect, backoffMs(attempt++));
  };
}

function handleError(err) {
  const texts = {
    room_not_found: 'Room not found, check the code on the TV.',
    room_full: 'This room is full (4 players). Wait for the next game or ask someone to leave.',
    closed: 'The TV closed this room. Scan the new QR code on the TV to join again.',
    room_locked: 'The host has locked this room, so nobody new can join right now.',
    kicked: 'You were removed from this room by the admin. Press Join to play again.',
  };
  if (texts[err]) {
    link.stop();
    raceState = '';
    showMessage(texts[err], { codeForm: err !== 'room_full' && err !== 'room_locked', retry: err === 'room_full' || err === 'room_locked' });
    return true;
  }
  return false; // e.g. 'replaced' — just reconnect
}

function onMessage(m) {
  switch (m[0]) {
    case 'welcome': {
      const w = m[1];
      attempt = 0;
      mySlot = w.slot;
      net = w.settings || { ...DEFAULT_NET };
      setEqual(w.equal);
      sender.setNet(net);
      sender.resetConnection();
      link.tries = 0;
      if (w.tv) link.start(); else link.stop();
      profile.name = w.name; profile.color = w.color; if (w.kart) profile.kart = w.kart;
      applyIdentity();
      setConn(true, 'Connected');
      $('tvBanner').hidden = w.tv;
      setRaceInfo(w.state, null);
      if (!joined) { joined = true; show('scrPad'); }
      break;
    }
    case 'equal': setEqual(m[1]); break;
    case 'net': net = m[1]; sender.setNet(net); break; // changed on the admin page
    case 'tv': $('tvBanner').hidden = !!m[1]; if (m[1] && !link.up) { link.tries = 0; link.start(); } break;
    case 'rtc': link.answer(m[1]); break;
    case 'cols': setTaken(m[1].map((x, i) => (x && i !== mySlot ? x : null)).filter(Boolean)); break;
    case 'prof': profile.name = m[1]; profile.color = m[2]; if (m[3]) profile.kart = m[3]; applyIdentity(); break;
    case 'b': {
      const b = m[1];
      const me = b.p.find((x) => x[0] === mySlot);
      if (me) sender.onAck(me[1], me[2]);
      setPaused(b.st === 'racing' && !!b.pz);
      setEnd(b.st === 'racing' ? b.end : null);
      setRaceInfo(b.st, me);
      $('resetBtn').classList.toggle('urge', !!me?.[12]);
      onBroadcastItems(b.st, me);
      if (sender.rttSmoothed) setConn(true, `${Math.max(1, Math.round(sender.rttSmoothed))} ms${link.up ? ' direct' : ''}`);
      break;
    }
    case 'e': {
      const d = m[1] || {};
      if (d.haptic) vibrate(d.haptic);
      if (d.cd != null) flash(d.cd > 0 ? String(d.cd) : 'GO!');
      // Every race: centre the tilt during the countdown, while the phone is held straight on the grid.
      if (d.cd === 2 && settings.raceCenter && settings.mode === 'tilt') captureCenter({ timeout: 1600, quiet: true });
      if (d.place) flash(d.place === 1 ? 'You won!' : `${ordinal(d.place)} place!`, 2600);
      if (d.pz !== undefined) setPaused(!!d.pz);
      if (d.end !== undefined) setEnd(d.end);
      if (d.tut) showTutorial(d.tut, d.items);
      if (d.res) lastResults = d.res;
      if (d.rst) flash(d.rst === 'no' ? 'Not right now' : d.rst === 'auto' ? 'Stuck: car reset' : 'Car reset', 1100);
      if (d.fin) flash(`Finished ${ordinal(d.fin)}!`, 3500);
      if (d.rec) setTimeout(() => flash(d.rec, 3500), 3600);
      if (d.it !== undefined) { setItem(d.it); itemEventAt = performance.now(); }
      if (d.used) { fireAnim(); if (d.dur) setEffect(d.used, d.dur, d.dur); }
      if (d.hit) { flash(d.hit === 'oil' ? 'Slipping!' : d.hit === 'snowball' ? 'Frozen!' : 'Spun out!', 900); setEffect(d.hit === 'oil' ? 'oil' : d.hit === 'snowball' ? 'frozen' : 'spin', 1.5, 1.5); }
      if (d.blk) flash(d.blk === 'shield' ? 'Shield blocked it!' : 'Star!', 900);
      break;
    }
  }
}

const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
let resultsSince = 0; // when this phone first saw the results (the podium stays up 20 s, see RACE.podiumHold)
let raceState = '';
function onState(state) {
  if (state === raceState) return;
  raceState = state;
  // During a race the bar holds nothing that leads away from driving: Results comes back afterwards.
  $('resultsBtn').hidden = state === 'racing';
  $('resetBtn').hidden = state !== 'racing';
  if (state === 'racing') closeResults();
  else { setPaused(false); setEnd(null); hideTutorial(); }
}
function setRaceInfo(state, me) {
  onState(state);
  const el = $('raceInfo');
  if (state !== 'results') resultsSince = 0;
  else if (!resultsSince) resultsSince = performance.now();
  if (paused) { el.innerHTML = '<b>Paused</b>'; return; }
  if (state === 'racing' && me && me[6]) {
    el.innerHTML = `<b>${ordinal(me[3])}</b> · Lap <b>${me[4]}/${me[6]}</b>`;
  } else if (state === 'racing') {
    el.textContent = 'Racing';
  } else if (state === 'results') {
    const left = Math.ceil(20 - (performance.now() - resultsSince) / 1000);
    el.innerHTML = `${me?.[3] ? `<b>${ordinal(me[3])}</b> · ` : ''}${left > 0 ? `Podium time! Next in ${left} s` : 'Results on the TV. DRIFT = race again, BRAKE = lobby'}`;
  } else {
    el.textContent = 'Waiting for the host';
  }
}

// ---------- paused by the host ----------
let paused = false;
function setPaused(on) {
  if (on === paused) return;
  paused = on;
  $('pausedBox').hidden = !on;
  vibrate(on ? [30, 40, 30] : 30);
}

// ---------- "Race ends in 20" ----------
// The TV sends the real time left (tenths) 3 times a second; in between the phone counts on by itself.
// Both show the same whole number, and it stands still while the race is paused.
let endAt = null, endLeft = null, endSec = null;
function setEnd(tenths) {
  if (tenths == null) { endAt = endLeft = null; return; }
  const left = tenths / 10, guess = endAt == null ? null : (endAt - performance.now()) / 1000;
  endLeft = left;
  // Small differences are network delay: keep our own even count, unless the TV is really elsewhere.
  if (guess == null || paused || Math.abs(guess - left) > 0.35) endAt = performance.now() + left * 1000;
}
function tickEnd() {
  if (paused && endAt != null) endAt = performance.now() + endLeft * 1000;
  const n = endAt == null ? null : Math.max(0, Math.ceil((endAt - performance.now()) / 1000));
  if (n === endSec) return;
  endSec = n;
  const box = $('endBox');
  box.hidden = !n;
  $('steerArea').classList.toggle('ending', !!n);
  if (!n) return;
  box.className = 'end-box' + (n <= 5 ? ' last' : n <= 10 ? ' soon' : '');
  const b = box.querySelector('b');
  b.textContent = n;
  if (n <= 5) { vibrate(25); b.animate?.([{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }], { duration: 350, easing: 'ease-out' }); }
}

// ---------- first race: how DRIFT and ITEM work ----------
// Covers only the steering wheel, never takes a touch, and lights up the real buttons.
let tutT = 0;
function showTutorial(sec, items) {
  $('tut').innerHTML = TUTORIAL_HTML(!!items);
  $('tut').hidden = false;
  $('scrPad').classList.add('teach');
  clearTimeout(tutT);
  tutT = setTimeout(() => {
    hideTutorial();
    store.set('kp_tutorial', true); // seen: never again on this phone
    if (ws?.readyState === 1) ws.send('["tut"]');
  }, sec * 1000);
}
function hideTutorial() { clearTimeout(tutT); $('tut').hidden = true; $('tut').innerHTML = ''; $('scrPad').classList.remove('teach'); }

// ---------- reset car: press and hold ----------
const RESET_HOLD = 800;
let resetT = 0;
{
  const b = $('resetBtn');
  const stop = () => { clearTimeout(resetT); b.classList.remove('holding'); };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch {}
    b.classList.add('holding'); vibrate(10);
    clearTimeout(resetT);
    resetT = setTimeout(() => {
      stop();
      sender.setButtons(buttons | BTN.RESET); // one short press on the wire, like any other button
      sender.setButtons(buttons);
    }, RESET_HOLD);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, stop);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------- results (over the controller, never in a new tab) ----------
let lastResults = null;
$('resultsBtn').addEventListener('click', () => {
  if (raceState === 'racing') return;
  const r = lastResults;
  $('resTitle').textContent = r ? r.track : 'Results';
  $('resList').hidden = !r;
  $('resList').innerHTML = (r?.rows || []).map(([slot, name, color, time, best], i) => `<li class="${slot === mySlot ? 'me' : ''}"><b>${ordinal(i + 1)}</b><i style="background:${esc(color)}"></i><span>${esc(name)}</span>
    <em>${time != null ? fmtTime(time) : 'Not finished'}</em><small>${best != null ? `best lap ${fmtTime(best)}` : ''}</small></li>`).join('');
  $('resAll').hidden = !r;
  showRecords(!r);
  $('scrResults').hidden = false;
});
function showRecords(on) {
  const f = $('resFrame');
  f.hidden = !on;
  if (on) { $('resAll').hidden = true; f.src = '/results'; } else f.removeAttribute('src');
}
$('resAll').addEventListener('click', () => { $('resList').hidden = true; $('resTitle').textContent = 'Results and records'; showRecords(true); });
function closeResults() { $('scrResults').hidden = true; showRecords(false); }
$('closeResults').addEventListener('click', closeResults);
$('scrResults').addEventListener('click', (e) => { if (e.target === $('scrResults')) closeResults(); });

// Leaving the page by accident in the middle of a race (back gesture, reload) asks first.
addEventListener('beforeunload', (e) => { if (raceState === 'racing' && joined && !leftRoom) { e.preventDefault(); e.returnValue = ''; } });

let flashT = 0;
function flash(text, ms = 900) {
  const el = $('flash');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(flashT);
  flashT = setTimeout(() => { el.hidden = true; }, ms);
}

function applyIdentity() {
  document.documentElement.style.setProperty('--me', profile.color);
  $('meName').textContent = profile.name;
  saveProfile();
}

// Liveness: phones get a "pong" every ~2 s or a TV broadcast; if nothing arrives for 6 s, reconnect.
setInterval(() => {
  if (ws && ws.readyState === 1 && performance.now() - lastRx > 6000) { try { ws.close(); } catch {} }
}, 1000);

// ---------- input ----------
let buttons = 0;
const held = new Map(); // pointerId -> button name

function currentMask() {
  let mask = 0;
  for (const b of held.values()) mask |= BTN[b];
  if (settings.auto && !(mask & BTN.BRAKE)) mask |= BTN.ACCEL;
  return mask;
}
function updateButtons() {
  const mask = currentMask();
  if (mask !== buttons) {
    const pressed = mask & ~buttons;
    buttons = mask;
    sender.setButtons(mask);
    if (pressed) vibrate(12);
  }
  document.querySelectorAll('.pbtn').forEach((el) => el.classList.toggle('active', [...held.values()].includes(el.dataset.btn)));
  updateDriftPrediction(mask);
}

// ---------- items on the phone ----------
// The TV decides everything (pickups, rolls, hits). The phone shows what the TV said: instantly via
// one-off events ('it' = item in hand, 'used', 'hit', 'blk'), and every broadcast as a backstop.
let itemNow = '';
let itemEventAt = 0;
let effect = null;          // {id, left, total, at}
const ROLL = ROLL_IDS;
const FX_ICON = { frozen: '❄️', spin: '💫', oil: '🛢️' };
const RING_COLORS = { frozen: '#9fe3ff', star: '#ffd84a', shield: '#58d2ff', mushroom: '#ff9a2e', magnet: '#6fd6ff', spin: '#ff5a5a', oil: '#ff5a5a' };
function setItem(it) {
  it = it || '';
  if (it === itemNow) return;
  itemNow = it;
  const btn = $('itemBtn');
  btn.classList.toggle('off', !it);
  btn.classList.toggle('rolling', it === '?');
  btn.classList.toggle('ready', !!it && it !== '?');
  $('itemIcon').textContent = it && it !== '?' ? ITEM_DEFS[it]?.icon || '?' : '';
  $('itemName').textContent = !it ? 'No item' : it === '?' ? '' : it === 'bomb' ? 'Bomb (+BRAKE = back)' : ITEM_DEFS[it]?.name || it;
  btn.disabled = false; btn.setAttribute('aria-disabled', String(!it || it === '?'));
  btn.setAttribute('aria-label', it && it !== '?' ? `Use ${ITEM_DEFS[it]?.name}` : 'No item');
  if (it && it !== '?') vibrate([15, 25, 15]);
}
function fireAnim() {
  const btn = $('itemBtn');
  btn.classList.remove('fire'); void btn.offsetWidth; btn.classList.add('fire');
  setTimeout(() => btn.classList.remove('fire'), 450);
}
function setEffect(id, left, total) { effect = id ? { id, left, total: total || left, at: performance.now() } : null; }
function onBroadcastItems(state, me) {
  if (state !== 'racing' || !me) { if (state !== 'racing') { setItem(''); setEffect(null); driftShown = 0; } return; }
  // Events are newer than a broadcast that was already on its way, so give them a moment.
  if (performance.now() - itemEventAt > 600 && me[5] !== undefined) setItem(me[5]);
  if (me[7]) setEffect(me[7], me[8] / 10, me[9] / 10); else if (me[7] === '' && performance.now() - itemEventAt > 600) setEffect(null);
  tvDrift = me[10] || 0; tvDriftAt = performance.now();
}
function renderItemUi() {
  const btn = $('itemBtn');
  if (itemNow === '?') $('itemIcon').textContent = ITEM_DEFS[ROLL[Math.floor(performance.now() / 90) % ROLL.length]].icon;
  let p = 0;
  if (effect) {
    const left = effect.left - (performance.now() - effect.at) / 1000;
    if (left <= 0) effect = null; else p = left / effect.total;
  }
  btn.style.setProperty('--p', p.toFixed(3));
  if (effect) btn.style.setProperty('--ring-col', RING_COLORS[effect.id] || '#fff');
  // Seconds left of the running effect, in the corner of the button
  const txt = effect ? `${ITEM_DEFS[effect.id]?.icon || FX_ICON[effect.id] || ''} ${Math.ceil(p * effect.total)}s` : '';
  const el = $('itemTime');
  if (el.textContent !== txt) { el.textContent = txt; el.hidden = !txt; }
}

// ---------- drift direction ----------
// Shown at once from the phone's own steering (same rule the TV uses: drift starts toward the side you
// steer, switches after steering the other way past driftSwitchSteer for driftSwitchHold seconds),
// then corrected by the TV's broadcast (which also tells the mini-turbo colour).
let driftCharge = 0, driftLvl = 0;
let driftShown = 0, driftPressAt = 0, switchHold = 0, lastSwitch = 0, tvDrift = 0, tvDriftAt = 0, lastDriftTick = 0;
function updateDriftPrediction(mask) {
  const down = !!(mask & BTN.DRIFT);
  if (down && !driftPrev) driftPressAt = performance.now();
  if (!down) { driftShown = 0; driftCharge = driftLvl = 0; }
  driftPrev = down;
}
let driftPrev = false;
function tickDrift() {
  const now = performance.now();
  const dt = Math.min(0.1, (now - (lastDriftTick || now)) / 1000);
  lastDriftTick = now;
  if (driftPrev) {
    if (!driftShown && now - driftPressAt < 600 && Math.abs(steerNow) > KART.driftMinSteer) { driftShown = Math.sign(steerNow); lastSwitch = now; driftCharge = driftLvl = 0; }
    if (driftShown) {
      const against = -steerNow * driftShown;
      if (against > KART.driftSwitchSteer) switchHold += dt * (1 + KART.driftSwitchQuick * (against - KART.driftSwitchSteer) / (1 - KART.driftSwitchSteer)); else switchHold = 0;
      if (switchHold >= KART.driftSwitchHold && now - lastSwitch > KART.driftSwitchCooldown * 1000) { driftShown = -driftShown; switchHold = 0; lastSwitch = now; vibrate(10); }
      // Mini-turbo charge, counted here with the TV's formula so the bar and the buzz come at once
      driftCharge += dt * (0.55 + 0.45 * Math.max(0, steerNow * driftShown)) * (now - lastSwitch < 130 ? 0.3 : 1);
      let lvl = 0;
      KART.miniTurbo.forEach((m, i) => { if (driftCharge >= m.at) lvl = i + 1; });
      if (lvl > driftLvl) vibrate(12 + lvl * 8);
      driftLvl = lvl;
      // The TV says we're not drifting (too slow, on grass...) or drifting the other way: trust it.
      if (now - tvDriftAt < 700 && now - lastSwitch > 700) {
        if (!tvDrift && now - driftPressAt > 900) { driftShown = 0; driftCharge = driftLvl = 0; }
        else if (tvDrift && Math.sign(tvDrift) !== driftShown) driftShown = Math.sign(tvDrift);
      }
    }
  }
  const el = $('driftInd');
  el.hidden = !driftShown;
  if (driftShown) {
    // Trust the TV when it is a level off for a while (it may have been slower or faster to start)
    const tvLvl = Math.max(0, Math.abs(tvDrift) - 1);
    if (now - tvDriftAt < 400 && now - driftPressAt > 900 && tvDrift && tvLvl > driftLvl) { driftLvl = tvLvl; driftCharge = Math.max(driftCharge, KART.miniTurbo[tvLvl - 1].at); }
    const lvl = driftLvl, next = KART.miniTurbo[lvl], from = lvl ? KART.miniTurbo[lvl - 1].at : 0;
    el.style.setProperty('--charge', next ? Math.max(0, Math.min(1, (driftCharge - from) / (next.at - from))).toFixed(2) : 1);
    const txt = driftShown > 0 ? 'DRIFT ▶▶' : '◀◀ DRIFT';
    if (el.textContent !== txt) el.textContent = txt;
    el.style.setProperty('--dcol', lvl ? '#' + KART.miniTurbo[lvl - 1].color.toString(16).padStart(6, '0') : '#fff');
  }
}

function bindButton(el, name, allow) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (allow && allow() === false) return;
    try { el.setPointerCapture(e.pointerId); } catch {}
    held.set(e.pointerId, name);
    updateButtons();
  });
  const up = (e) => { if (held.get(e.pointerId) === name) { held.delete(e.pointerId); updateButtons(); } };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
document.querySelectorAll('.pbtn:not(.item)').forEach((el) => bindButton(el, el.dataset.btn));
bindButton($('itemBtn'), 'ITEM', () => {
  // Only an item in hand can be used; otherwise the button is disabled (sends nothing).
  if (!itemNow || itemNow === '?') { vibrate(8); if (!itemNow) { const b = $('itemBtn'); b.classList.remove('nope'); void b.offsetWidth; b.classList.add('nope'); } return false; }
  fireAnim();
  return true;
});

// Steering
const tilt = new Tilt();
let touchSteer = 0;
let touchId = null;
let steerNow = 0;
let tiltNote = '';

const area = $('steerArea');
area.addEventListener('pointerdown', (e) => {
  if (settings.mode !== 'touch' || e.target.closest('button')) return;
  touchId = e.pointerId;
  try { area.setPointerCapture(e.pointerId); } catch {}
  touchMove(e);
});
area.addEventListener('pointermove', (e) => { if (e.pointerId === touchId) touchMove(e); });
const touchEnd = (e) => { if (e.pointerId === touchId) { touchId = null; touchSteer = 0; } };
area.addEventListener('pointerup', touchEnd);
area.addEventListener('pointercancel', touchEnd);
function touchMove(e) {
  // Touch left/right of centre to steer; drag for finer control. Full lock at 35% of the width from centre.
  // When the controller is turned (see "Always sideways"), the area's left-right runs along the screen's height.
  const r = area.getBoundingClientRect();
  let x;
  if (turn === 90) x = (e.clientY - (r.top + r.height / 2)) / (r.height * 0.35);
  else if (turn === 270) x = ((r.top + r.height / 2) - e.clientY) / (r.height * 0.35);
  else x = (e.clientX - (r.left + r.width / 2)) / (r.width * 0.35);
  touchSteer = Math.max(-1, Math.min(1, x));
}

function setMode(mode, note = '') {
  settings.mode = mode;
  saveSettings();
  tiltNote = note;
  area.classList.toggle('touch', mode === 'touch');
  $('calibrateBtn').hidden = mode !== 'tilt';
  document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('tiltNote').hidden = !note;
  $('tiltNote').textContent = note;
  if (mode === 'tilt') tilt.start(); else tilt.stop();
  updateSteerLabel();
}
function updateSteerLabel() {
  $('steerLabel').textContent = settings.mode === 'tilt' ? 'Tilt to steer' : 'Touch left / right to steer';
}

async function enableTilt() {
  const perm = await Tilt.requestPermission(); // must run inside a tap on iOS
  if (perm === 'denied') return setMode('touch', 'Motion access was denied, so touch steering is on. To use tilt on iPhone, close this tab, open the link again and tap "Allow" when asked.');
  if (perm === 'unsupported') return setMode('touch', 'This browser has no motion sensors, so touch steering is on.');
  setMode('tilt');
  scheduleAutoCenter(900); // centre on however the phone is held when the game starts
  // If no sensor data arrives (desktop, or sensors blocked by an insecure http:// page), fall back to touch.
  setTimeout(() => {
    if (settings.mode === 'tilt' && !tilt.alive()) {
      setMode('touch', location.protocol !== 'https:' ? 'Tilt needs a secure (https) page, so touch steering is on.' : 'No motion sensor data, so touch steering is on.');
    }
  }, 2000);
}

// ---------- tilt centring ----------
// "Straight ahead" is only taken once the phone has been held steady for half a second, and is the middle
// of those readings, so a wobble or a phone that is still being turned is never taken as centre.
let centerT = 0;
function captureCenter({ timeout = 3000, quiet = false, onDone } = {}) {
  clearTimeout(centerT);
  if (settings.mode !== 'tilt') return;
  const until = performance.now() + timeout;
  (function attempt() {
    if (settings.mode !== 'tilt') return;
    const c = tilt.steady();
    if (c != null) {
      settings.center = c; saveSettings(); vibrate(25);
      if (!quiet) flash('Tilt centred', 700);
      onDone?.(true);
      return;
    }
    if (performance.now() < until) { centerT = setTimeout(attempt, 100); return; }
    // never steady: keep the old centre rather than guess
    if (!quiet) flash('Hold still to centre', 900);
    onDone?.(false);
  })();
}
function calibrate() { captureCenter({ timeout: 2500 }); }

// Auto-centre when the phone ends up in landscape (after joining, or after turning it).
function isLandscape() { return !matchMedia('(orientation: portrait)').matches; }
function scheduleAutoCenter(delay = 700) {
  clearTimeout(centerT);
  if (!settings.autoCenter || settings.mode !== 'tilt' || !isLandscape()) return;
  tilt.reset(); // the old orientation's readings don't count
  centerT = setTimeout(() => { if (isLandscape()) captureCenter({ timeout: 4000 }); }, delay);
}
addEventListener('orientationchange', () => scheduleAutoCenter());
screen.orientation?.addEventListener?.('change', () => scheduleAutoCenter());
matchMedia('(orientation: portrait)').addEventListener?.('change', () => scheduleAutoCenter());
$('calibrateBtn').addEventListener('click', calibrate);
$('calib2').addEventListener('click', calibrate);

function loop() {
  if (settings.mode === 'tilt') {
    steerNow = tilt.angle == null ? 0 : angleToSteer(tilt.angle, settings.center, settings.sens, settings.dead);
  } else {
    steerNow = touchSteer;
  }
  sender.setSteer(steerNow);
  if (!$('scrPad').hidden) {
    $('wheel').style.transform = `rotate(${steerNow * 90}deg)`;
    renderItemUi();
    tickDrift();
    tickEnd();
  }
}
setInterval(() => { loop(); link.check(); if (joined && ws?.readyState === 1) sender.tick(); }, 20);

// ---------- misc platform helpers ----------
function vibrate(p) {
  if (settings.vib && navigator.vibrate) try { navigator.vibrate(p); } catch {}
}

let wakeLock = null;
let wakeVideo = null;
async function keepAwake() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      return;
    }
  } catch {}
  // Fallback: a tiny muted looping video from a canvas stream keeps some older browsers awake.
  try {
    if (!wakeVideo) {
      const c = document.createElement('canvas'); c.width = c.height = 2;
      const g = c.getContext('2d');
      setInterval(() => { g.fillStyle = Math.random() < 0.5 ? '#000' : '#010101'; g.fillRect(0, 0, 2, 2); }, 1000);
      wakeVideo = document.createElement('video');
      Object.assign(wakeVideo, { muted: true, playsInline: true, loop: true });
      wakeVideo.setAttribute('playsinline', '');
      wakeVideo.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none';
      wakeVideo.srcObject = c.captureStream(1);
      document.body.appendChild(wakeVideo);
    }
    await wakeVideo.play();
  } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && joined) {
    keepAwake();
    if (!ws || ws.readyState > 1) connect();
  }
});

// ---------- always sideways ----------
// iPhones can't lock the screen to landscape (Android can, in full screen). When the phone shows the page
// in portrait while the controller is up (rotation lock on, or turned too far while steering), we turn the
// controller ourselves so it stays sideways, the right way up. Tilt steering uses the turned angle too.
function wantTurn() { return matchMedia('(orientation: portrait)').matches && !$('scrPad').hidden; }
function updateRotate() {
  const scr = screenAngle();
  if (scr === 90 || scr === 270) lastLandscape = scr;
  const t = wantTurn() ? lastLandscape : 0;
  if (t !== turn) {
    turn = t;
    document.documentElement.classList.toggle('turned', turn !== 0);
    document.documentElement.classList.toggle('turn90', turn === 90);
    document.documentElement.classList.toggle('turn270', turn === 270);
  }
  document.documentElement.style.setProperty('--vw', `${innerWidth}px`);
  document.documentElement.style.setProperty('--vh', `${innerHeight}px`);
  $('rotate').hidden = true;
}
tilt.viewAngle = () => (screenAngle() + turn) % 360;
// While turned, if the phone is clearly held the other way round (flipped), turn the other way.
tilt.onRaw = (beta, gamma) => {
  if (!turn) return;
  const up = deviceUp(beta, gamma);
  const side = up.x > 0.75 ? 90 : up.x < -0.75 ? 270 : 0;
  if (side && side !== lastLandscape) {
    if (++sideVotes > 12) { sideVotes = 0; lastLandscape = side; updateRotate(); tilt.reset(); }
  } else sideVotes = 0;
};
matchMedia('(orientation: portrait)').addEventListener?.('change', updateRotate);
addEventListener('resize', updateRotate);
screen.orientation?.addEventListener?.('change', updateRotate);
updateRotate();

// ---------- settings sheet ----------
$('gearBtn').addEventListener('click', () => {
  $('sens').value = settings.sens; $('dead').value = settings.dead;
  $('auto').checked = settings.auto; $('vib').checked = settings.vib; $('autoCenter').checked = settings.autoCenter; $('raceCenter').checked = settings.raceCenter;
  $('nameEdit').value = profile.name;
  $('colorNote2').textContent = '';
  buildColors($('colorsEdit'), sendProfile, $('colorNote2'));
  buildKarts($('kartsEdit'), sendProfile);
  $('scrSettings').hidden = false;
});
// Leave the room: the room frees our place at once; we don't reconnect. Join puts us back in.
$('leaveBtn').addEventListener('click', () => {
  if (!confirm('Leave this room? You can join again with the code on the TV.')) return;
  leftRoom = true; raceState = ''; link.stop();
  try { ws?.send(JSON.stringify(['bye'])); } catch {}
  setTimeout(() => { try { ws?.close(1000, 'left'); } catch {} }, 150);
  $('scrSettings').hidden = true;
  showMessage('You left the room. Join again with the code on the TV.', { codeForm: true });
  $('codeInput').value = code || '';
});
function closeSettings() {
  const n = $('nameEdit').value.trim().slice(0, 12);
  if (n && n !== profile.name) { profile.name = n; sendProfile(); }
  $('scrSettings').hidden = true;
}
$('closeSettings').addEventListener('click', closeSettings);
$('closeSettingsTop').addEventListener('click', closeSettings);
// Tapping the dimmed area around the settings closes them too.
$('scrSettings').addEventListener('click', (e) => { if (e.target === $('scrSettings')) closeSettings(); });
$('sens').addEventListener('input', (e) => { settings.sens = +e.target.value; saveSettings(); });
$('dead').addEventListener('input', (e) => { settings.dead = +e.target.value; saveSettings(); });
$('auto').addEventListener('change', (e) => { settings.auto = e.target.checked; saveSettings(); updateButtons(); });
$('vib').addEventListener('change', (e) => { settings.vib = e.target.checked; saveSettings(); });
$('raceCenter').addEventListener('change', (e) => { settings.raceCenter = e.target.checked; saveSettings(); });
$('autoCenter').addEventListener('change', (e) => { settings.autoCenter = e.target.checked; saveSettings(); if (e.target.checked) scheduleAutoCenter(200); });
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.mode === 'tilt') enableTilt(); else setMode('touch');
}));
function sendProfile() {
  applyIdentity();
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(['p', profile.name, profile.color, profile.kart]));
}

// ---------- start ----------
if (!code) {
  showMessage('Enter the room code shown on the TV.', { codeForm: true });
} else {
  $('joinCode').textContent = code;
  $('nameInput').value = profile.name;
  buildColors($('colors'), null, $('colorNote'));
  buildKarts($('karts'));
  // iPhone Safari can't go full screen; a Home Screen app can. Show how, unless we're already in one.
  $('homeTip').hidden = !(IS_IOS && !navigator.standalone && !matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches);
  show('scrJoin');
  // Ask the room which colours are taken while this screen is open (one small request every 4 s).
  const checkRoom = async () => {
    if ($('scrJoin').hidden || joined) return;
    try {
      const r = await (await fetch(`/api/room?code=${code}&uuid=${encodeURIComponent(myUuid)}`, { cache: 'no-store' })).json();
      $('roomNote').hidden = r.ok && !r.full && !r.locked;
      if (!r.ok && !r.error) $('roomNote').textContent = `Room ${code} isn't open. Check the code on the TV.`;
      else if (r.full) $('roomNote').textContent = 'This room is full (4 players).';
      else if (r.locked) $('roomNote').textContent = 'The host has locked this room, so nobody new can join right now.';
      if (r.ok) { setTaken(r.taken || []); if (equal !== !!r.equal) setEqual(r.equal); }
    } catch { /* offline: the Join button reports problems */ }
    setTimeout(checkRoom, 4000);
  };
  checkRoom();
  // Returning player (e.g. page refresh mid-race): skip the form only if they joined this room before.
  const last = store.get('kp_last_room', null);
  if (last?.code === code && Date.now() - last.at < 3 * 3600 * 1000 && profile.name) {
    $('joinBtn').textContent = `Rejoin as ${profile.name}`;
  }
  $('joinBtn').addEventListener('click', async () => {
    profile.name = ($('nameInput').value.trim() || profile.name || 'Player').slice(0, 12);
    applyIdentity();
    store.set('kp_last_room', { code, at: Date.now() });
    // All of these need a user gesture:
    const fs = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    fs?.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
    keepAwake();
    if (settings.mode === 'tilt') await enableTilt(); else setMode('touch');
    $('joinBtn').disabled = true;
    $('joinBtn').textContent = 'Joining…';
    connect();
  });
}
updateSteerLabel();
