// Guess the Song game server: HTTP health check + WebSocket rooms.
//   npm run dev -w server      (reads apps/web/.env.local for the Supabase keys)

import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import { lookupItunesTracks } from '@gts/core';
import { createClient } from '@supabase/supabase-js';
import { WebSocketServer } from 'ws';
import { Helpers, createHelperStore, readJson, sendJson } from './helpers.ts';
import { Hub } from './hub.ts';
import { Matcher } from './matcher.ts';
import { originAllowed, parseOrigins } from './origins.ts';
import { createSupabaseStore } from './store.ts';

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY ?? '';
const PORT = Number(process.env.PORT ?? 4000);
// Comma-separated. A `*.` entry matches one subdomain level, e.g. http://*.localhost:3000.
const ALLOWED_ORIGINS = parseOrigins(process.env.ALLOWED_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000,http://*.localhost:3000');
// iTunes storefronts searched in turn when matching imported songs.
const MATCH_STOREFRONTS = (process.env.MATCH_STOREFRONTS ?? 'US,IN')
  .split(',')
  .map((s) => s.trim().toUpperCase())
  .filter((s) => /^[A-Z]{2}$/.test(s));
const MATCHING = process.env.MATCHING !== 'off';
// iTunes searches per minute. Apple documents roughly 20; if it pushes back, the matcher waits a minute.
const MATCH_SEARCHES_PER_MINUTE = Math.min(30, Math.max(1, Number(process.env.MATCH_SEARCHES_PER_MINUTE) || 20));
const isAllowed = (origin: string | undefined) => originAllowed(origin, ALLOWED_ORIGINS);

if (!SUPABASE_URL || !SECRET_KEY) {
  console.error('Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SECRET_KEY. See apps/server/README.md.');
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

/** A Supabase access token → its user id, verified against the project's signing keys. */
async function verifyToken(token: string): Promise<string | null> {
  if (token.length > 8_000) return null;
  try {
    const { data, error } = await db.auth.getClaims(token);
    const sub = data?.claims?.sub;
    return !error && typeof sub === 'string' ? sub : null;
  } catch {
    return null; // malformed token
  }
}

const hub = new Hub(createSupabaseStore(db), verifyToken);
const storefronts = MATCH_STOREFRONTS.length ? MATCH_STOREFRONTS : ['US'];
const matcher = new Matcher(db, { storefronts, searchesPerMinute: MATCH_SEARCHES_PER_MINUTE });
// Owners' browsers help match their playlists; every find is checked again here (helpers.ts).
const helpers = new Helpers({
  store: createHelperStore(db),
  storefronts,
  lookup: (ids, storefront) => matcher.limited(() => lookupItunesTracks(ids, storefront)),
  save: (track, outcome) => matcher.saveOutcome(track, outcome),
});

/** /helper/claim and /helper/submit: signed-in players on an allowed site only. */
async function helperRoute(req: IncomingMessage, res: ServerResponse, kind: 'claim' | 'submit') {
  const auth = req.headers.authorization ?? '';
  const userId = auth.startsWith('Bearer ') ? await verifyToken(auth.slice(7)) : null;
  if (!userId) return sendJson(res, { status: 401, body: { error: 'sign in' } });
  const body = await readJson(req, 16 * 1024);
  if (body === null) return sendJson(res, { status: 400, body: { error: 'body' } });
  sendJson(res, kind === 'claim' ? await helpers.claim(userId, body) : await helpers.submit(userId, body));
}

const http = createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && isAllowed(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'origin');
  }
  const helper = req.url === '/helper/claim' ? 'claim' : req.url === '/helper/submit' ? 'submit' : null;
  if (helper) {
    if (!origin || !isAllowed(origin)) {
      res.writeHead(403).end();
      return;
    }
    if (req.method === 'OPTIONS') {
      res
        .writeHead(204, {
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-max-age': '600',
        })
        .end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    helperRoute(req, res, helper).catch((error) => {
      console.error(`[helpers] ${helper} failed`, error);
      if (!res.headersSent) sendJson(res, { status: 500, body: { error: 'server' } });
    });
    return;
  }
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    const m = matcher.status();
    res.end(
      JSON.stringify({
        ok: true,
        ...hub.stats,
        matching: MATCHING ? (m.busy ? 'busy' : 'idle') : 'off',
        // Seconds since the worker last finished a song, and left of a pause Apple asked for.
        matchingQuietSec: Math.round(m.quietMs / 1000),
        matchingPausedSec: Math.round(m.pausedForMs / 1000),
      }),
    );
    return;
  }
  // The web app pokes this after an import so matching starts at once (and a sleeping free
  // instance wakes up). It only makes the worker look for queued jobs, so it needs no auth.
  if (req.url === '/poke' && (req.method === 'POST' || req.method === 'GET')) {
    if (MATCHING) matcher.poke();
    res.writeHead(204, { 'cache-control': 'no-store' }).end();
    return;
  }
  res.writeHead(404).end();
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 4 * 1024,
});

http.on('upgrade', (req, socket, head) => {
  const origin = (req.headers.origin ?? '').replace(/\/$/, '');
  if (!req.url?.startsWith('/ws') || !isAllowed(origin)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const alive = { value: true };
    ws.on('pong', () => (alive.value = true));
    (ws as unknown as { alive: typeof alive }).alive = alive;
    hub.accept(ws);
  });
});

// Drop dead connections (and keep proxies from timing out idle ones).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    const alive = (ws as unknown as { alive?: { value: boolean } }).alive;
    if (alive && !alive.value) {
      ws.terminate();
      continue;
    }
    if (alive) alive.value = false;
    ws.ping();
  }
}, 25_000);
const sweeper = setInterval(() => void hub.sweep(), 60_000);

const restored = await hub.restore().catch((error) => {
  console.error('Couldn’t restore rooms', error);
  return 0;
});

if (MATCHING) matcher.start();

http.listen(PORT, () => {
  console.log(
    `Game server on http://localhost:${PORT} (rooms restored: ${restored}; origins: ${ALLOWED_ORIGINS.join(', ')}; matching: ${MATCHING ? `${MATCH_STOREFRONTS.join(', ')} at ${MATCH_SEARCHES_PER_MINUTE}/min` : 'off'})`,
  );
});

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(sweeper);
  matcher.stop();
  hub.closeAll();
  http.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
