// Worker entry: routing. Static files are served by Workers static assets *without* invoking this
// code (free and unlimited); this code only runs for /ws/*, /api/*, /admin* and paths with no matching file.
import { ROOM_CODE_RE, RESERVED_CODES } from '../src/shared/config.js';
import { handleAdmin } from './admin.js';
import { TRACK_INFO } from '../src/shared/results.js';
export { Room } from './room.js';
export { Stats } from './stats.js';

const isLimitError = (e) => /exceeded|limit|free tier|quota/i.test(String(e?.message || e));

function validCode(raw) {
  const code = String(raw || '').toUpperCase();
  return ROOM_CODE_RE.test(code) && !RESERVED_CODES.has(code) ? code : null;
}

function notFoundPage() {
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Not found</title><body style="font:18px system-ui;background:#141a2e;color:#fff;display:grid;place-items:center;min-height:90vh;text-align:center">
<div><h1>Page not found</h1><p>To join a game, scan the QR code on the TV<br>or type the address shown there.</p></div></body>`,
  { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    const stats = () => env.STATS.get(env.STATS.idFromName('global'));

    if (p.startsWith('/ws/')) {
      const code = validCode(p.slice(4));
      if (!code) return new Response('Bad room code', { status: 404 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const headers = new Headers(req.headers);
      headers.set('X-Room-Code', code);
      try {
        return await env.ROOM.get(env.ROOM.idFromName(code)).fetch(new Request(req, { headers }));
      } catch (e) {
        return new Response(isLimitError(e) ? 'daily_limit' : 'room_error', { status: isLimitError(e) ? 429 : 502 });
      }
    }

    // Join screen: taken colours in a room (one Room request; the phone asks when the screen opens and every few seconds).
    if (p === '/api/room') {
      const code = validCode(url.searchParams.get('code') || '');
      if (!code) return Response.json({ ok: false }, { status: 404 });
      const uuid = String(url.searchParams.get('uuid') || '').slice(0, 64);
      try {
        const r = await env.ROOM.get(env.ROOM.idFromName(code)).fetch(`https://room/internal/colors?uuid=${encodeURIComponent(uuid)}`);
        return Response.json(await r.json(), { headers: { 'Cache-Control': 'no-store' } });
      } catch (e) {
        return Response.json({ ok: false, error: isLimitError(e) ? 'daily_limit' : 'room_error' }, { status: 503 });
      }
    }

    if (p === '/api/config') {
      return Response.json({ publicUrl: env.PUBLIC_URL || '' }, { headers: { 'Cache-Control': 'no-store' } });
    }

    // Called by clients only after a WebSocket fails, to tell "daily free limit reached" apart from network trouble.
    if (p === '/api/health') {
      try {
        await stats().ping();
        return Response.json({ ok: true });
      } catch (e) {
        return Response.json({ ok: false, limit: isLimitError(e) }, { status: 503 });
      }
    }

    // Saved results for the public /results page. Cached for 30 s at the edge so a busy page costs at most
    // two Durable Object requests a minute per track/lap combination.
    if (p === '/api/results') {
      const track = TRACK_INFO[url.searchParams.get('track')] ? url.searchParams.get('track') : 'meadow';
      const laps = Math.max(1, Math.min(9, parseInt(url.searchParams.get('laps'), 10) || 3));
      const key = new Request(`${url.origin}/api/results?track=${track}&laps=${laps}`);
      const cache = caches.default;
      const hit = await cache.match(key);
      if (hit) return hit;
      try {
        const res = Response.json(await stats().publicResults(track, laps), { headers: { 'Cache-Control': 'public, max-age=30' } });
        await cache.put(key, res.clone());
        return res;
      } catch (e) {
        return Response.json({ error: isLimitError(e) ? 'daily_limit' : 'unavailable' }, { status: 503 });
      }
    }

    // The record lap's ghost for a track (cached 60 s at the edge).
    if (p === '/api/ghost') {
      const track = TRACK_INFO[url.searchParams.get('track')] ? url.searchParams.get('track') : null;
      if (!track) return Response.json({ error: 'unknown_track' }, { status: 404 });
      const key = new Request(`${url.origin}/api/ghost?track=${track}`);
      const hit = await caches.default.match(key);
      if (hit) return hit;
      try {
        const res = Response.json({ ghost: await stats().getGhost(track) }, { headers: { 'Cache-Control': 'public, max-age=60' } });
        await caches.default.put(key, res.clone());
        return res;
      } catch (e) {
        return Response.json({ error: isLimitError(e) ? 'daily_limit' : 'unavailable' }, { status: 503 });
      }
    }

    if (p === '/admin' || p.startsWith('/admin/')) {
      try {
        return await handleAdmin(req, env, url, stats());
      } catch (e) {
        if (isLimitError(e)) return new Response('The daily free Durable Objects limit has been reached, so the admin data cannot be read until 00:00 UTC. Check the Cloudflare dashboard for official numbers.', { status: 503 });
        throw e;
      }
    }

    // /{ROOMCODE} -> phone controller (exactly 4 letters from the room alphabet, case-insensitive).
    const m = p.match(/^\/([A-Za-z]{4})\/?$/);
    if (m && validCode(m[1])) {
      // Pass the asset response through unchanged: a 304 (browser revalidation on reload) must stay a 304.
      return env.ASSETS.fetch(new Request(new URL('/controller', url), req));
    }

    return notFoundPage();
  },
};
