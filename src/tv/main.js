// TV page, Phase 1: lobby with room code + QR, live input debug bars, budget overlay.
import qrcode from 'qrcode-generator';
import { RoomClient } from './room-client.js';
import { MAX_PLAYERS, BTN, worstCaseRate, projectedHours } from '../shared/config.js';

const $ = (id) => document.getElementById(id);
const room = new RoomClient();
let publicUrl = location.origin;
let debugOn = true;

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
    s.name.textContent = p ? p.name : `Player ${i + 1}`;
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
    `worst case 4 phones: ${worst} msg/s → ${projectedHours(worst).toFixed(1)} h/day`;
}

// ---- wiring ----
room.addEventListener('code', (e) => renderCode(e.detail));
room.addEventListener('status', (e) => { $('conn').textContent = e.detail.text; $('conn').className = 'conn ' + (e.detail.ok ? 'ok' : 'bad'); });
room.addEventListener('players', renderPlayers);
room.addEventListener('banner', (e) => { $('banner').hidden = !e.detail; $('banner').textContent = e.detail || ''; });
room.addEventListener('buttons', (e) => {
  // Haptic test: pressing Item on the phone makes it buzz (round trip through TV and relay).
  if (e.detail.changed & BTN.ITEM && e.detail.buttons & BTN.ITEM) room.event(e.detail.slot, { haptic: [30, 40, 30] });
});

$('netTest').addEventListener('click', () => {
  const on = room.state !== 'racing';
  room.setState(on ? 'racing' : 'lobby');
  $('netTest').textContent = on ? 'Stop network test' : 'Start network test';
  $('netTest').classList.toggle('on', on);
});
addEventListener('keydown', (e) => { if (e.key === 'd' || e.key === 'D') debugOn = !debugOn; });

buildSlots();
renderPlayers();
await loadConfig();
room.start();
requestAnimationFrame(frame);
