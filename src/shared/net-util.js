// Small helpers shared by browser pages.

export function wsUrl(path) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}${path}`;
}

/** Local clock time at which the Cloudflare free plan resets (00:00 UTC), e.g. "01:00". */
export function resetTimeLocal() {
  const n = new Date();
  const reset = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1));
  return reset.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function limitMessage() {
  return `Daily free limit reached, try again after ${resetTimeLocal()} local time`;
}

/** After a WebSocket failure, ask the Worker whether the Durable Objects daily limit is the cause. */
export async function checkDailyLimit() {
  try {
    const r = await fetch('/api/health', { cache: 'no-store' });
    if (r.ok) return false;
    const j = await r.json().catch(() => ({}));
    return !!j.limit;
  } catch { return false; }
}

export function backoffMs(attempt) {
  const base = Math.min(8000, 500 * 2 ** attempt);
  return base * (0.75 + Math.random() * 0.5);
}

export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
};

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
