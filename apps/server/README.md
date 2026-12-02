# Game server

The authoritative game engine. Browsers connect over a WebSocket. The server alone decides when rounds start and end, which song plays, whether an answer is right, and every score.

```
src/index.ts    HTTP (GET /health) + WebSocket upgrade on /ws, origin check, heartbeat
src/hub.ts      connections ↔ rooms: sign-in check, rate limits, per-player views
src/engine.ts   one RoomEngine per open room: rounds, answers, scoring, snapshots
src/store.ts    Supabase (service_role) reads and writes
src/audio.ts    fresh preview links from the iTunes Lookup API
test/           engine tests with a hand-driven clock and an in-memory store
```

It runs TypeScript directly on Node 22.18 or newer (type stripping), so there's no build step.

## Run it

```bash
npm run dev            # from the repo root: web app + game server
npm run dev:server     # just this server, on http://localhost:4000
npm test -w server
```

Locally it reads the Supabase settings from `apps/web/.env.local`. It needs:

| Variable | What |
|---|---|
| `SUPABASE_URL` | Project URL. Falls back to `NEXT_PUBLIC_SUPABASE_URL`. |
| `SUPABASE_SECRET_KEY` | The secret key (`sb_secret_…`). Server-only, never in the browser. |
| `ALLOWED_ORIGINS` | Sites allowed to connect, comma-separated. `*.` matches one subdomain level. Default: `http://localhost:3000,http://127.0.0.1:3000,http://*.localhost:3000`. |
| `PORT` | Default 4000. Render sets it for you. |

The web app finds the server via `NEXT_PUBLIC_GAME_SERVER_URL` (default `ws://localhost:4000`).

## How a game runs

1. The host presses Start. The server checks they're the host, that everyone is ready, and that the playlist has enough songs. It then picks the rounds and looks up fresh preview links (one iTunes call per game).
2. Each round sends the clip and the four options with a short lead-in, so every browser has buffered the audio before `startsAt`. The answer timer runs from `startsAt` on the server clock. Browsers estimate their offset from that clock with ping/pong.
3. Answers are timestamped when they arrive. The round ends at the deadline, or as soon as every connected player has answered.
4. The reveal shows the song and each player's points. Only then are the round and its answers written to the readable game tables, so nobody can look the song up mid-round.
5. After the last round, results go to `game_results`. `record_game_stats` adds them to lifetime stats for account holders (guests get none).

The full room state, including the songs still to come, is snapshotted to `game_snapshots` after every change. That table has no user grants, so only this server can read it. After a restart the server reloads those snapshots and keeps the timers going. Browsers reconnect on their own and pick up where they were.

## Deploying on Render (free)

`render.yaml` at the repo root describes the service. In the Render dashboard, create a Blueprint from the repo, then fill in `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `ALLOWED_ORIGINS` (your Vercel URL). Set the web app's `NEXT_PUBLIC_GAME_SERVER_URL` to `wss://<service>.onrender.com`.

Free instances sleep after 15 minutes without traffic, and the first connection after that takes about a minute. The lobby says so while it waits. Rooms that were mid-game are restored from their snapshots on wake.
