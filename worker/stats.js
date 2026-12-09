// Stats Durable Object (SQLite-backed). One global instance.
// Rooms send it one summary per minute and when they close; it never receives per-game-message calls.
import { DurableObject } from 'cloudflare:workers';
import { DEFAULT_NET, clampNet, FREE_PLAN, projectedHours, worstCaseRate } from '../src/shared/config.js';

const KEEP_DAYS = 30;
const LIVE_STALE_MS = 3 * 60 * 1000;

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
      settings: net, projectedHours: projectedHours(worstCaseRate(net)), worstCaseRate: worstCaseRate(net),
    };
  }

  getSettingsNoBump() {
    const row = this.sql.exec("SELECT v FROM settings WHERE k = 'net'").toArray()[0];
    return row ? clampNet(JSON.parse(row.v)) : { ...DEFAULT_NET };
  }

  ping() { this.bump(); return true; }
}
