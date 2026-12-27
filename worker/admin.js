// Admin auth + API. Password comes from the ADMIN_PASSWORD Worker secret only.
import { ROOM_CODE_RE } from '../src/shared/config.js';

const COOKIE = 'kp_admin';
const SESSION_SECONDS = 7 * 24 * 3600;
const enc = new TextEncoder();

function b64url(buf) {
  let s = btoa(String.fromCharCode(...new Uint8Array(buf)));
  return s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode('kart-party-admin-v1:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
async function sign(secret, data) {
  return b64url(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(data)));
}

// Constant-time comparison: hash both sides to equal length first, then timingSafeEqual.
async function safeEqual(a, b) {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

function getCookie(req, name) {
  const h = req.headers.get('Cookie') || '';
  for (const part of h.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

async function isAuthed(req, env) {
  const v = getCookie(req, COOKIE);
  if (!v || !env.ADMIN_PASSWORD) return false;
  const [exp, sig] = v.split('.');
  if (!exp || !sig || Number(exp) * 1000 < Date.now()) return false;
  return safeEqual(sig, await sign(env.ADMIN_PASSWORD, 'session.' + exp));
}

const page = (body, status = 200) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Kart Party admin</title><style>
body{font:17px/1.45 system-ui,sans-serif;background:#ecebe6;color:#17181c;display:grid;place-items:center;min-height:100vh;margin:0}
form,.box{background:#2a2c31;color:#fff;padding:28px;border-radius:8px;width:min(340px,82vw)}h2{margin:0 0 16px;font-size:26px;font-weight:900;font-style:italic}
input,button{font:inherit;width:100%;box-sizing:border-box;padding:12px;margin-top:8px;border-radius:6px;border:2px solid transparent}
input{background:#fff;color:#17181c}button{background:#f6b81a;color:#17181c;font-weight:700;margin-top:16px;cursor:pointer}
input:focus-visible,button:focus-visible{outline:3px solid #fff;outline-offset:2px}.err{color:#ffb4ab}code{background:#0004;padding:2px 4px}
</style></head><body>${body}</body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

const loginForm = (msg = '') => page(`<form method="post" action="/admin/login">
<h2>Kart Party admin</h2>${msg ? `<p class="err">${msg}</p>` : ''}
<label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
<button type="submit">Log in</button></form>`, msg ? 401 : 200);

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function handleAdmin(req, env, url, statsStub) {
  const p = url.pathname;
  if (!env.ADMIN_PASSWORD) {
    return page(`<div class="box"><h2>Admin is not set up</h2><p>Set the password with
      <code>npx wrangler secret put ADMIN_PASSWORD</code> (or put it in <code>.dev.vars</code> for local dev), then reload.</p></div>`, 503);
  }

  if (p === '/admin/login' && req.method === 'POST') {
    const ip = req.headers.get('CF-Connecting-IP') || 'local';
    if (!(await statsStub.loginAllowed(ip))) return loginForm('Too many failed attempts. Wait 15 minutes and try again.');
    const form = await req.formData();
    const ok = await safeEqual(form.get('password') || '', env.ADMIN_PASSWORD);
    if (!ok) { await statsStub.loginFailed(ip); return loginForm('Wrong password.'); }
    const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
    const value = `${exp}.${await sign(env.ADMIN_PASSWORD, 'session.' + exp)}`;
    return new Response(null, { status: 303, headers: {
      Location: '/admin',
      'Set-Cookie': `${COOKIE}=${value}; Path=/admin; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`,
    } });
  }

  if (p === '/admin/logout' && req.method === 'POST') {
    return new Response(null, { status: 303, headers: { Location: '/admin', 'Set-Cookie': `${COOKIE}=; Path=/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict` } });
  }

  const authed = await isAuthed(req, env);
  if (p.startsWith('/admin/api/')) {
    if (!authed) return json({ error: 'unauthorized' }, 401);
    // Mutating calls must be JSON POSTs (SameSite=Strict cookie + JSON content type blocks cross-site forms).
    if (req.method === 'POST' && !(req.headers.get('Content-Type') || '').includes('application/json')) return json({ error: 'bad content type' }, 415);

    if (p === '/admin/api/dashboard' && req.method === 'GET') {
      // The rooms list comes from the rooms' reports; each room is then asked for its live status, so
      // "TV connected" and the players are current, and rooms that are gone are dropped.
      const d = await statsStub.dashboard();
      d.live = (await Promise.all(d.live.slice(0, 30).map(async (r) => {
        if (!ROOM_CODE_RE.test(r.code || '')) return null;
        try {
          const s = await (await env.ROOM.get(env.ROOM.idFromName(r.code)).fetch('https://room/internal/status')).json();
          if (s.gone) { await statsStub.removeLive(r.code); return null; }
          return { ...r, ...s, live: true };
        } catch { return r; } // couldn't ask: show the last report
      }))).filter(Boolean);
      return json(d);
    }
    if (p === '/admin/api/results' && req.method === 'GET') return json(await statsStub.adminResults());

    const room = (code) => (ROOM_CODE_RE.test(code || '') ? env.ROOM.get(env.ROOM.idFromName(code)) : null);
    // Live view of one room (a WebSocket the page only listens to). Only our own page may open it.
    if (p === '/admin/api/live') {
      const stub = room(url.searchParams.get('code'));
      if (!stub) return json({ error: 'bad code' }, 400);
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected websocket' }, 426);
      if (req.headers.get('Origin') !== url.origin) return json({ error: 'bad origin' }, 403);
      return stub.fetch(new Request('https://room/internal/live', req));
    }

    if (req.method === 'POST') {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'bad request' }, 400);
      switch (p) {
        case '/admin/api/room': { // one command for one room, see Room.command
          const stub = room(body.code);
          if (!stub) return json({ error: 'bad code' }, 400);
          const r = await (await stub.fetch('https://room/internal/command', { method: 'POST', body: JSON.stringify(body) })).json();
          if (r.error === 'gone' || body.action === 'close') await statsStub.removeLive(body.code);
          return json(r);
        }
        case '/admin/api/settings': return json({ settings: await statsStub.setSettings(body) });
        case '/admin/api/room-defaults': return json({ roomDefaults: await statsStub.setRoomDefaults(body) });
        case '/admin/api/race-delete': return json({ ok: await statsStub.deleteRace(Number(body.id) | 0) });
        case '/admin/api/cup-delete': return json({ ok: await statsStub.deleteCup(Number(body.id) | 0) });
        case '/admin/api/ghost-delete': return json({ ok: await statsStub.deleteGhost(String(body.track)) });
        case '/admin/api/problems-clear': return json({ ok: await statsStub.clearProblems() });
      }
    }
    return json({ error: 'not found' }, 404);
  }

  if (!authed) return loginForm();
  // Serve the built admin page (only after login).
  const res = await env.ASSETS.fetch(new Request(new URL('/admin/', url), req));
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  out.headers.set('X-Robots-Tag', 'noindex');
  return out;
}
