# Game server

This server does two jobs. It runs the authoritative game engine, and it runs the background worker that matches imported songs to official previews.

The game engine: Browsers connect over a WebSocket. The server alone decides when rounds start and end, which song plays, whether an answer is right, and every score.

```
src/index.ts    HTTP (GET /health, POST /poke, POST /helper/*) + WebSocket upgrade on /ws, origin check, heartbeat
src/hub.ts      connections ↔ rooms: session check, rate limits, per-player views
src/engine.ts   one RoomEngine per open room: rounds, answers, scoring, snapshots
src/store.ts    Supabase (service_role) reads and writes
src/audio.ts    fresh preview links at play time (iTunes Lookup API)
src/matcher.ts  background matching of imported songs (queue in background_jobs)
src/helpers.ts  browser helpers: lend songs to a playlist owner's browser, verify what it found
scripts/        debugging aids: playlist-status.ts, try-match.ts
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
| `MATCH_STOREFRONTS` | iTunes stores searched when matching, in order. Default `US,IN`. |
| `MATCHING` | Set to `off` to run without the matching worker. |
| `MATCH_SEARCHES_PER_MINUTE` | iTunes searches a minute, 1 to 30. Default 20, the rate Apple documents. If Apple answers “too many requests”, the worker waits a minute and carries on. |

The web app finds the server via `NEXT_PUBLIC_GAME_SERVER_URL` (default `ws://localhost:4000`).

## How a game runs

1. The host presses Start. The server checks they're the host, that everyone is ready, and that the playlist has enough songs. It then picks the rounds and looks up fresh preview links (one iTunes call per game).
2. Each round sends the clip and the four options with a short lead-in (2 s before the first round, 1.2 s after that, with no visible countdown), so every browser has buffered the audio before `startsAt`. A player hears only the room's clip length while guessing; once they've answered, or the answer is revealed, the song carries on (looping the 30-second preview), then fades out over the last 3 seconds before the next clip, which starts at full volume. After the last round it fades out as the final scores appear. The answer timer runs from `startsAt` on the server clock. Browsers estimate their offset from that clock with ping/pong.
3. Answers are timestamped when they arrive. The round ends at the deadline, or as soon as every connected player has answered.
4. The reveal shows the song and each player's points. Only then are the round and its answers written to the readable game tables, so nobody can look the song up mid-round.
5. After the last round, results go to `game_results`. `record_game_stats` adds them to every player's lifetime stats.

The full room state, including the songs still to come, is snapshotted to `game_snapshots` after every change. That table has no user grants, so only this server can read it. After a restart the server reloads those snapshots and keeps the timers going. Browsers reconnect on their own and pick up where they were.

## Matching imported songs

Importing a playlist queues a job in `background_jobs`. The web app then calls `POST /poke`, so the worker starts at once (or a sleeping instance wakes up). The worker also checks the queue every 5 seconds. Once a minute it queues any playlist whose songs have been waiting too long.

- `claim_match_job` hands out one job at a time with `FOR UPDATE SKIP LOCKED` and a 2-minute lock, which the worker keeps renewing. If the worker dies, the lock runs out and the next claim resets the songs it left half-done.
- For each song the worker tries, in order:
  1. an accepted match for the same song;
  2. an accepted match for the same ISRC;
  3. a search of the iTunes catalogue in each storefront, scored with `scoreCandidate` from `packages/core`;
  4. if nothing is certain yet, the artist's own song list (Lookup API, up to 200 songs per storefront). Apple's search leaves out explicit recordings, so for many rap songs it only returns covers and karaoke; the artist's list still has the originals. Each artist's list is cached for 6 hours.
- "Look again" on a playlist sends its unavailable and needs-review songs through this again. Previews the owner ruled out stay ruled out.
- A score of 0.85 or more is accepted, 0.6 to 0.85 asks the playlist owner, and anything lower is "unavailable".
- A line like "A - B" might be "Artist - Title", so it is scored both ways round. If the swapped reading wins, the track moves to the right song record.
- Searches and lookups share one limit, `MATCH_SEARCHES_PER_MINUTE` (default 20). If Apple answers "too many requests", the worker waits a minute and tries again.
- `finish_match_job` closes a job only when no song in the playlist is still pending, so songs added during a run aren't lost. If the only songs left are lent to a browser, it keeps the job but locks it until the first lease runs out.
- The search and scoring code is in `packages/core/src/matching.ts`, shared with the browser helper.

### Browser helpers

While a playlist's owner has its page open, their browser searches Apple too, from its own address and so with its own allowance (about twice the speed overall). Both routes need the player's Supabase access token (`Authorization: Bearer …`) and an allowed `Origin`:

- `POST /helper/claim` with `{ playlistId }` lends up to 5 pending songs of a playlist the player owns, for 2 minutes (`claim_helper_tracks`; the database's clock decides). The matcher skips lent songs. Songs a browser already tried (`helper_checked`) and "A - B" lines that might be swapped are not lent; those stay with the server. A player holds at most 10 at a time.
- `POST /helper/submit` with `{ results: [{ trackId, appleId?, storefront? }] }` (at most 10). Only songs still lent to that player, still pending, in a playlist they own are looked at (`helper_leased_tracks`). The server looks every Apple id up again with one Lookup call per storefront, scores it against **its own** song record with `scoreCandidate`, skips ids the owner rejected, and saves through the matcher's own `saveOutcome`: 0.85 and up accepted, 0.6 to 0.85 kept for review. Anything else is handed back to the matcher, marked as tried by a browser.
- Each player may claim 12 times and submit 8 times a minute. The verification lookups share the matcher's rate limit.
- Browsers can't call any of the SQL functions or write the helper columns; `supabase/tests/schema.test.ts` checks this.
- "Look again" clears `helper_checked`, so browsers may help with those songs again.

## Deploying on Render (free)

`render.yaml` at the repo root describes the service. In the Render dashboard, create a Blueprint from the repo, then fill in `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `ALLOWED_ORIGINS` (your Vercel URL). Set the web app's `NEXT_PUBLIC_GAME_SERVER_URL` to `wss://<service>.onrender.com`.

Free instances sleep after 15 minutes without traffic, and the first connection after that takes about a minute. The lobby says so while it waits. Rooms that were mid-game are restored from their snapshots on wake.
