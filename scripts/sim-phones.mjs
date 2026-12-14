#!/usr/bin/env node
// Simulated phones (and optionally a simulated TV) for automated testing.
//
//   node scripts/sim-phones.mjs --test                         functional tests (needs a running server)
//   node scripts/sim-phones.mjs --budget --minutes 5           4-player budget measurement with a simulated TV
//   node scripts/sim-phones.mjs --budget --noise 0.5          worst case: steering changes on every sample
//   node scripts/sim-phones.mjs --join ABCD --phones 4         drive a real TV's room with 4 fake phones
//
//   --url https://kart-party.you.workers.dev   (default http://localhost:8787)
//
// Phones use the exact same InputSender as the real controller, so message rates are realistic.
import WebSocket from 'ws';
import { InputSender } from '../src/shared/input-sender.js';
import { DEFAULT_NET, BTN, ROOM_ALPHABET, projectedHours, NET_CONST } from '../src/shared/config.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i < 0 ? def : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const BASE = String(opt('url', 'http://localhost:8787')).replace(/\/+$/, '');
const WS_BASE = BASE.replace(/^http/, 'ws');
const NOISE = Number(opt('noise', 0.03)); // --noise 0.5 = extremely jittery steering (worst-case stress)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randCode = () => Array.from({ length: 4 }, () => ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)]).join('');
const randId = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);

// ---------------- simulated TV ----------------
class SimTV {
  constructor(code, token = randId() + randId()) {
    this.code = code; this.token = token;
    this.msgs = []; this.players = []; this.inputs = new Map(); this.state = 'lobby';
    this.sent = 0; this.cnt = []; this.lastBroadcast = 0; this.net = DEFAULT_NET;
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`${WS_BASE}/ws/${this.code}?role=tv&token=${this.token}`);
      this.ws.on('message', (d) => this.onMsg(String(d)));
      this.ws.on('error', reject);
      this.helloP = new Promise((r) => (this.onHello = r));
      this.ws.on('open', () => resolve(this.helloP));
    });
  }
  onMsg(s) {
    if (s === 'pong') return;
    const m = JSON.parse(s);
    this.msgs.push(m);
    if (m[0] === 'hello') { this.net = m[1].settings || DEFAULT_NET; this.onHello(m[1]); }
    if (m[0] === 'err') this.onHello?.({ err: m[1] });
    if (m[0] === 'i') {
      const [, slot, seq] = m;
      const prev = this.inputs.get(slot);
      if (!prev || seq > prev.seq) this.inputs.set(slot, { seq, at: performance.now(), steer: m[3], buttons: m[4] });
    }
    if (m[0] === 'join') this.inputs.delete(m[1]);
    if (m[0] === 'cnt') this.cnt.push([performance.now(), m[1]]);
  }
  send(a) { this.ws.send(JSON.stringify(a)); this.sent++; }
  setState(s) { this.state = s; this.send(['s', s]); }
  startBroadcast() {
    this.timer = setInterval(() => {
      const hz = this.state === 'racing' ? this.net.tvHz : NET_CONST.lobbyTvHz;
      const now = performance.now();
      if (now - this.lastBroadcast < 1000 / hz - 5) return;
      this.lastBroadcast = now;
      const p = [...this.inputs.entries()].map(([slot, v]) => [slot, v.seq, Math.round(now - v.at), slot + 1, 1, '', 3]);
      this.send(['b', { st: this.state, p }]);
    }, 20);
  }
  waitFor(pred, ms = 3000) {
    const start = Date.now();
    return new Promise((resolve, reject) => {
      const t = setInterval(() => {
        const m = this.msgs.find(pred);
        if (m) { clearInterval(t); resolve(m); }
        else if (Date.now() - start > ms) { clearInterval(t); reject(new Error('timeout waiting for TV message')); }
      }, 10);
    });
  }
  close() { clearInterval(this.timer); try { this.ws.close(); } catch {} }
}

// ---------------- simulated phone ----------------
class SimPhone {
  constructor(code, name, { uuid = randId(), silent = false } = {}) {
    this.code = code; this.name = name; this.uuid = uuid; this.silent = silent;
    this.msgs = []; this.welcome = null; this.err = null;
    this.t0 = performance.now(); this.phase = Math.random() * 10;
  }
  open() {
    return new Promise((resolve) => {
      const q = new URLSearchParams({ role: 'phone', uuid: this.uuid, name: this.name, color: '#36b24a' });
      this.ws = new WebSocket(`${WS_BASE}/ws/${this.code}?${q}`);
      this.ws.on('message', (d) => {
        const s = String(d);
        if (s === 'pong') return;
        const m = JSON.parse(s);
        this.msgs.push(m);
        if (m[0] === 'welcome') { this.welcome = m[1]; this.sender?.setNet(m[1].settings); resolve(m); }
        if (m[0] === 'err') { this.err = m[1]; resolve(m); }
        if (m[0] === 'b') { const me = m[1].p.find((x) => x[0] === this.welcome?.slot); if (me) this.sender?.onAck(me[1], me[2]); }
      });
      this.ws.on('error', () => resolve(['err', 'socket']));
      this.ws.on('close', () => { this.closed = true; resolve(['err', 'closed']); });
    });
  }
  startDriving() {
    this.sender = new InputSender({ net: this.welcome?.settings || DEFAULT_NET, send: (s) => { if (this.ws.readyState === 1) this.ws.send(s); } });
    let nextDrift = 2000 + Math.random() * 3000, driftUntil = 0, nextItem = 8000 + Math.random() * 6000, itemUntil = 0, nextBrake = 15000 + Math.random() * 10000, brakeUntil = 0;
    this.timer = setInterval(() => {
      if (this.silent) return;
      const t = performance.now() - this.t0;
      // Realistic tilt: slow corner-to-corner steering + hand wobble + sensor noise.
      const corner = 0.7 * Math.sin((t / 1000) * 0.9 + this.phase) * Math.sin((t / 1000) * 0.23 + this.phase * 2);
      const wobble = 0.05 * Math.sin((t / 1000) * 7.3 + this.phase);
      const noise = (Math.random() - 0.5) * NOISE;
      this.sender.setSteer(corner + wobble + noise);
      let b = BTN.ACCEL;
      if (t > nextDrift) { driftUntil = t + 800 + Math.random() * 1400; nextDrift = t + 3000 + Math.random() * 4000; }
      if (t > nextItem) { itemUntil = t + 150; nextItem = t + 8000 + Math.random() * 8000; }
      if (t > nextBrake) { brakeUntil = t + 600; nextBrake = t + 15000 + Math.random() * 15000; }
      if (t < driftUntil) b |= BTN.DRIFT;
      if (t < itemUntil) b |= BTN.ITEM;
      if (t < brakeUntil) { b |= BTN.BRAKE; b &= ~BTN.ACCEL; }
      this.sender.setButtons(b);
      this.sender.tick();
    }, 20);
  }
  close() { clearInterval(this.timer); try { this.ws.close(); } catch {} }
  kill() { clearInterval(this.timer); try { this.ws.terminate(); } catch {} }
}

// ---------------- functional tests ----------------
let failures = 0;
function check(cond, label) { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) failures++; }

async function runTests() {
  const code = randCode();
  const tv = new SimTV(code);
  const hello = await tv.open();
  check(hello && !hello.err && hello.resumed === false, `TV creates room ${code}`);
  tv.startBroadcast();

  const nf = new SimPhone(randCode(), 'Ghost');
  const nfm = await nf.open();
  check(nfm[0] === 'err' && nfm[1] === 'room_not_found', 'unknown room -> room_not_found');

  const phones = ['Ana', 'Bojan', 'Cvete', 'Dimitar'].map((n) => new SimPhone(code, n));
  for (const p of phones) await p.open();
  check(phones.every((p) => p.welcome), '4 phones join');
  check(new Set(phones.map((p) => p.welcome.slot)).size === 4, 'each phone gets its own slot');
  await tv.waitFor((m) => m[0] === 'join' && m[2] === 'Dimitar');
  check(tv.msgs.filter((m) => m[0] === 'join').length === 4, 'TV sees 4 joins with names');

  const fifth = new SimPhone(code, 'Extra');
  const f = await fifth.open();
  check(f[0] === 'err' && f[1] === 'room_full', '5th phone -> room_full');

  phones.forEach((p) => p.startDriving());
  await sleep(2500);
  check([0, 1, 2, 3].every((s) => tv.inputs.get(s)?.seq > 0), 'TV receives input from all 4 phones');
  const b = phones[0].msgs.find((m) => m[0] === 'b');
  check(!!b && Array.isArray(b[1].p), 'phones receive the TV broadcast');
  check(phones[0].sender.rttSmoothed > 0, `phone measures round-trip latency via broadcast acks (${phones[0].sender.rttSmoothed.toFixed(1)} ms)`);

  // stale / duplicate input ignored: replay an old seq directly
  const s0 = tv.inputs.get(phones[0].welcome.slot).seq;
  phones[0].ws.send(JSON.stringify(['i', 1, 32, 0]));
  await sleep(300);
  check(tv.inputs.get(phones[0].welcome.slot).seq >= s0, 'old sequence numbers are ignored by the TV');

  // ---- lobby: leaving frees the slot for someone else ----
  {
    const leaver = phones[1];
    const slot = leaver.welcome.slot;
    leaver.close();
    const lv = await tv.waitFor((m) => m[0] === 'leave' && m[1] === slot);
    check(lv[3] === true, 'in the lobby, a player who leaves gives up their slot');
    const newcomer = new SimPhone(code, 'Newcomer');
    await newcomer.open();
    check(newcomer.welcome?.slot === slot && newcomer.welcome.reconnect === false, 'a new person can join in the freed slot');
    newcomer.close();
    await tv.waitFor((m) => m[0] === 'leave' && m[1] === slot && m !== lv);
    const back = new SimPhone(code, 'Bojan', { uuid: leaver.uuid });
    await back.open();
    phones[1] = back; back.startDriving();
    tv.msgs.length = 0;
  }

  // ---- during a race the slot is kept for the same player ----
  tv.setState('racing');
  await sleep(200);
  // disconnect + reconnect with same uuid
  const victim = phones[1];
  const slot = victim.welcome.slot;
  victim.close();
  const lv2 = await tv.waitFor((m) => m[0] === 'leave' && m[1] === slot);
  check(lv2[3] === false, 'during a race, a player who leaves keeps their slot');
  const intruder = new SimPhone(code, 'Intruder');
  const im = await intruder.open();
  check(im[0] === 'welcome' ? im[1].slot !== slot : true, 'a new person cannot take a slot reserved mid-race');
  intruder.close();
  const back = new SimPhone(code, 'Bojan', { uuid: victim.uuid });
  await back.open();
  check(back.welcome?.slot === slot && back.welcome.reconnect === true, 'reconnect with same UUID takes back the same slot');
  await tv.waitFor((m) => m[0] === 'join' && m[1] === slot && m[4] === true);
  check(true, 'TV told the join is a reconnect');
  phones[1] = back; back.startDriving();

  // "refresh": new socket with same uuid while old still open -> old replaced
  const refresh = new SimPhone(code, 'Ana', { uuid: phones[0].uuid });
  await refresh.open();
  await sleep(300);
  check(refresh.welcome?.slot === phones[0].welcome.slot && phones[0].closed, 'page refresh replaces the old socket, same slot');
  phones[0].timer && clearInterval(phones[0].timer);
  phones[0] = refresh; refresh.startDriving();

  // silent phone (network died without a close) is detected as stale
  phones[2].silent = true;
  const sSlot = phones[2].welcome.slot;
  const t0 = Date.now();
  await tv.waitFor((m) => m[0] === 'leave' && m[1] === sSlot && m[2] === 'stale', 12000).then(
    () => check(true, `silent phone detected as stale after ${((Date.now() - t0) / 1000).toFixed(1)} s`),
    () => check(false, 'silent phone detected as stale'));
  phones[2].kill();
  tv.msgs.length = 0;
  tv.setState('lobby');
  await tv.waitFor((m) => m[0] === 'leave' && m[1] === sSlot && m[3] === true).then(
    () => check(true, 'back in the lobby, slots of players who left during the race are freed'),
    () => check(false, 'back in the lobby, slots of players who left during the race are freed'));

  // profile change
  phones[3].ws.send(JSON.stringify(['p', 'Dime<script>', '#a24be0']));
  const prof = await tv.waitFor((m) => m[0] === 'prof');
  check(prof[2] === 'Dimescript' && prof[3] === '#a24be0', 'name/colour change reaches TV (and is sanitised)');

  // targeted event to one phone
  tv.send(['e', phones[3].welcome.slot, { haptic: [20] }]);
  await sleep(300);
  check(phones[3].msgs.some((m) => m[0] === 'e' && m[1].haptic) && !phones[1].msgs.some((m) => m[0] === 'e'), 'TV event reaches only the targeted phone');

  // code collision
  const thief = new SimTV(code);
  const th = await thief.open().catch((e) => ({ err: String(e) }));
  check(th.err === 'code_taken', 'second TV with the same code but other token -> code_taken');
  thief.close();

  // TV refresh -> resumes room with players
  tv.close();
  await sleep(500);
  check(phones[1].msgs.some((m) => m[0] === 'tv' && m[1] === false), 'phones told when the TV disconnects');
  const tv2 = new SimTV(code, tv.token);
  const h2 = await tv2.open();
  check(h2.resumed === true && h2.players.filter((p) => p?.connected).length >= 2, 'TV refresh resumes the same room with its players');
  await sleep(300);
  check(phones[1].msgs.filter((m) => m[0] === 'tv' && m[1] === true).length >= 1, 'phones told when the TV is back');

  // TV closes room
  tv2.send(['close']);
  await sleep(500);
  check(phones[1].err === 'closed', 'closing the room tells phones');
  const after = new SimPhone(code, 'Late');
  const am = await after.open();
  check(am[1] === 'room_not_found', 'closed room no longer exists');

  [...phones, back, refresh, fifth, nf, after].forEach((p) => p.close());
  tv2.close();
  console.log(failures ? `\n${failures} FAILED` : '\nAll tests passed');
  process.exit(failures ? 1 : 0);
}

// ---------------- budget measurement ----------------
async function runBudget() {
  const minutes = Number(opt('minutes', 5));
  const code = randCode();
  const tv = new SimTV(code);
  await tv.open();
  tv.startBroadcast();
  const phones = ['P1', 'P2', 'P3', 'P4'].map((n) => new SimPhone(code, n));
  for (const p of phones) await p.open();
  phones.forEach((p) => p.startDriving());
  await sleep(1000);
  tv.setState('racing');
  const startCnt = tv.cnt.length ? tv.cnt[tv.cnt.length - 1] : null;
  const t0 = performance.now();
  console.log(`Room ${code}: 4 simulated phones + simulated TV racing for ${minutes} min (settings ${JSON.stringify(tv.net)})`);
  const rows = [];
  while (performance.now() - t0 < minutes * 60000) {
    await sleep(30000);
    const c = tv.cnt[tv.cnt.length - 1];
    const s = startCnt || tv.cnt[0];
    const rate = (c[1] - s[1]) / ((c[0] - s[0]) / 1000);
    const per = phones.map((p) => p.sender.counter);
    const line = `${((performance.now() - t0) / 60000).toFixed(1)} min: room ${rate.toFixed(2)} msg/s → ${projectedHours(rate).toFixed(1)} h/day | phone avg ${(per.reduce((a, x) => a + x.msgs, 0) / 4 / ((performance.now() - t0 + 1000) / 1000)).toFixed(2)} msg/s | rtt ${phones[0].sender.rttSmoothed.toFixed(1)} ms`;
    console.log(line); rows.push(line);
  }
  const c = tv.cnt[tv.cnt.length - 1];
  const s = startCnt || tv.cnt[0];
  const secs = (c[0] - s[0]) / 1000;
  const total = c[1] - s[1];
  const rate = total / secs;
  const per = phones.map((p) => p.sender.counter);
  console.log('\nRESULT');
  console.log(`duration ${secs.toFixed(0)} s, room incoming messages ${total}, rate ${rate.toFixed(2)} msg/s`);
  console.log(`  of which TV broadcasts ≈ ${(tv.net.tvHz).toFixed(1)}/s, phones ≈ ${((rate - tv.net.tvHz) / 4).toFixed(2)}/s each`);
  console.log(`  phone breakdown (sum of 4): steer ${per.reduce((a, x) => a + x.steer, 0)}, buttons ${per.reduce((a, x) => a + x.buttons, 0)}, pings ${per.reduce((a, x) => a + x.pings, 0)}`);
  console.log(`projected hours/day of 4-player racing: ${projectedHours(rate).toFixed(2)}  (target >= 10)`);
  console.log(`avg round trip phone→relay→TV→relay→phone: ${(phones.reduce((a, p) => a + p.sender.rttSmoothed, 0) / 4).toFixed(1)} ms`);
  tv.setState('results');
  await sleep(500);
  tv.send(['close']);
  await sleep(500);
  phones.forEach((p) => p.close()); tv.close();
  process.exit(projectedHours(rate) >= 10 ? 0 : 1);
}

// ---------------- join a real TV ----------------
async function runJoin() {
  const code = String(opt('join')).toUpperCase();
  const n = Number(opt('phones', 4));
  const minutes = Number(opt('minutes', 60));
  const names = String(opt('names', '') || '').split(',').filter(Boolean); // --names Ana,Leon,... (optional)
  const phones = Array.from({ length: n }, (_, i) => new SimPhone(code, names[i] || `Bot ${i + 1}`, { uuid: `sim-bot-${code}-${i}` }));
  for (const p of phones) {
    const m = await p.open();
    console.log(p.name, m[0] === 'welcome' ? `joined slot ${m[1].slot}` : `error ${m[1]}`);
  }
  phones.filter((p) => p.welcome).forEach((p) => p.startDriving());
  console.log(`Driving for ${minutes} min. Ctrl+C to stop.`);
  await sleep(minutes * 60000);
  phones.forEach((p) => p.close());
  process.exit(0);
}

if (opt('test')) runTests().catch((e) => { console.error(e); process.exit(1); });
else if (opt('budget')) runBudget().catch((e) => { console.error(e); process.exit(1); });
else if (opt('join')) runJoin().catch((e) => { console.error(e); process.exit(1); });
else console.log('Usage: --test | --budget [--minutes 5] | --join CODE [--phones 4]   [--url http://localhost:8787]');
