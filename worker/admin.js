// Admin auth + API. Password comes from the ADMIN_PASSWORD Worker secret only.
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
body{font:16px/1.4 system-ui,sans-serif;background:#f4f5f7;color:#222;display:grid;place-items:center;min-height:100vh;margin:0}
form,.box{background:#fff;padding:24px;border-radius:10px;box-shadow:0 2px 10px #0001;width:min(340px,90vw)}
input,button{font:inherit;width:100%;box-sizing:border-box;padding:10px;margin-top:8px;border-radius:6px;border:1px solid #bbb}
button{background:#2457c5;color:#fff;border:0;cursor:pointer}.err{color:#b00020}code{background:#eee;padding:2px 4px}
</style></head><body>${body}</body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

const loginForm = (msg = '') => page(`<form method="post" action="/admin/login">
<h2 style="margin-top:0">Kart Party admin</h2>${msg ? `<p class="err">${msg}</p>` : ''}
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
        if (!/^[A-Z]{4}$/.test(r.code || '')) return null;
        try {
          const s = await (await env.ROOM.get(env.ROOM.idFromName(r.code)).fetch('https://room/internal/status')).json();
          if (s.gone) { await statsStub.removeLive(r.code); return null; }
          return { ...r, ...s, live: true };
        } catch { return r; } // couldn't ask: show the last report
      }))).filter(Boolean);
      return json(d);
    }
    if (p === '/admin/api/races' && req.method === 'GET') return json({ races: await statsStub.adminRaces() });
    if (p === '/admin/api/ghost-delete' && req.method === 'POST') {
      const { track } = await req.json();
      return json({ ok: await statsStub.deleteGhost(String(track)) });
    }
    if (p === '/admin/api/race-delete' && req.method === 'POST') {
      const { id } = await req.json();
      return json({ ok: await statsStub.deleteRace(Number(id) | 0) });
    }
    if (p === '/admin/api/settings' && req.method === 'POST') return json({ settings: await statsStub.setSettings(await req.json()) });
    if (p === '/admin/api/room-opts' && req.method === 'POST') {
      const { code, opts } = await req.json();
      if (!/^[A-Z]{4}$/.test(code || '')) return json({ error: 'bad code' }, 400);
      const stub = env.ROOM.get(env.ROOM.idFromName(code));
      const r = await stub.fetch('https://room/internal/opts', { method: 'POST', body: JSON.stringify(opts || {}) });
      return json(await r.json());
    }
    if ((p === '/admin/api/room-start' || p === '/admin/api/kick') && req.method === 'POST') {
      const body = await req.json();
      if (!/^[A-Z]{4}$/.test(body.code || '')) return json({ error: 'bad code' }, 400);
      const stub = env.ROOM.get(env.ROOM.idFromName(body.code));
      const r = await stub.fetch(`https://room/internal/${p.endsWith('kick') ? 'kick' : 'start'}`, { method: 'POST', body: JSON.stringify({ slot: body.slot }) });
      return json(await r.json());
    }
    if (p === '/admin/api/close' && req.method === 'POST') {
      const { code } = await req.json();
      if (!/^[A-Z]{4}$/.test(code || '')) return json({ error: 'bad code' }, 400);
      const stub = env.ROOM.get(env.ROOM.idFromName(code));
      await stub.fetch('https://room/internal/close', { method: 'POST' });
      await statsStub.removeLive(code);
      return json({ ok: true });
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
