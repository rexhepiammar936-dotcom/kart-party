// Phone controller.
import { ROOM_CODE_RE, RESERVED_CODES, PLAYER_COLORS, BTN, DEFAULT_NET, NET_CONST } from '../shared/config.js';
import { InputSender } from '../shared/input-sender.js';
import { wsUrl, checkDailyLimit, backoffMs, limitMessage, store, uuid } from '../shared/net-util.js';
import { Tilt, angleToSteer } from './tilt.js';

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of ['scrMsg', 'scrJoin', 'scrPad']) $(s).hidden = s !== id; updateRotate(); };

// ---------- persistent state ----------
let myUuid = store.get('kp_uuid', null);
if (!myUuid) { myUuid = uuid(); store.set('kp_uuid', myUuid); }
const profile = store.get('kp_profile', { name: '', color: PLAYER_COLORS[Math.floor(Math.random() * 4)] });
const IS_IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// autoCenter: re-centre the tilt automatically whenever the phone is turned to landscape (on by default on iPhone/iPad).
const settings = Object.assign({ mode: 'tilt', sens: 1, dead: 3, auto: false, vib: true, center: 0, autoCenter: IS_IOS }, store.get('kp_settings', {}));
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

// ---------- colour pickers ----------
function buildColors(el, onPick) {
  el.innerHTML = '';
  for (const c of PLAYER_COLORS) {
    const b = document.createElement('button');
    b.style.background = c;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', c);
    b.setAttribute('aria-checked', String(c === profile.color));
    b.addEventListener('click', () => {
      profile.color = c;
      saveProfile();
      el.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      onPick?.();
    });
    el.appendChild(b);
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

function setConn(ok, text) {
  $('connBox').classList.toggle('ok', ok);
  $('connText').textContent = text;
}

function connect() {
  const q = new URLSearchParams({ role: 'phone', uuid: myUuid, name: profile.name, color: profile.color });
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
    onMessage(m);
  };
  sock.onclose = async () => {
    if (ws !== sock || fatal) return;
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
  };
  if (texts[err]) {
    showMessage(texts[err], { codeForm: err !== 'room_full', retry: err === 'room_full' });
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
      sender.setNet(net);
      sender.resetConnection();
      profile.name = w.name; profile.color = w.color;
      applyIdentity();
      setConn(true, 'Connected');
      $('tvBanner').hidden = w.tv;
      setRaceInfo(w.state, null);
      if (!joined) { joined = true; show('scrPad'); }
      break;
    }
    case 'tv': $('tvBanner').hidden = !!m[1]; break;
    case 'prof': profile.name = m[1]; profile.color = m[2]; applyIdentity(); break;
    case 'b': {
      const b = m[1];
      const me = b.p.find((x) => x[0] === mySlot);
      if (me) sender.onAck(me[1], me[2]);
      setRaceInfo(b.st, me);
      if (sender.rttSmoothed) setConn(true, `${Math.round(sender.rttSmoothed)} ms`);
      break;
    }
    case 'e': {
      const d = m[1] || {};
      if (d.haptic) vibrate(d.haptic);
      if (d.cd != null) flash(d.cd > 0 ? String(d.cd) : 'GO!');
      if (d.fin) flash(`Finished ${ordinal(d.fin)}!`, 3500);
      break;
    }
  }
}

const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
function setRaceInfo(state, me) {
  const el = $('raceInfo');
  if (state === 'racing' && me && me[6]) {
    el.innerHTML = `<b>${ordinal(me[3])}</b> · Lap <b>${me[4]}/${me[6]}</b>`;
  } else if (state === 'racing') {
    el.textContent = 'Racing';
  } else if (state === 'results') {
    el.innerHTML = `${me?.[3] ? `<b>${ordinal(me[3])}</b> · ` : ''}Results on the TV. DRIFT = rematch, BRAKE = lobby`;
  } else {
    el.textContent = 'In the lobby, waiting for the host…';
  }
}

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
  $('pauseBtn').classList.toggle('active', [...held.values()].includes('PAUSE'));
}

function bindButton(el, name) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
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
document.querySelectorAll('.pbtn').forEach((el) => bindButton(el, el.dataset.btn));
bindButton($('pauseBtn'), 'PAUSE');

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
  const r = area.getBoundingClientRect();
  const x = (e.clientX - (r.left + r.width / 2)) / (r.width * 0.35);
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

function calibrate() {
  if (tilt.angle != null) { settings.center = tilt.angle; saveSettings(); vibrate(25); }
}

// Auto-centre: when the phone ends up in landscape (after joining, or after turning it), take the way
// it is being held as "straight ahead". Waits briefly so the sensor reading for the new orientation settles.
let autoCenterT = 0;
function isLandscape() { return !matchMedia('(orientation: portrait)').matches; }
function scheduleAutoCenter(delay = 700) {
  clearTimeout(autoCenterT);
  if (!settings.autoCenter || settings.mode !== 'tilt' || !isLandscape()) return;
  tilt.angle = null; // restart the smoothing so the old orientation's reading doesn't leak in
  autoCenterT = setTimeout(function attempt(tries = 0) {
    if (!isLandscape() || settings.mode !== 'tilt') return;
    if (tilt.angle == null) { if (tries < 10) autoCenterT = setTimeout(() => attempt(tries + 1), 200); return; }
    settings.center = tilt.angle;
    saveSettings();
    flash('Tilt centred', 700);
  }, delay);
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
  if (!$('scrPad').hidden) $('wheel').style.transform = `rotate(${steerNow * 90}deg)`;
}
setInterval(() => { loop(); if (joined && ws?.readyState === 1) sender.tick(); }, 20);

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

function updateRotate() {
  const portrait = matchMedia('(orientation: portrait)').matches;
  $('rotate').hidden = !(portrait && !$('scrPad').hidden);
}
matchMedia('(orientation: portrait)').addEventListener?.('change', updateRotate);
addEventListener('resize', updateRotate);

// ---------- settings sheet ----------
$('gearBtn').addEventListener('click', () => {
  $('sens').value = settings.sens; $('dead').value = settings.dead;
  $('auto').checked = settings.auto; $('vib').checked = settings.vib; $('autoCenter').checked = settings.autoCenter;
  $('nameEdit').value = profile.name;
  buildColors($('colorsEdit'), sendProfile);
  $('scrSettings').hidden = false;
});
$('closeSettings').addEventListener('click', () => {
  const n = $('nameEdit').value.trim().slice(0, 12);
  if (n && n !== profile.name) { profile.name = n; sendProfile(); }
  $('scrSettings').hidden = true;
});
$('sens').addEventListener('input', (e) => { settings.sens = +e.target.value; saveSettings(); });
$('dead').addEventListener('input', (e) => { settings.dead = +e.target.value; saveSettings(); });
$('auto').addEventListener('change', (e) => { settings.auto = e.target.checked; saveSettings(); updateButtons(); });
$('vib').addEventListener('change', (e) => { settings.vib = e.target.checked; saveSettings(); });
$('autoCenter').addEventListener('change', (e) => { settings.autoCenter = e.target.checked; saveSettings(); if (e.target.checked) scheduleAutoCenter(200); });
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.mode === 'tilt') enableTilt(); else setMode('touch');
}));
function sendProfile() {
  applyIdentity();
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(['p', profile.name, profile.color]));
}

// ---------- start ----------
if (!code) {
  showMessage('Enter the room code shown on the TV.', { codeForm: true });
} else {
  $('joinCode').textContent = code;
  $('nameInput').value = profile.name;
  buildColors($('colors'));
  show('scrJoin');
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
