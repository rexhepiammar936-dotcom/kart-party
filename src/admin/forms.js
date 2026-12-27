// The race settings and the connection settings, used for one room and for new rooms.
import { GAME_OPTS } from '../shared/game-opts.js';
import { CUPS, DEFAULT_RACES } from '../shared/results.js';
import { SAFE_RANGES, projectedHours, worstCaseRate, clampNet } from '../shared/config.js';
import { createRaceEditor } from '../shared/race-list.js';
import { check, esc, fmt, put, radio, trackMap } from './ui.js';

export const DEFAULTS = { mode: 'single', track: 'meadow', laps: 3, difficulty: 'normal', items: 'on', weather: 'day', ghost: 'on', grace: 20, catchUp: 'off', equal: 'off', direct: 'on', sound: 'on', split: 'side', quality: 'auto', races: DEFAULT_RACES };
const TRACK_NAMES = GAME_OPTS.track.values;
let n = 0;

/** onChange(changes) runs on every choice. Returns {update(opts)}. */
export function raceForm(el, onChange) {
  const uid = 'f' + ++n;
  const seg = (k, label = GAME_OPTS[k].label) => `<div class="field"><span id="${uid}${k}">${label}</span><div class="seg" role="radiogroup" aria-labelledby="${uid}${k}">${
    Object.entries(GAME_OPTS[k].values).map(([v, t]) => radio(k, v, false, esc(t))).join('')}</div></div>`;
  const sw = (k, label, hint) => `<button type="button" class="switch" role="switch" data-s="${k}" aria-checked="false"><i></i><span>${label}<small>${hint}</small></span></button>`;
  el.className = 'race-form';
  el.innerHTML = `${seg('mode', 'Race type')}
    <div class="field" data-part="track"><span id="${uid}track">Track</span><div class="tracks" role="radiogroup" aria-labelledby="${uid}track">${
      Object.entries(TRACK_NAMES).map(([v, t]) => radio('track', v, false, `${trackMap(v)}<span>${esc(t)}</span>`, 'tile')).join('')}</div></div>
    <div class="field" data-part="cup"><span>Races in this cup</span><ol class="tracks cup"></ol></div>
    <div class="field" data-part="custom"><span>Races in this cup</span><div class="races-editor"></div></div>
    <div class="cols">${seg('laps', 'Laps')}${seg('difficulty', 'CPU racers')}${seg('weather')}${seg('grace', 'Time left once somebody has finished')}</div>
    <div class="switches">${sw('items', 'Power-ups', 'Item boxes and coins')}${sw('ghost', 'Ghost car', 'Drives the record lap')}${sw('catchUp', 'Catch-up', 'Helps players far behind')}${sw('equal', 'Equal karts', 'No abilities')}${sw('sound', 'Sound', 'On the TV')}${sw('direct', 'Direct connection', 'Phones talk straight to the TV if they can')}</div>
    <div class="cols">${seg('split', 'Screen with 2 players')}${seg('quality', 'Graphics')}</div>`;
  let cur = { ...DEFAULTS };
  const change = (c) => { update({ ...cur, ...c }); onChange(c); };
  const ed = createRaceEditor(el.querySelector('.races-editor'), Object.entries(TRACK_NAMES), (races) => { cur.races = [...races]; onChange({ races: [...races] }); });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]'), s = e.target.closest('[data-s]');
    if (b && b.getAttribute('aria-checked') !== 'true') change({ [b.dataset.g]: GAME_OPTS[b.dataset.g].number ? +b.dataset.v : b.dataset.v });
    if (s) change({ [s.dataset.s]: cur[s.dataset.s] === 'on' ? 'off' : 'on' });
  });
  function update(o) {
    cur = { ...DEFAULTS, ...o };
    for (const k of ['mode', 'track', 'laps', 'difficulty', 'weather', 'grace', 'split', 'quality']) check(el, k, cur[k]);
    el.querySelectorAll('[data-s]').forEach((b) => b.setAttribute('aria-checked', cur[b.dataset.s] === 'on'));
    const cup = CUPS[cur.mode], part = (p, on) => { el.querySelector(`[data-part=${p}]`).hidden = !on; };
    part('track', !cup && cur.mode !== 'custom'); part('cup', !!cup); part('custom', cur.mode === 'custom');
    if (cup) put(el.querySelector('.cup'), cup.tracks.map((t) => `<li class="tile">${trackMap(t)}<span>${esc(TRACK_NAMES[t])}</span></li>`).join(''));
    if (String(ed.races) !== String(cur.races)) ed.set(cur.races);
  }
  update(cur);
  return { update };
}

/** onSave(net) must return a promise. Returns {update(net)}; it leaves the fields alone while they are being edited. */
export function netForm(el, button, onSave) {
  const f = (k, label, hint, step = 1) => `<label class="field">${label}<input name="${k}" type="number" inputmode="decimal" min="${SAFE_RANGES[k][0]}" max="${SAFE_RANGES[k][1]}" step="${step}" required /><small>${hint}</small></label>`;
  el.innerHTML = `<form class="net"><div class="cols">
    ${f('steerHz', 'Steering updates per second', 'From 0.5 to 50. Higher feels smoother but uses up the free daily limit faster.', 'any')}
    ${f('steerThreshold', 'Smallest steering change to send', 'From 1 to 8, out of 64 steps. Lower is more precise.')}
    ${f('tvHz', 'TV updates to the phones per second', 'From 1 to 5. Position, lap and item on the phones.')}</div>
    <p class="est"></p><div class="btns"><button class="go">${button}</button><span role="status"></span></div></form>`;
  const form = el.firstElementChild, note = form.querySelector('[role=status]');
  const read = () => ({ steerHz: +form.steerHz.value, steerThreshold: +form.steerThreshold.value, tvHz: +form.tvHz.value });
  const est = () => { const h = projectedHours(worstCaseRate(clampNet(read()))); put(form.querySelector('.est'), `With 4 players this allows about <b>${fmt(h, 1)} hours</b> of racing a day on the free plan${h < 10 ? ', less than the 10 hours the game aims for' : ''}.`); };
  let dirty = false;
  form.addEventListener('input', () => { dirty = true; note.textContent = ''; est(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    note.textContent = 'Saving…';
    try { await onSave(clampNet(read())); dirty = false; note.textContent = 'Saved'; } catch (err) { note.textContent = err.message; }
  });
  return { update(net, force) { if (dirty && !force) return; dirty = false; for (const k in SAFE_RANGES) form[k].value = net[k]; est(); }, clear() { dirty = false; note.textContent = ''; } };
}
