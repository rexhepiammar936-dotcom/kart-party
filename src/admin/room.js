// The page of one room. A WebSocket brings every change of the room straight here; commands go out as POSTs.
import { KARTS, MAX_PLAYERS, PLAYER_COLORS } from '../shared/config.js';
import { TRACK_INFO, CUPS } from '../shared/results.js';
import { GAME_OPTS } from '../shared/game-opts.js';
import { kartPic, kartInfo } from '../shared/kart-pic.js';
import { ITEM_DEFS } from '../game/items.js';
import { RACE } from '../game/tuning.js';
import { $, api, ask, check, clock, esc, plural, problem, put, radio } from './ui.js';
import { netForm, raceForm } from './forms.js';

const ERRORS = {
  gone: 'This room is no longer open.', tv_offline: "The TV of this room isn't connected.", no_players: 'Nobody has joined this room yet.',
  wrong_state: "That isn't possible right now.", no_player: 'That player has already left.', color_taken: 'Another player has that colour.',
};
export const STATES = { lobby: 'In the lobby', racing: 'Racing', results: 'On the podium' };

let v = null, code = null, ws = null, retry = 0, retryT = 0, pending = {}, sendT = 0, hooks = {}, podiumEnds = 0;

export async function command(action, extra = {}) {
  const r = await api('room', { code, action, ...extra });
  if (!r.ok) throw new Error(ERRORS[r.error] || 'That did not work.');
  return r;
}
const run = async (action, extra) => { try { problem(''); return await command(action, extra); } catch (e) { problem(e.message); return null; } };

// ---- live link ----
export function openRoom(c, h) {
  hooks = h;
  if (c === code && ws) return;
  closeRoom();
  code = c; v = null;
  $('rCode').textContent = c; $('rState').textContent = 'Connecting…';
  for (const id of ['rInfo', 'rButtons', 'players', 'rTech']) put($(id), '');
  $('optNote').textContent = $('sayNote').textContent = ''; $('say').value = '';
  net.clear();
  connect();
}
export function closeRoom() { clearTimeout(retryT); clearTimeout(sendT); pending = {}; code = null; const w = ws; ws = null; w?.close(); }

function connect() {
  const mine = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/admin/api/live?code=${code}`);
  mine.onmessage = (e) => {
    if (mine !== ws || e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m[0] === 'room') { retry = 0; v = m[1]; if (v.resultsAge != null) podiumEnds = performance.now() + (RACE.podiumHold + 1) * 1000 - v.resultsAge; problem(''); render(); hooks.onView?.(v); }
    else if (m[0] === 'err') { const c = code; closeRoom(); hooks.onGone?.(c); }
  };
  mine.onclose = () => {
    if (mine !== ws) return;
    ws = null;
    if (++retry > 1) problem('Lost the live link to this room. Trying again…');
    retryT = setTimeout(() => { if (code && !ws) connect(); }, Math.min(15000, 1000 * retry));
  };
}
setInterval(() => { if (ws?.readyState === 1) ws.send('ping'); }, 25000); // answered without waking the room, free
setInterval(() => { if (v?.state === 'results') renderButtons(); }, 500);

// ---- drawing ----
function render() {
  $('rState').textContent = v.live?.paused ? 'Paused' : STATES[v.state];
  const w = v.race, live = v.live;
  put($('rInfo'), !v.tvConnected ? '<b class="warn">The TV is disconnected.</b> The room waits for 10 minutes.'
    : v.state === 'lobby' ? nextRace(options())
      : [w && esc(TRACK_INFO[w.track].name), w?.races && `race ${w.race} of ${w.races} in the ${esc(w.cup)}`, w && w.weather !== 'day' && GAME_OPTS.weather.values[w.weather].toLowerCase(),
        live?.t > 0 && `<b class="clock">${clock(live.t)}</b>`, live?.end != null && `ends in ${Math.ceil(live.end / 10)} s`].filter(Boolean).join(', '));
  $('rLock').setAttribute('aria-checked', v.locked);
  renderButtons(); renderPlayers();
  form.update(options());
  net.update(v.net);
  put($('rTech'), `Open since ${new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, ${v.msgsPerSec.toFixed(1)} messages per second${links()}`);
}

/** How the phones reach the TV: straight, or through the room. */
function links() {
  const on = v.players.filter((p) => p.connected), d = on.filter((p) => p.direct), ms = d.map((p) => p.ms).filter(Boolean);
  if (!on.length) return '';
  const delay = d.length === on.length ? (ms.length ? Math.round(ms.reduce((a, b) => a + b) / ms.length) : null) : v.latencyMs;
  return `, ${d.length === on.length ? 'all phones connected directly' : d.length ? `${d.length} of ${on.length} phones connected directly` : 'phones connected through the internet'}${delay != null ? `, delay ${delay} ms` : ''}`;
}

const options = () => ({ ...v.gameOpts, ...pending });
function nextRace(o) {
  const cup = CUPS[o.mode];
  const what = o.mode === 'custom' ? `Custom cup with ${plural(o.races?.length || 1, 'race')}` : cup ? `${cup.name} with ${plural(cup.tracks.length, 'race')}` : `${TRACK_INFO[o.track || 'meadow'].name}${o.mode === 'trial' ? ' time trial' : ''}`;
  return `Next: ${esc(what)}, ${plural(o.laps || 3, 'lap')}`;
}

function renderButtons() {
  if (!v) return;
  const n = v.players.filter((p) => p.connected).length, off = !v.tvConnected;
  const b = (cmd, label, cls = '', dis = off) => `<button type="button" data-cmd="${cmd}" class="${cls}" ${dis ? 'disabled' : ''}>${label}</button>`;
  let html = '';
  if (v.state === 'lobby') html = b('start', n || off ? 'Start race' : 'Waiting for players', 'go', off || !n);
  else if (v.state === 'racing') html = b(v.live?.paused ? 'resume' : 'pause', v.live?.paused ? 'Resume' : 'Pause', 'go') + b('restart', 'Restart race') + b('lobby', 'End race');
  else {
    const left = Math.ceil((podiumEnds - performance.now()) / 1000), wait = left > 0 && left < 60, more = v.race?.races && v.race.race < v.race.races;
    html = b('again', more ? 'Next race' : 'Race again', 'go', off || wait) + b('lobby', 'Return to lobby', '', off || wait) + (wait ? `<span>The podium stays for ${left} s</span>` : '');
  }
  put($('rButtons'), html);
}

function renderPlayers() {
  const racing = v.state === 'racing';
  put($('players'), Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const p = v.players.find((x) => x.slot === i), l = p && v.live?.p.find((x) => x.slot === i);
    if (!p) return `<div class="player empty"><b>${i + 1}</b><span>${v.locked ? 'Room is locked' : 'Open place'}</span></div>`;
    const status = !p.connected ? '<span class="warn">Phone disconnected</span>'
      : racing && l?.pos ? `<b>${l.pos}${['st', 'nd', 'rd'][l.pos - 1] || 'th'}</b>, lap ${l.lap} of ${v.race?.laps ?? '?'}${l.item && ITEM_DEFS[l.item] ? `, ${ITEM_DEFS[l.item].icon}` : ''}`
        : KARTS[p.kart].name;
    return `<div class="player" style="--pc:${p.color}">${kartPic(p.kart, p.color)}<h3>${esc(p.name)}</h3><p>${status}</p>
      <div class="btns"><button type="button" class="plain" data-edit="${i}">Edit</button>${racing && p.connected ? `<button type="button" class="plain" data-reset="${i}">Reset kart</button>` : ''}<button type="button" class="plain red" data-kick="${i}">Remove</button></div></div>`;
  }).join(''));
}

// ---- commands ----
$('rButtons').addEventListener('click', async (e) => {
  const cmd = e.target.closest('[data-cmd]')?.dataset.cmd;
  if (!cmd) return;
  if (cmd === 'restart' && !(await ask('Restart this race?', 'Everyone goes back to the starting grid.', 'Restart race'))) return;
  if (cmd === 'lobby' && v.state === 'racing' && !(await ask('End this race?', v.race?.races ? 'Everyone returns to the lobby. The cup ends and its points are lost.' : 'Everyone returns to the lobby. This race is not saved.', 'End race'))) return;
  run(cmd);
});
$('rLock').addEventListener('click', () => run('lock', { on: !v?.locked }));
$('rClose').addEventListener('click', async () => {
  if (await ask(`Close room ${code}?`, 'Everyone in it is disconnected. The TV opens a new room with a new code.', 'Close room')) run('close');
});
$('sayForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('say').value.trim();
  if (!text) return;
  if (await run('say', { text })) { $('say').value = ''; $('sayNote').textContent = 'Shown for 10 seconds'; setTimeout(() => { $('sayNote').textContent = ''; }, 4000); }
});
$('players').addEventListener('click', async (e) => {
  const d = e.target.closest('button')?.dataset;
  if (!d) return;
  if (d.reset) run('reset', { slot: +d.reset });
  if (d.edit) edit(+d.edit);
  if (d.kick) {
    const p = v.players.find((x) => x.slot === +d.kick);
    if (p && await ask(`Remove ${p.name}?`, v.locked ? "The room is locked, so they can't join again until you unlock it." : 'They can join again if they want. Lock the room to prevent that.', 'Remove player')) run('kick', { slot: p.slot });
  }
});

// Race settings are sent as soon as something is chosen; quick changes go together.
const form = raceForm($('roomOpts'), (c) => {
  Object.assign(pending, c);
  $('optNote').textContent = 'Saving…';
  clearTimeout(sendT);
  sendT = setTimeout(async () => {
    const sent = { ...pending }, room = code;
    try {
      const r = await command('opts', { opts: sent });
      if (room !== code) return;
      for (const k in sent) if (pending[k] === sent[k]) delete pending[k];
      v.gameOpts = { ...v.gameOpts, ...sent };
      $('optNote').textContent = !r.tv ? "Saved, but the TV isn't connected" : v.state === 'lobby' ? 'Saved' : 'Saved, used from the next race';
    } catch (e) { if (room === code) { pending = {}; $('optNote').textContent = `Not saved. ${e.message}`; render(); } }
  }, 350);
});
const net = netForm($('roomNet'), 'Use for this room', (n) => command('net', { net: n }));

// ---- edit a player ----
let editing = -1, pick = {};
function edit(slot) {
  const p = v.players.find((x) => x.slot === slot);
  if (!p) return;
  editing = slot; pick = { color: p.color, kart: p.kart };
  $('eName').value = p.name;
  const taken = new Map(v.players.filter((x) => x.slot !== slot).map((x) => [x.color, x.name])), colors = [...new Set([...PLAYER_COLORS, p.color])];
  $('eColors').innerHTML = colors.map((c, i) => radio('color', c, false, '').replace('<button', `<button style="--c:${c}" aria-label="Colour ${i + 1}${taken.has(c) ? `, taken by ${esc(taken.get(c))}` : ''}" ${taken.has(c) ? 'disabled' : ''}`)).join('');
  $('eKarts').innerHTML = Object.entries(KARTS).map(([id, k]) => radio('kart', id, false, `${kartPic(id, 'var(--c)')}<span>${k.name}</span>`)).join('');
  $('eNote').textContent = v.state === 'lobby' ? '' : 'The race on the TV shows these changes from the next race.';
  showPick();
  $('edit').showModal();
}
function showPick() { for (const g in pick) check($('edit'), g, pick[g]); $('edit').style.setProperty('--c', pick.color); $('eInfo').innerHTML = kartInfo(pick.kart); }
$('edit').addEventListener('click', (e) => { const b = e.target.closest('[data-g]'); if (b) { pick[b.dataset.g] = b.dataset.v; showPick(); } });
$('eCancel').addEventListener('click', () => $('edit').close());
$('edit').querySelector('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await command('player', { slot: editing, name: $('eName').value, ...pick }); $('edit').close(); } catch (err) { $('eNote').textContent = err.message; }
});
