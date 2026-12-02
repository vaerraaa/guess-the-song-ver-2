// Guess the Song game server: HTTP health check + WebSocket rooms.
//   npm run dev -w server      (reads apps/web/.env.local for the Supabase keys)

import { createServer } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { WebSocketServer } from 'ws';
import { Hub } from './hub.ts';
import { originAllowed, parseOrigins } from './origins.ts';
import { createSupabaseStore } from './store.ts';

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY ?? '';
const PORT = Number(process.env.PORT ?? 4000);
// Comma-separated. A `*.` entry matches one subdomain level, e.g. http://*.localhost:3000.
const ALLOWED_ORIGINS = parseOrigins(process.env.ALLOWED_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000,http://*.localhost:3000');
const isAllowed = (origin: string | undefined) => originAllowed(origin, ALLOWED_ORIGINS);

if (!SUPABASE_URL || !SECRET_KEY) {
  console.error('Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SECRET_KEY. See apps/server/README.md.');
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

/** A Supabase access token → its user id, verified against the project's signing keys. */
async function verifyToken(token: string): Promise<string | null> {
  if (token.length > 8_000) return null;
  const { data, error } = await db.auth.getClaims(token);
  const sub = data?.claims?.sub;
  return !error && typeof sub === 'string' ? sub : null;
}

const hub = new Hub(createSupabaseStore(db), verifyToken);

const http = createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && isAllowed(origin)) res.setHeader('access-control-allow-origin', origin);
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, ...hub.stats }));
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

http.listen(PORT, () => {
  console.log(`Game server on http://localhost:${PORT} (rooms restored: ${restored}; origins: ${ALLOWED_ORIGINS.join(', ')})`);
});

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(sweeper);
  hub.closeAll();
  http.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
