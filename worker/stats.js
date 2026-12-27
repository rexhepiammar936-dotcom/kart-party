// Stats Durable Object (SQLite-backed). One global instance.
// Rooms send it one summary per minute and when they close; it never receives per-game-message calls.
import { DurableObject } from 'cloudflare:workers';
import { cleanGameOpts } from '../src/shared/game-opts.js';
import { DEFAULT_NET, clampNet, FREE_PLAN, projectedHours, worstCaseRate } from '../src/shared/config.js';

const KEEP_DAYS = 30;
const LIVE_STALE_MS = 30 * 60 * 1000; // idle lobbies don't report; the admin page checks each room live anyway

const utcDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);

export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.calls = 0; // its own incoming calls are DO requests too
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS days (
        day TEXT PRIMARY KEY, msgs INTEGER DEFAULT 0, other_requests INTEGER DEFAULT 0, stats_calls INTEGER DEFAULT 0,
        race_ms INTEGER DEFAULT 0, races INTEGER DEFAULT 0, rooms INTEGER DEFAULT 0, peak_players INTEGER DEFAULT 0,
        limit_hit INTEGER DEFAULT 0, errors INTEGER DEFAULT 0, reconnects INTEGER DEFAULT 0, racing_msgs INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS live_rooms (code TEXT PRIMARY KEY, data TEXT, updated INTEGER);
      CREATE TABLE IF NOT EXISTS room_summaries (code TEXT, created INTEGER, day TEXT, msgs INTEGER, races INTEGER,
        race_ms INTEGER, peak_players INTEGER, closed INTEGER, PRIMARY KEY (code, created));
      CREATE TABLE IF NOT EXISTS problems (ts INTEGER, day TEXT, code TEXT, kind TEXT, detail TEXT);
      CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS login_fail (ip TEXT, ts INTEGER);
      CREATE TABLE IF NOT EXISTS races (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, code TEXT, track TEXT,
        laps INTEGER, difficulty TEXT, items INTEGER);
      CREATE TABLE IF NOT EXISTS race_entries (race_id INTEGER, track TEXT, laps INTEGER, ts INTEGER, position INTEGER,
        name TEXT, name_key TEXT, color TEXT, human INTEGER, finished INTEGER, time_ms INTEGER, best_lap_ms INTEGER);
      CREATE INDEX IF NOT EXISTS entries_lap ON race_entries (track, human, best_lap_ms);
      CREATE INDEX IF NOT EXISTS entries_race ON race_entries (track, laps, human, finished, time_ms);
      CREATE INDEX IF NOT EXISTS entries_id ON race_entries (race_id);
      CREATE TABLE IF NOT EXISTS ghosts (track TEXT PRIMARY KEY, ts INTEGER, name TEXT, color TEXT, time_ms INTEGER, data TEXT);
      CREATE TABLE IF NOT EXISTS cups (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, code TEXT, cup TEXT, name TEXT, data TEXT);
    `);
  }

  bump() {
    this.calls++;
    const day = utcDay();
    this.sql.exec(`INSERT INTO days (day, stats_calls) VALUES (?, 1)
      ON CONFLICT(day) DO UPDATE SET stats_calls = stats_calls + 1`, day);
    return day;
  }

  problem(day, code, kind, detail) {
    this.sql.exec('INSERT INTO problems VALUES (?, ?, ?, ?, ?)', Date.now(), day, code || '', kind, String(detail || '').slice(0, 200));
  }

  checkLimit(day) {
    const r = this.sql.exec('SELECT msgs, other_requests, stats_calls, limit_hit FROM days WHERE day = ?', day).toArray()[0];
    if (!r || r.limit_hit) return;
    const used = r.msgs / FREE_PLAN.wsMessagesPerRequest + r.other_requests + r.stats_calls;
    if (used >= FREE_PLAN.doRequestsPerDay) {
      this.sql.exec('UPDATE days SET limit_hit = 1 WHERE day = ?', day);
      this.problem(day, '', 'limit_hit', `estimated ${Math.round(used)} requests`);
    }
  }

  cleanup() {
    const cutoff = utcDay(Date.now() - KEEP_DAYS * 86400000);
    this.sql.exec('DELETE FROM days WHERE day < ?', cutoff);
    this.sql.exec('DELETE FROM room_summaries WHERE day < ?', cutoff);
    this.sql.exec('DELETE FROM problems WHERE day < ?', cutoff);
    this.sql.exec('DELETE FROM live_rooms WHERE updated < ?', Date.now() - LIVE_STALE_MS);
    this.sql.exec('DELETE FROM login_fail WHERE ts < ?', Date.now() - 3600000);
  }

  // ---- RPC methods ----

  getSettings() {
    this.bump();
    const row = this.sql.exec("SELECT v FROM settings WHERE k = 'net'").toArray()[0];
    return row ? clampNet(JSON.parse(row.v)) : { ...DEFAULT_NET };
  }

  /** What a new room starts with: connection settings, and race settings if the admin chose some. */
  newRoomSettings() {
    const net = this.getSettings(), d = this.roomDefaults();
    return { net, opts: d.on ? d.opts : null };
  }

  roomDefaults() {
    const row = this.sql.exec("SELECT v FROM settings WHERE k = 'room'").toArray()[0], v = row ? JSON.parse(row.v) : {};
    return { on: !!v.on, opts: cleanGameOpts(v.opts) };
  }

  setRoomDefaults(d) {
    this.bump();
    const v = { on: !!d?.on, opts: cleanGameOpts(d?.opts) };
    this.sql.exec("INSERT INTO settings (k, v) VALUES ('room', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", JSON.stringify(v));
    return v;
  }

  setSettings(net) {
    this.bump();
    const v = clampNet(net);
    this.sql.exec("INSERT INTO settings (k, v) VALUES ('net', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", JSON.stringify(v));
    return v;
  }

  event(kind, code, detail) {
    const day = this.bump();
    if (kind === 'room_created') {
      this.sql.exec('UPDATE days SET rooms = rooms + 1 WHERE day = ?', day);
    } else {
      this.problem(day, code, kind, detail);
    }
    return true;
  }

  report(s) {
    const day = this.bump();
    const racingMsgs = s.state === 'racing' || s.raceMs > 30000 ? s.msgs : 0;
    this.sql.exec(`UPDATE days SET msgs = msgs + ?, other_requests = other_requests + ?, race_ms = race_ms + ?,
      races = races + ?, errors = errors + ?, reconnects = reconnects + ?, racing_msgs = racing_msgs + ? WHERE day = ?`,
      s.msgs | 0, s.otherRequests | 0, s.raceMs | 0, s.races | 0, s.errors | 0, s.reconnects | 0, racingMsgs | 0, day);

    if (s.closed) {
      this.sql.exec('DELETE FROM live_rooms WHERE code = ?', s.code);
    } else {
      this.sql.exec(`INSERT INTO live_rooms (code, data, updated) VALUES (?, ?, ?)
        ON CONFLICT(code) DO UPDATE SET data = excluded.data, updated = excluded.updated`, s.code, JSON.stringify(s), Date.now());
    }
    this.sql.exec(`INSERT INTO room_summaries (code, created, day, msgs, races, race_ms, peak_players, closed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code, created) DO UPDATE SET msgs = msgs + excluded.msgs,
      races = races + excluded.races, race_ms = race_ms + excluded.race_ms,
      peak_players = MAX(peak_players, excluded.peak_players), closed = excluded.closed`,
      s.code, s.createdAt || 0, day, s.msgs | 0, s.races | 0, s.raceMs | 0, s.peakPlayers | 0, s.closed ? 1 : 0);

    if (s.errors > 0) this.problem(day, s.code, 'connection_errors', `${s.errors} socket errors in the last minute`);
    if (s.reconnects >= 3) this.problem(day, s.code, 'frequent_reconnects', `${s.reconnects} reconnects in the last minute`);

    // Peak simultaneous players across rooms that reported within the last 90 s (active rooms report every minute).
    this.sql.exec('DELETE FROM live_rooms WHERE updated < ?', Date.now() - LIVE_STALE_MS);
    let total = 0;
    for (const r of this.sql.exec('SELECT data FROM live_rooms WHERE updated > ?', Date.now() - 90000)) total += JSON.parse(r.data).connected || 0;
    this.sql.exec('UPDATE days SET peak_players = MAX(peak_players, ?) WHERE day = ?', total, day);

    this.checkLimit(day);
    if (Math.random() < 0.05) this.cleanup();
    return true;
  }

  removeLive(code) {
    this.bump();
    this.sql.exec('DELETE FROM live_rooms WHERE code = ?', code);
  }

  // Login rate limit: max 5 failures per IP per 15 minutes, and 30 per 15 minutes overall.
  loginAllowed(ip) {
    this.bump();
    const since = Date.now() - 15 * 60000;
    const mine = this.sql.exec('SELECT COUNT(*) AS n FROM login_fail WHERE ip = ? AND ts > ?', ip, since).one().n;
    const all = this.sql.exec('SELECT COUNT(*) AS n FROM login_fail WHERE ts > ?', since).one().n;
    return mine < 5 && all < 30;
  }
  loginFailed(ip) {
    this.sql.exec('INSERT INTO login_fail VALUES (?, ?)', ip, Date.now());
    this.problem(utcDay(), '', 'admin_login_failed', `from ${ip}`);
  }

  dashboard() {
    const today = this.bump();
    this.cleanup();
    const days = this.sql.exec('SELECT * FROM days ORDER BY day DESC LIMIT ?', KEEP_DAYS).toArray();
    const t = days.find((d) => d.day === today) || { day: today, msgs: 0, other_requests: 0, stats_calls: 0, race_ms: 0, races: 0, rooms: 0, peak_players: 0, limit_hit: 0, errors: 0, reconnects: 0, racing_msgs: 0 };
    const used = (d) => d.msgs / FREE_PLAN.wsMessagesPerRequest + d.other_requests + d.stats_calls;
    const net = this.getSettingsNoBump();

    // Measured rate while racing today (if any racing happened), otherwise the worst case for current settings.
    const raceHours = t.race_ms / 3600000;
    const measuredRate = raceHours > 0.02 ? t.racing_msgs / (t.race_ms / 1000) : null;
    const rate = measuredRate ?? worstCaseRate(net);
    const remainingRequests = Math.max(0, FREE_PLAN.doRequestsPerDay - used(t));
    const hoursLeft = remainingRequests / (FREE_PLAN.doRequestsPerDay / projectedHours(rate));

    return {
      now: Date.now(), day: today,
      limits: FREE_PLAN,
      today: { ...t, usedRequests: Math.round(used(t)), pct: used(t) / FREE_PLAN.doRequestsPerDay * 100, hoursLeft, rateUsed: rate, rateMeasured: measuredRate },
      live: this.sql.exec('SELECT data, updated FROM live_rooms ORDER BY code').toArray().map((r) => ({ ...JSON.parse(r.data), updated: r.updated })),
      history: days.map((d) => ({ ...d, usedRequests: Math.round(used(d)), pct: used(d) / FREE_PLAN.doRequestsPerDay * 100 })),
      problems: this.sql.exec('SELECT * FROM problems ORDER BY ts DESC LIMIT 100').toArray(),
      rooms: this.sql.exec('SELECT * FROM room_summaries ORDER BY created DESC LIMIT 50').toArray(),
      settings: net, roomDefaults: this.roomDefaults(), projectedHours: projectedHours(worstCaseRate(net)), worstCaseRate: worstCaseRate(net),
    };
  }

  // ---- saved races (checked by the room with src/shared/results.js before they get here) ----

  /** Best lap per player on a track (one row per name), fastest first. */
  topLaps(track, limit = 10) {
    return this.sql.exec(`SELECT name, color, MIN(best_lap_ms) AS ms, ts, race_id FROM race_entries
      WHERE track = ? AND human = 1 AND best_lap_ms IS NOT NULL GROUP BY name_key ORDER BY ms LIMIT ?`, track, limit).toArray();
  }

  /** Fastest finished race per player on a track for a lap count. */
  topRaces(track, laps, limit = 10) {
    return this.sql.exec(`SELECT name, color, MIN(time_ms) AS ms, ts, race_id FROM race_entries
      WHERE track = ? AND laps = ? AND human = 1 AND finished = 1 GROUP BY name_key ORDER BY ms LIMIT ?`, track, laps, limit).toArray();
  }

  /** Stores a race; returns its id and, per human, their rank on the lap/race tables and personal bests. */
  saveRace(race) {
    const day = this.bump();
    const now = Date.now();
    const ms = (s) => (s == null ? null : Math.round(s * 1000));
    const key = (n) => String(n).trim().toLowerCase();
    // Personal bests before this race is added
    const prev = new Map();
    for (const e of race.entries.filter((x) => x.human)) {
      const k = key(e.name);
      prev.set(k, this.sql.exec(`SELECT MIN(best_lap_ms) AS lap,
        (SELECT MIN(time_ms) FROM race_entries WHERE track = ? AND laps = ? AND name_key = ? AND human = 1 AND finished = 1) AS race
        FROM race_entries WHERE track = ? AND name_key = ? AND human = 1`, race.track, race.laps, k, race.track, k).one());
    }
    this.sql.exec('INSERT INTO races (ts, code, track, laps, difficulty, items) VALUES (?, ?, ?, ?, ?, ?)',
      now, race.code || '', race.track, race.laps, race.difficulty, race.items ? 1 : 0);
    const id = this.sql.exec('SELECT last_insert_rowid() AS id').one().id;
    for (const e of race.entries) {
      this.sql.exec(`INSERT INTO race_entries (race_id, track, laps, ts, position, name, name_key, color, human, finished, time_ms, best_lap_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, race.track, race.laps, now, e.position, e.name, key(e.name), e.color,
        e.human ? 1 : 0, e.finished ? 1 : 0, ms(e.time), ms(e.bestLap));
    }
    const records = [];
    for (const e of race.entries.filter((x) => x.human)) {
      const k = key(e.name), p = prev.get(k) || {};
      const lap = ms(e.bestLap), time = e.finished ? ms(e.time) : null;
      const rank = (sql, ...args) => 1 + this.sql.exec(sql, ...args).one().n;
      records.push({
        slot: e.slot, name: e.name,
        lapRank: lap == null ? null : rank(`SELECT COUNT(*) AS n FROM (SELECT MIN(best_lap_ms) AS b FROM race_entries
          WHERE track = ? AND human = 1 AND name_key != ? AND best_lap_ms IS NOT NULL GROUP BY name_key) WHERE b < ?`, race.track, k, lap),
        raceRank: time == null ? null : rank(`SELECT COUNT(*) AS n FROM (SELECT MIN(time_ms) AS b FROM race_entries
          WHERE track = ? AND laps = ? AND human = 1 AND finished = 1 AND name_key != ? GROUP BY name_key) WHERE b < ?`, race.track, race.laps, k, time),
        lapPb: lap != null && p.lap != null && lap < p.lap,
        racePb: time != null && p.race != null && time < p.race,
      });
    }
    // Ghost: kept only if it is the track's fastest recorded lap.
    let ghostSaved = false;
    if (race.ghost) {
      const t = ms(race.ghost.t);
      const cur = this.sql.exec('SELECT time_ms FROM ghosts WHERE track = ?', race.track).toArray()[0];
      if (!cur || t < cur.time_ms) {
        this.sql.exec(`INSERT INTO ghosts (track, ts, name, color, time_ms, data) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(track) DO UPDATE SET ts = excluded.ts, name = excluded.name, color = excluded.color, time_ms = excluded.time_ms, data = excluded.data`,
          race.track, now, race.ghost.name, race.ghost.color, t, JSON.stringify(race.ghost.s));
        ghostSaved = true;
      }
    }
    let cupId = null;
    if (race.cup) {
      this.sql.exec('INSERT INTO cups (ts, code, cup, name, data) VALUES (?, ?, ?, ?, ?)', now, race.code || '', race.cup.id, race.cup.name, JSON.stringify(race.cup.entries));
      cupId = this.sql.exec('SELECT last_insert_rowid() AS id').one().id;
      this.sql.exec('DELETE FROM cups WHERE id <= ?', cupId - 1000);
    }
    // Keep the newest MAX_RACES races (the leaderboards come from what is kept).
    const MAX_RACES = 5000;
    const cut = this.sql.exec('SELECT id FROM races ORDER BY id DESC LIMIT 1 OFFSET ?', MAX_RACES).toArray()[0];
    if (cut) { this.sql.exec('DELETE FROM race_entries WHERE race_id <= ?', cut.id); this.sql.exec('DELETE FROM races WHERE id <= ?', cut.id); }
    void day;
    return { id, records, cupId, ghostSaved };
  }

  getGhost(track) {
    this.bump();
    const g = this.sql.exec('SELECT ts, name, color, time_ms, data FROM ghosts WHERE track = ?', track).toArray()[0];
    return g ? { track, ts: g.ts, name: g.name, color: g.color, t: g.time_ms / 1000, s: JSON.parse(g.data) } : null;
  }

  /** Recent races with their drivers (for the public page and the admin page). */
  recentRaces(limit = 30, track = null) {
    const races = track
      ? this.sql.exec('SELECT * FROM races WHERE track = ? ORDER BY id DESC LIMIT ?', track, limit).toArray()
      : this.sql.exec('SELECT * FROM races ORDER BY id DESC LIMIT ?', limit).toArray();
    if (!races.length) return [];
    const byId = new Map(races.map((r) => [r.id, { ...r, entries: [] }]));
    const ids = races.map((r) => r.id);
    for (const e of this.sql.exec(`SELECT race_id, position, name, color, human, finished, time_ms, best_lap_ms FROM race_entries
      WHERE race_id BETWEEN ? AND ? ORDER BY race_id, position`, Math.min(...ids), Math.max(...ids))) {
      byId.get(e.race_id)?.entries.push(e);
    }
    return [...byId.values()];
  }

  /** Everything the public /results page shows for one track and lap count, in one call. */
  publicResults(track, laps) {
    this.bump();
    const counts = this.sql.exec('SELECT track, COUNT(*) AS n FROM races GROUP BY track').toArray();
    const lapCounts = this.sql.exec('SELECT DISTINCT laps FROM races WHERE track = ? ORDER BY laps', track).toArray().map((r) => r.laps);
    return {
      track, laps, counts, lapCounts,
      bestLaps: this.topLaps(track, 10),
      bestRaces: this.topRaces(track, laps, 10),
      recent: this.recentRaces(20),
      cups: this.recentCups(10),
    };
  }

  recentCups(limit = 10) {
    return this.sql.exec('SELECT id, ts, cup, name, data FROM cups ORDER BY id DESC LIMIT ?', limit).toArray()
      .map((c) => ({ id: c.id, ts: c.ts, cup: c.cup, name: c.name, entries: JSON.parse(c.data) }));
  }

  deleteGhost(track) { this.bump(); this.sql.exec('DELETE FROM ghosts WHERE track = ?', track); return true; }

  deleteRace(id) {
    this.bump();
    this.sql.exec('DELETE FROM race_entries WHERE race_id = ?', id);
    this.sql.exec('DELETE FROM races WHERE id = ?', id);
    return true;
  }

  /** The admin page's Results tab. */
  adminResults() {
    this.bump();
    return {
      races: this.recentRaces(100), cups: this.recentCups(30),
      ghosts: this.sql.exec('SELECT track, ts, name, color, time_ms FROM ghosts').toArray(),
    };
  }

  deleteCup(id) { this.bump(); this.sql.exec('DELETE FROM cups WHERE id = ?', id); return true; }

  clearProblems() { this.bump(); this.sql.exec('DELETE FROM problems'); return true; }

  getSettingsNoBump() {
    const row = this.sql.exec("SELECT v FROM settings WHERE k = 'net'").toArray()[0];
    return row ? clampNet(JSON.parse(row.v)) : { ...DEFAULT_NET };
  }

  ping() { this.bump(); return true; }
}
