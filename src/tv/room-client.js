// TV side of the network: creates/resumes a room, tracks players and their (smoothed) input,
// and sends ONE broadcast message for all phones at a fixed rate.
import { ROOM_ALPHABET, ROOM_CODE_LENGTH, RESERVED_CODES, DEFAULT_NET, NET_CONST, MAX_PLAYERS, projectedHours } from '../shared/config.js';
import { wsUrl, checkDailyLimit, backoffMs, limitMessage, uuid } from '../shared/net-util.js';

function randomCode() {
  for (;;) {
    const b = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
    const code = [...b].map((x) => ROOM_ALPHABET[x % ROOM_ALPHABET.length]).join('');
    if (!RESERVED_CODES.has(code)) return code;
  }
}

function emptyInput() {
  return { seq: 0, steerTarget: 0, steerFrom: 0, steerT0: 0, buttons: 0, recvAt: 0, msgTimes: [] };
}

export class RoomClient extends EventTarget {
  constructor() {
    super();
    this.code = null;
    this.token = null;
    this.ws = null;
    this.connected = false;
    this.settings = { ...DEFAULT_NET };
    this.players = new Array(MAX_PLAYERS).fill(null); // {name, color, connected, input}
    this.state = 'lobby';
    this.attempt = 0;
    this.lastBroadcast = 0;
    this.broadcastExtra = () => ({}); // game can add per-player pos/lap/item via setPlayerInfo
    this.playerInfo = new Array(MAX_PLAYERS).fill(null);
    this.raceInfo = {};            // race-wide extras for every phone: {end: tenths until the race closes, pz: 1 while paused}
    this.sentCount = 0;            // messages this TV sent (they are incoming messages for the room)
    this.roomCount = null;         // exact incoming counter reported by the room
    this.rateSamples = [];         // [time, roomCount]
    this.limitHit = false;
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  start() {
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('kp_tv') || 'null'); } catch {}
    if (saved?.code && saved?.token) { this.code = saved.code; this.token = saved.token; }
    else this.newCode();
    this.connect();
    setInterval(() => this.tick(), 50);
  }

  newCode() {
    this.code = randomCode();
    this.token = uuid() + uuid();
    try { sessionStorage.setItem('kp_tv', JSON.stringify({ code: this.code, token: this.token })); } catch {}
    this.players = new Array(MAX_PLAYERS).fill(null);
    this.emit('code', this.code);
  }

  connect() {
    this.emit('code', this.code);
    this.emit('status', { text: 'Connecting…', ok: false });
    const ws = new WebSocket(wsUrl(`/ws/${this.code}?role=tv&token=${encodeURIComponent(this.token)}`));
    this.ws = ws;
    let opened = false;
    ws.onopen = () => { opened = true; };
    ws.onmessage = (ev) => this.onMessage(ev.data);
    ws.onclose = async () => {
      if (this.ws !== ws) return;
      this.connected = false;
      if (this.reopenFresh) { this.reopenFresh = false; this.state = 'lobby'; this.newCode(); this.emit('players'); this.connect(); return; }
      this.emit('status', { text: 'Reconnecting…', ok: false });
      if (!opened && (await checkDailyLimit())) {
        this.limitHit = true;
        this.emit('banner', limitMessage());
        setTimeout(() => this.connect(), 60000);
        return;
      }
      setTimeout(() => this.connect(), backoffMs(this.attempt++));
    };
  }

  send(arr) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(arr));
    this.sentCount++;
    return true;
  }

  onMessage(data) {
    if (data === 'pong') return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    const now = performance.now();
    switch (m[0]) {
      case 'hello': {
        const h = m[1];
        this.connected = true;
        this.attempt = 0;
        if (this.limitHit) { this.limitHit = false; this.emit('banner', null); }
        this.settings = h.settings || { ...DEFAULT_NET };
        this.locked = !!h.locked;
        h.players.forEach((p, i) => {
          this.players[i] = p ? { ...p, input: this.players[i]?.input || emptyInput() } : null;
        });
        this.emit('status', { text: 'Online', ok: true });
        this.emit('players');
        this.emit('hello');
        // If we were mid-race when the TV lost its connection, tell the room again.
        if (this.state !== 'lobby') this.send(['s', this.state, this.stateInfo]);
        break;
      }
      case 'err':
        if (m[1] === 'code_taken') { this.newCode(); }
        else if (m[1] === 'closed') {
          // Closed from the admin page (or expired): start a fresh room with a new code when the socket closes.
          this.reopenFresh = true;
          this.emit('banner', 'That room was closed. A new room has been created; scan the new code.');
          setTimeout(() => this.emit('banner', null), 8000);
        } else this.emit('banner', `Room error: ${m[1]}`);
        break;
      case 'join': {
        const [, slot, name, color, reconnect, car, fresh, kart] = m;
        const prev = this.players[slot];
        this.players[slot] = { name, color, car: car || 'balanced', kart: kart || 'classic', fresh: !!fresh, connected: true, input: emptyInput() };
        this.emit('players');
        this.emit('join', { slot, name, reconnect: reconnect && !!prev });
        break;
      }
      case 'leave': {
        const [, slot, reason, removed] = m;
        if (removed) this.players[slot] = null;       // lobby: the slot is free for someone else
        else if (this.players[slot]) { this.players[slot].connected = false; this.players[slot].input.buttons = 0; }
        this.emit('players');
        this.emit('leave', { slot, reason, removed: !!removed });
        break;
      }
      case 'prof': {
        const [, slot, name, color, car, kart] = m;
        if (this.players[slot]) Object.assign(this.players[slot], { name, color, car: car || 'balanced', kart: kart || 'classic' });
        this.emit('players');
        break;
      }
      case 'i': {
        const [, slot, seq, steer, buttons] = m;
        const p = this.players[slot];
        if (!p) return;
        const inp = p.input;
        if (seq <= inp.seq) return; // stale or duplicate
        inp.seq = seq;
        inp.steerFrom = this.steerValue(slot, now);
        inp.steerTarget = steer / (NET_CONST.steerLevels / 2);
        inp.steerT0 = now;
        const changed = buttons ^ inp.buttons;
        inp.buttons = buttons;
        inp.recvAt = now;
        inp.msgTimes.push(now);
        if (changed) this.emit('buttons', { slot, buttons, changed });
        break;
      }
      case 'admin': // race control from the admin page (see shared/admin-commands.js)
        this.emit('admin', { cmd: m[1], arg: m[2] });
        break;
      case 'opts': // race settings changed on the admin page
        this.emit('opts', { opts: m[1] || {}, quiet: !!m[2] }); // quiet: a new room's starting settings
        break;
      case 'net': // this room's connection settings changed on the admin page
        this.settings = m[1];
        break;
      case 'lock':
        this.locked = !!m[1];
        this.emit('players');
        break;
      case 'saved':
        this.emit('saved', m[1] || {});
        break;
      case 'cnt': {
        if (this.roomCount != null && m[1] < this.roomCount) this.rateSamples = []; // room instance restarted
        this.roomCount = m[1];
        this.rateSamples.push([now, m[1]]);
        while (this.rateSamples.length > 2 && now - this.rateSamples[0][0] > 10000) this.rateSamples.shift();
        break;
      }
    }
  }

  /** Smoothed steering in [-1, 1]: linear interpolation to the newest value over steerSmoothMs. */
  steerValue(slot, now = performance.now()) {
    const inp = this.players[slot]?.input;
    if (!inp) return 0;
    const k = Math.min(1, (now - inp.steerT0) / NET_CONST.steerSmoothMs);
    return inp.steerFrom + (inp.steerTarget - inp.steerFrom) * k;
  }

  buttons(slot) { return this.players[slot]?.connected ? this.players[slot].input.buttons : 0; }

  /** Game sets what each phone should display: {pos, lap, item}. Sent with the next broadcast. */
  setPlayerInfo(slot, info) { this.playerInfo[slot] = info; }

  /** The lobby's race settings, so the room (and the admin page) knows them. Sent only when they change. */
  sendOpts(o) { if (this.connected) this.send(['o', o]); }

  /** Results of the race that just ended, for the room to check and store (one message per race). */
  sendResults(data) { this.send(['res', data]); }

  /** `info`: which race is starting, shown on the admin page. */
  setState(state, info = null) {
    if (state === this.state) return;
    this.state = state; this.stateInfo = info || undefined;
    this.send(info ? ['s', state, info] : ['s', state]);
    this.lastBroadcast = 0; // broadcast promptly
  }

  /** One-off event for one phone (slot) or all (-1): countdown, finish, haptics... */
  event(slot, data) { this.send(['e', slot, data]); }

  anyPhoneConnected() { return this.players.some((p) => p?.connected); }

  tick() {
    const now = performance.now();
    if (!this.connected || !this.anyPhoneConnected()) return;
    const hz = this.state === 'racing' ? this.settings.tvHz : NET_CONST.lobbyTvHz;
    if (now - this.lastBroadcast < 1000 / hz) return;
    this.lastBroadcast = now;
    const p = [];
    this.players.forEach((pl, slot) => {
      if (!pl?.connected) return;
      const info = this.playerInfo[slot] || {};
      const held = pl.input.recvAt ? Math.round(now - pl.input.recvAt) : 0;
      // [slot, ackSeq, heldMs, pos, lap, item, laps, effect, effectTenthsLeft, effectTenthsTotal, drift, coins, stuckSeconds]
      p.push([slot, pl.input.seq, held, info.pos ?? 0, info.lap ?? 0, info.item ?? '', info.laps ?? 0,
        info.fx ?? '', info.fxT ?? 0, info.fxD ?? 0, info.drift ?? 0, info.coins ?? 0, info.stuck ?? 0]);
    });
    this.send(['b', { st: this.state, p, ...(this.state === 'racing' ? this.raceInfo : null) }]);
  }

  /** Incoming messages per second for the whole room, measured by the room's own counter. */
  roomRate() {
    const s = this.rateSamples;
    if (s.length < 2) return null;
    const a = s[0], b = s[s.length - 1];
    const dt = (b[0] - a[0]) / 1000;
    return dt > 0 ? (b[1] - a[1]) / dt : null;
  }

  playerRate(slot, now = performance.now()) {
    const inp = this.players[slot]?.input;
    if (!inp) return 0;
    while (inp.msgTimes.length && now - inp.msgTimes[0] > 5000) inp.msgTimes.shift();
    return inp.msgTimes.length / 5;
  }

  projectedHours() {
    const r = this.roomRate();
    return r == null ? null : projectedHours(r);
  }
}
