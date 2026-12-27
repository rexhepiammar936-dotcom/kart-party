// Room Durable Object: a relay plus a registry of who is in the room. It never simulates the game.
// Uses the WebSocket Hibernation API (ctx.acceptWebSocket) so an idle room costs nothing.
import { DurableObject } from 'cloudflare:workers';
import { MAX_PLAYERS, NET_CONST, PLAYER_COLORS, BTN, clampNet, cleanKart } from '../src/shared/config.js';
import { checkResults, checkCup } from '../src/shared/results.js';
import { checkGhost } from '../src/shared/ghost.js';
import { cleanSignal } from '../src/shared/direct.js';
import { cleanGameOpts } from '../src/shared/game-opts.js';
import { TV_COMMANDS, cleanRaceInfo } from '../src/shared/admin-commands.js';

const ALL_BUTTONS = BTN.ACCEL | BTN.BRAKE | BTN.DRIFT | BTN.ITEM | BTN.PAUSE | BTN.RESET;

const TV_GRACE_MS = 10 * 60 * 1000;   // keep the room this long after the TV disconnects
const STATS_FLUSH_MS = 60 * 1000;     // one summary to Stats per minute, plus on close
const COUNT_TO_TV_MS = 2000;          // send the TV the exact incoming-message counter this often (outgoing = free)

function cleanName(s) {
  const t = String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
  return t || 'Player';
}
function cleanColor(c, slot) {
  return /^#[0-9a-fA-F]{6}$/.test(String(c)) ? String(c).toLowerCase() : PLAYER_COLORS[slot % PLAYER_COLORS.length];
}

// Each player in a room gets a different colour: a taken colour is swapped for the first free one.
function uniqueColor(players, slot, wanted) {
  const taken = new Set(players.map((p, i) => (p && i !== slot ? p.color : null)).filter(Boolean));
  if (!taken.has(wanted)) return wanted;
  return PLAYER_COLORS.find((c) => !taken.has(c)) || wanted;
}

/** Is `c` used by another player (not the one in `slot`)? */
function colorTaken(players, slot, c) {
  return players.some((p, i) => p && i !== slot && p.color === c);
}

function newCounts() {
  return { msgs: 0, connects: 0, reconnects: 0, errors: 0, alarms: 0, internal: 0, raceMs: 0, races: 0, peakPlayers: 0, rttSum: 0, rttN: 0 };
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.room = null;
    this.counts = newCounts();
    this.totalMsgs = 0;        // since this instance woke (exact counter shown on the TV)
    this.lastFlush = Date.now();
    this.lastCountToTv = 0;
    this.lastStaleCheck = 0;
    this.lastSeen = new Map(); // ws -> ms of last real message (auto-responses tracked by the runtime)
    this.racingSince = 0;
    this.lastB = '';           // the TV's newest broadcast: race positions for the admin page
    this.lastAdminPush = 0;
    this.latency = null;
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get('room')) || null;
      if (this.room?.state === 'racing') this.racingSince = Date.now();
    });
  }

  async save() { this.pushAdmin(); await this.ctx.storage.put('room', this.room); }

  stats() { return this.env.STATS.get(this.env.STATS.idFromName('global')); }

  tv() { return this.ctx.getWebSockets('tv').find((w) => w.readyState === 1) || null; } // ignore a socket that is closing
  phones() { return this.ctx.getWebSockets('phone'); }

  sendTv(arr) {
    const tv = this.tv();
    if (tv) try { tv.send(JSON.stringify(arr)); } catch {}
  }
  sendPhones(str) {
    for (const ws of this.phones()) try { ws.send(str); } catch {}
  }

  /** Every place's colour and name, so phones can show which colours are taken. */
  colsMsg() { return JSON.stringify(['cols', (this.room?.players || []).map((p) => p && [p.color, p.name])]); }
  sendCols() { if (this.room) this.sendPhones(this.colsMsg()); }

  equalKarts() { return this.room?.gameOpts?.equal === 'on'; }

  /** New race settings. Phones only need to know one of them: with equal karts they don't show how each kart drives. */
  async setOpts(o) {
    const was = this.equalKarts();
    this.room.gameOpts = o;
    await this.save();
    if (this.equalKarts() !== was) this.sendPhones(JSON.stringify(['equal', !was]));
  }

  connectedCount() {
    return this.room ? this.room.players.filter((p) => p && p.connected).length : 0;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = request.headers.get('X-Room-Code');

    // Admin page (the Worker has checked the login): live view of this room, and commands.
    if (url.pathname === '/internal/live') return this.connectAdmin();
    if (url.pathname === '/internal/command') {
      this.counts.internal++;
      if (!this.room) return Response.json({ ok: false, error: 'gone' });
      return Response.json(await this.command(await request.json().catch(() => ({}))));
    }

    // Join screen (before the phone connects): which colours are taken, by whom. The phone's own place
    // (same uuid, e.g. rejoining) doesn't count. Also tells the phone whether the room exists and is full.
    if (url.pathname === '/internal/colors') {
      if (!this.room) return Response.json({ ok: false });
      this.counts.internal++;
      const uuid = url.searchParams.get('uuid') || '';
      const mine = this.room.players.findIndex((p) => p && p.uuid === uuid);
      const taken = this.room.players.map((p, i) => (p && i !== mine ? [p.color, p.name] : null)).filter(Boolean);
      const full = mine < 0 && this.room.players.every((p) => p && (p.connected || this.room.state !== 'lobby'));
      return Response.json({ ok: true, taken, full, equal: this.equalKarts(), locked: mine < 0 && !!this.room.locked });
    }

    // Admin page: this room's live status (asked on every admin refresh, so it is never out of date).
    if (url.pathname === '/internal/status') {
      if (!this.room) return Response.json({ gone: true });
      this.counts.internal++;
      return Response.json(this.adminView());
    }

    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });

    const role = url.searchParams.get('role');
    this.counts.connects++;
    if (role === 'tv') return this.connectTv(code, url.searchParams.get('token') || '');
    if (role === 'phone') return this.connectPhone(code, url.searchParams);
    return new Response('Bad role', { status: 400 });
  }

  // Reply with one error message then close, without keeping the socket.
  rejectSocket(errorCode) {
    const pair = new WebSocketPair();
    pair[1].accept();
    pair[1].send(JSON.stringify(['err', errorCode]));
    pair[1].close(4004, errorCode);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async connectTv(code, token) {
    if (!token || token.length < 16) return this.rejectSocket('bad_token');
    const existingTv = this.tv();
    if (this.room && this.room.tvToken !== token) {
      const tvGoneLong = !existingTv && Date.now() - (this.room.tvLeftAt || 0) > TV_GRACE_MS;
      if (!tvGoneLong) return this.rejectSocket('code_taken');
      await this.wipe();
    }
    let created = false, firstOpts = null;
    if (!this.room) {
      let settings = null;
      try { ({ net: settings, opts: firstOpts } = await this.stats().newRoomSettings()); } catch (e) { /* stats unavailable: built-in values */ }
      this.room = {
        code, tvToken: token, createdAt: Date.now(), settings, state: 'lobby',
        players: new Array(MAX_PLAYERS).fill(null), tvLeftAt: 0,
      };
      created = true;
      await this.save();
    }
    for (const old of this.ctx.getWebSockets('tv')) try { old.close(4001, 'replaced'); } catch {}

    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], ['tv']);
    pair[1].serializeAttachment({ role: 'tv' });
    this.room.tvLeftAt = 0;
    await this.save();
    await this.ctx.storage.deleteAlarm();

    pair[1].send(JSON.stringify(['hello', {
      code, settings: this.room.settings, state: this.room.state, resumed: !created, locked: !!this.room.locked,
      players: this.room.players.map((p) => p && { name: p.name, color: p.color, kart: cleanKart(p.kart), connected: p.connected, fresh: !!p.fresh }),
    }]));
    if (firstOpts) pair[1].send(JSON.stringify(['opts', firstOpts, 1])); // starting settings chosen on the admin page
    this.sendPhones(JSON.stringify(['tv', true]));
    this.pushAdmin();
    if (created) this.ctx.waitUntil(this.stats().event('room_created', code, '').catch(() => {}));
    this.ctx.waitUntil(this.flushStats(false)); // the admin page sees the room (and the TV back) straight away
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async connectPhone(code, params) {
    if (!this.room) return this.rejectSocket('room_not_found');
    const uuid = String(params.get('uuid') || '').slice(0, 64);
    if (uuid.length < 8) return this.rejectSocket('bad_uuid');
    const players = this.room.players;

    let slot = players.findIndex((p) => p && p.uuid === uuid);
    const reconnect = slot >= 0;
    if (!reconnect && this.room.locked) return this.rejectSocket('room_locked');
    if (!reconnect) slot = players.findIndex((p) => !p);
    if (slot < 0 && this.room.state === 'lobby') {
      // In the lobby a new person may take over the slot of someone who left.
      slot = players.findIndex((p) => p && !p.connected);
    }
    if (slot < 0) return this.rejectSocket('room_full');

    const prev = players[slot];
    const name = cleanName(params.get('name') || prev?.name);
    const color = uniqueColor(players, slot, cleanColor(params.get('color') || prev?.color, slot));
    const connId = crypto.randomUUID();
    const kart = cleanKart(params.get('kart') || prev?.kart);
    // The phone remembers whether its owner has seen the short tutorial (tut=0: not yet).
    const fresh = params.has('tut') ? params.get('tut') === '0' : !!prev?.fresh;
    players[slot] = { uuid, name, color, kart, fresh, connected: true, connId, joinedAt: prev?.joinedAt || Date.now() };
    if (reconnect) this.counts.reconnects++;
    this.counts.peakPlayers = Math.max(this.counts.peakPlayers, this.connectedCount());
    await this.save();

    // Close any older socket for this slot (e.g. refresh before the old one timed out).
    for (const old of this.ctx.getWebSockets('s' + slot)) try { old.close(4001, 'replaced'); } catch {}

    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], ['phone', 's' + slot]);
    pair[1].serializeAttachment({ role: 'phone', slot, connId });
    this.lastSeen.set(pair[1], Date.now());
    pair[1].send(JSON.stringify(['welcome', {
      slot, name, color, kart, reconnect, settings: this.room.settings, state: this.room.state, tv: !!this.tv(), equal: this.equalKarts(),
    }]));
    this.sendTv(['join', slot, name, color, reconnect, fresh, kart]);
    this.sendCols();
    this.ctx.waitUntil(this.flushStats(false));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws, message) {
    this.counts.msgs++;
    this.totalMsgs++;
    const now = Date.now();
    if (!this.room) { try { ws.close(4004, 'room_not_found'); } catch {} return; }
    const att = ws.deserializeAttachment() || {};

    if (att.role === 'phone') {
      this.lastSeen.set(ws, now);
      let m;
      try { m = JSON.parse(message); } catch { return; }
      if (!Array.isArray(m)) return;
      const p = this.room.players[att.slot];
      if (!p || p.connId !== att.connId) return; // stale socket
      if (m[0] === 'i') {
        // ['i', seq, steer, buttons, rtt?]  ->  TV gets ['i', slot, seq, steer, buttons]
        // Validation the relay can do without simulating the race: steering clamped to its range, only
        // known button bits, and the ITEM button only counts while a race is running.
        let buttons = (m[3] | 0) & ALL_BUTTONS;
        if (this.room.state !== 'racing') buttons &= ~(BTN.ITEM | BTN.RESET);
        const half = NET_CONST.steerLevels / 2;
        this.sendTv(['i', att.slot, m[1] | 0, Math.max(-half, Math.min(half, m[2] | 0)), buttons]);
        const rtt = Number(m[4]);
        if (rtt > 0 && rtt < 10000) { this.counts.rttSum += rtt; this.counts.rttN++; }
      } else if (m[0] === 'rtc') { // offer of a direct connection, for the TV
        const d = cleanSignal(m[1]);
        if (d) this.sendTv(['rtc', att.slot, d]);
      } else if (m[0] === 'via') { // how this phone reaches the TV now, for the admin page
        p.direct = !!m[1]; p.ms = Math.max(0, Math.min(9999, m[2] | 0));
        this.pushAdmin();
      } else if (m[0] === 'tut') {
        if (p.fresh) { p.fresh = false; await this.save(); } // saw the tutorial
      } else if (m[0] === 'bye') {
        // The player pressed Leave: free the slot straight away (in a race the CPU takes the car over).
        this.room.players[att.slot] = null;
        await this.save();
        this.sendTv(['leave', att.slot, 'left', true]);
        this.sendCols();
        try { ws.close(1000, 'left'); } catch {}
        this.ctx.waitUntil(this.flushStats(false));
      } else if (m[0] === 'p') {
        p.name = cleanName(m[1]);
        const want = cleanColor(m[2], att.slot);
        if (!colorTaken(this.room.players, att.slot, want)) p.color = want; // taken by someone else: keep the old one
        const kart = m[4] ?? m[3]; // (a phone page from before 28 December also sent a handling type first)
        if (kart !== undefined) p.kart = cleanKart(kart);
        await this.saveProfile(att.slot, (msg) => { try { ws.send(JSON.stringify(msg)); } catch {} });
      }
    } else if (att.role === 'tv') {
      const str = typeof message === 'string' ? message : '';
      if (str.startsWith('["b"')) {
        this.sendPhones(str); // one TV message fans out to every phone (outgoing messages are free)
        this.lastB = str;
        if (now - this.lastAdminPush > 900) this.pushAdmin();
      } else {
        let m;
        try { m = JSON.parse(str); } catch { return; }
        if (m[0] === 'e') {
          const out = JSON.stringify(['e', m[2]]);
          if (m[1] === -1) this.sendPhones(out);
          else for (const w of this.ctx.getWebSockets('s' + m[1])) try { w.send(out); } catch {}
        } else if (m[0] === 'rtc') { // the TV's answer, for one phone
          const d = cleanSignal(m[2]);
          if (d) for (const w of this.ctx.getWebSockets('s' + (m[1] | 0))) try { w.send(JSON.stringify(['rtc', d])); } catch {}
        } else if (m[0] === 's') {
          this.room.raceInfo = cleanRaceInfo(m[2]) || (m[1] === 'racing' ? null : this.room.raceInfo);
          await this.setState(String(m[1]));
        } else if (m[0] === 'o') {
          // The TV's current race settings (sent when they change), shown on the admin page.
          await this.setOpts(cleanGameOpts(m[1]));
        } else if (m[0] === 'res') {
          await this.saveResults(m[1]);
        } else if (m[0] === 'close') {
          await this.closeRoom('closed_by_tv');
          return;
        }
      }
      if (now - this.lastStaleCheck > 1000) { this.lastStaleCheck = now; this.checkStale(now); }
    }

    if (now - this.lastCountToTv > COUNT_TO_TV_MS) {
      this.lastCountToTv = now;
      this.sendTv(['cnt', this.totalMsgs, now]);
    }
    if (now - this.lastFlush > STATS_FLUSH_MS) this.ctx.waitUntil(this.flushStats(false));
  }

  /** The TV's results for the race that just ended: checked, then stored once (see src/shared/results.js). */
  async saveResults(msg) {
    if (!this.room || this.room.state !== 'results' || !this.room.resultsOpen) {
      this.sendTv(['saved', { error: 'not_open' }]);
      return;
    }
    this.room.resultsOpen = false; // one save per race, whatever happens next
    await this.save();
    const chk = checkResults(msg, { players: this.room.players, raceStart: this.room.raceStart, now: this.room.raceEnd || Date.now() });
    if (!chk.ok) {
      this.sendTv(['saved', { error: chk.error }]);
      this.ctx.waitUntil(this.stats().event('results_rejected', this.room.code, chk.error).catch(() => {}));
      return;
    }
    this.room.runTracks = [...(this.room.runTracks || []), chk.race.track].slice(-12);
    let cup = null, cupError = null;
    if (msg.cup) {
      const c = checkCup(msg.cup, this.room.runTracks, this.room.players);
      if (c.ok) cup = c.cup; else cupError = c.error;
    }
    // The fastest lap's recording (ghost), checked against the real track.
    let ghost = null;
    if (msg.ghost) {
      const e = chk.race.entries.find((x) => x.slot === msg.ghost.slot && x.human);
      if (e && checkGhost(msg.ghost, chk.race.track, e.bestLap).ok) ghost = { name: e.name, color: e.color, t: msg.ghost.t, s: msg.ghost.s };
    }
    await this.save();
    try {
      const out = await this.stats().saveRace({ ...chk.race, code: this.room.code, cup, ghost });
      if (cupError) out.cupError = cupError;
      this.sendTv(['saved', out]);
    } catch (e) {
      this.sendTv(['saved', { error: 'storage' }]);
    }
  }

  checkStale(now) {
    for (const ws of this.phones()) {
      // Heartbeat pings are answered by the runtime (auto-response) without waking this object, so the
      // time of the last ping comes from the state, not from lastSeen.
      const auto = this.ctx.getWebSocketAutoResponseTimestamp?.(ws)?.getTime?.() || 0;
      const seen = Math.max(this.lastSeen.get(ws) || 0, auto);
      if (seen && now - seen > NET_CONST.staleMs) {
        try { ws.close(4008, 'stale'); } catch {}
        this.handleGone(ws, 'stale');
      } else if (!seen) {
        this.lastSeen.set(ws, now); // woke from hibernation: start timing now
      }
    }
  }

  async setState(state) {
    if (!['lobby', 'racing', 'results'].includes(state) || !this.room) return;
    const prev = this.room.state;
    if (prev === state) return;
    const now = Date.now();
    if (prev === 'racing' && this.racingSince) { this.counts.raceMs += now - this.racingSince; this.racingSince = 0; }
    if (state === 'racing') { this.racingSince = now; this.room.raceStart = now; this.room.resultsOpen = false; }
    if (prev === 'racing' && state === 'results') { this.counts.races++; this.room.resultsOpen = true; this.room.raceEnd = now; }
    this.room.state = state;
    this.lastB = '';
    if (state === 'lobby') {
      this.room.runTracks = []; // races saved since the lobby (for Grand Prix cups)
      // Back in the lobby: free the slots of players who left during the race.
      this.room.players.forEach((p, i) => {
        if (p && !p.connected) { this.room.players[i] = null; this.sendTv(['leave', i, 'left', true]); }
      });
    }
    await this.save();
    this.ctx.waitUntil(this.flushStats(false)); // state changes are rare; keep the admin page current
  }

  async handleGone(ws, reason) {
    const att = ws.deserializeAttachment() || {};
    this.lastSeen.delete(ws);
    if (!this.room) return;
    if (att.role === 'phone') {
      const p = this.room.players[att.slot];
      if (!p || p.connId !== att.connId || !p.connected) return; // already replaced
      if (this.room.state === 'lobby') {
        // In the lobby a player who leaves gives up their slot, so someone else can join in their place.
        this.room.players[att.slot] = null;
        await this.save();
        this.sendTv(['leave', att.slot, reason, true]);
        this.sendCols();
      } else {
        // During a race (and on the results screen) the slot is kept so the player can reconnect.
        p.connected = false;
        await this.save();
        this.sendTv(['leave', att.slot, reason, false]);
      }
    } else if (att.role === 'tv') {
      if (this.tv() && this.tv() !== ws) return;
      this.room.tvLeftAt = Date.now();
      if (this.room.state === 'racing') await this.setState('lobby');
      await this.save();
      this.sendPhones(JSON.stringify(['tv', false]));
      await this.ctx.storage.setAlarm(Date.now() + TV_GRACE_MS);
      this.ctx.waitUntil(this.flushStats(false));
    }
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch {}
    await this.handleGone(ws, code === 4001 ? 'replaced' : 'closed');
  }

  async webSocketError(ws) {
    this.counts.errors++;
    await this.handleGone(ws, 'error');
  }

  async alarm() {
    this.counts.alarms++;
    if (!this.room) return;
    if (!this.tv() && Date.now() - (this.room.tvLeftAt || 0) >= TV_GRACE_MS - 1000) {
      await this.closeRoom('expired');
    }
  }

  // ---- admin page ----

  /** The admin page's live view of this room. It only listens, so an open page costs one request, not one per refresh. */
  connectAdmin() {
    if (!this.room) return this.rejectSocket('gone');
    this.counts.connects++;
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], ['admin']);
    pair[1].serializeAttachment({ role: 'admin' });
    pair[1].send(JSON.stringify(['room', this.adminView()]));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  pushAdmin() {
    this.lastAdminPush = Date.now();
    const list = this.ctx.getWebSockets('admin');
    if (!list.length || !this.room) return;
    const str = JSON.stringify(['room', this.adminView()]);
    for (const ws of list) try { ws.send(str); } catch {}
  }

  adminView() {
    const r = this.room, now = Date.now(), c = this.counts;
    let live = null;
    if (r.state === 'racing') try {
      const b = JSON.parse(this.lastB)[1];
      live = { t: b.t ?? null, end: b.end ?? null, paused: !!b.pz, p: b.p.map((x) => ({ slot: x[0], pos: x[3], lap: x[4], item: x[5], coins: x[11] })) };
    } catch { /* nothing from this race yet */ }
    return {
      code: r.code, state: r.state, tvConnected: !!this.tv(), locked: !!r.locked, createdAt: r.createdAt,
      net: clampNet(r.settings), gameOpts: r.gameOpts || null, race: r.raceInfo || null, live,
      resultsAge: r.state === 'results' && r.raceEnd ? now - r.raceEnd : null,
      players: r.players.map((p, i) => p && { slot: i, name: p.name, color: p.color, kart: cleanKart(p.kart), connected: p.connected, direct: !!(p.connected && p.direct), ms: p.ms || 0 }).filter(Boolean),
      connected: this.connectedCount(), msgsPerSec: c.msgs / Math.max(1, (now - this.lastFlush) / 1000),
      latencyMs: c.rttN ? Math.round(c.rttSum / c.rttN) : this.latency,
    };
  }

  /** One command from the admin page: {action, ...}. Everything in it is checked here. */
  async command(q) {
    const r = this.room, tv = !!this.tv(), a = q.action;
    const slot = Number.isInteger(q.slot) && q.slot >= 0 && q.slot < MAX_PLAYERS ? q.slot : -1, p = r.players[slot];
    const toPhone = (msg, close) => {
      for (const ws of this.ctx.getWebSockets('phone')) {
        if ((ws.deserializeAttachment() || {}).slot !== slot) continue;
        try { ws.send(JSON.stringify(msg)); if (close) ws.close(...close); } catch {}
      }
    };

    if (Object.hasOwn(TV_COMMANDS, a)) { // race control: the TV does it
      if (!tv) return { ok: false, error: 'tv_offline' };
      if (!TV_COMMANDS[a].includes(r.state)) return { ok: false, error: 'wrong_state' };
      if (a === 'start' && !this.connectedCount()) return { ok: false, error: 'no_players' };
      this.sendTv(['admin', a, a === 'reset' ? slot : a === 'say' ? String(q.text ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120) : null]);
      return { ok: true };
    }
    if (a === 'opts') { // race settings: used from the next race
      const o = cleanGameOpts(q.opts);
      await this.setOpts({ ...(r.gameOpts || {}), ...o });
      this.sendTv(['opts', o]);
      return { ok: true, tv };
    }
    if (a === 'net') { // connection settings of this room, from now on
      r.settings = clampNet({ ...r.settings, ...q.net });
      await this.save();
      const m = ['net', r.settings];
      this.sendTv(m); this.sendPhones(JSON.stringify(m));
      return { ok: true };
    }
    if (a === 'lock') { // nobody new can join; players already in the room can still reconnect
      r.locked = !!q.on;
      await this.save();
      this.sendTv(['lock', r.locked]);
      return { ok: true };
    }
    if (a === 'player') {
      if (!p) return { ok: false, error: 'no_player' };
      const color = q.color === undefined ? p.color : cleanColor(q.color, slot);
      if (colorTaken(r.players, slot, color)) return { ok: false, error: 'color_taken' };
      p.color = color;
      if (q.name !== undefined) p.name = cleanName(q.name);
      if (q.kart !== undefined) p.kart = cleanKart(q.kart);
      await this.saveProfile(slot, toPhone);
      return { ok: true };
    }
    if (a === 'kick') { // their phone is told and disconnected; they can join again (unless the room is locked)
      if (!p) return { ok: false, error: 'no_player' };
      r.players[slot] = null;
      await this.save();
      toPhone(['err', 'kicked'], [4005, 'kicked']);
      this.sendTv(['leave', slot, 'kicked', true]);
      this.sendCols();
      this.ctx.waitUntil(this.flushStats(false));
      return { ok: true };
    }
    if (a === 'close') { await this.closeRoom('closed_by_admin'); return { ok: true }; }
    return { ok: false, error: 'unknown_action' };
  }

  /** Stores a player's changed name, colour or kart and tells the TV, their phone and the other phones. */
  async saveProfile(slot, toPhone) {
    const p = this.room.players[slot], d = [p.name, p.color, cleanKart(p.kart)];
    await this.save();
    this.sendTv(['prof', slot, ...d]);
    toPhone(['prof', ...d]); // also tells the phone if its colour was refused
    this.sendCols();
  }

  summary(closed) {
    const now = Date.now();
    const c = this.counts;
    const raceMs = c.raceMs + (this.racingSince ? now - this.racingSince : 0);
    const span = Math.max(1, (now - this.lastFlush) / 1000);
    return {
      code: this.room?.code, closed, state: this.room?.state || 'closed', createdAt: this.room?.createdAt,
      msgs: c.msgs, otherRequests: c.connects + c.alarms + c.internal,
      reconnects: c.reconnects, errors: c.errors, raceMs, races: c.races,
      peakPlayers: Math.max(c.peakPlayers, this.connectedCount()),
      connected: this.connectedCount(), msgsPerSec: c.msgs / span,
      latencyMs: c.rttN ? Math.round(c.rttSum / c.rttN) : null,
      players: (this.room?.players || []).map((p, i) => p && { slot: i, name: p.name, connected: p.connected }).filter(Boolean),
      tvConnected: !!this.tv(), raceStartedAt: this.racingSince || null, settings: this.room?.settings || null,
      gameOpts: this.room?.gameOpts || null,
    };
  }

  async flushStats(closed) {
    if (!this.room) return;
    const s = this.summary(closed);
    if (s.latencyMs != null) this.latency = s.latencyMs;
    this.counts = newCounts();
    if (this.racingSince) this.racingSince = Date.now();
    this.lastFlush = Date.now();
    try { await this.stats().report(s); } catch (e) { /* stats unavailable (e.g. daily limit): drop this minute */ }
  }

  async wipe() {
    this.room = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async closeRoom(reason) {
    if (!this.room) return;
    await this.setState('lobby');
    await this.flushStats(true);
    const msg = JSON.stringify(['err', 'closed']);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(msg); ws.close(4010, reason); } catch {}
    }
    await this.wipe();
  }
}
