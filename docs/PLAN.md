# Guess the Song: audit and rebuild plan

_Phase 1 output · 2 December 2026 · branch `rebuild/plan`_

> Bring your playlist. Challenge your friends. Guess the song.

This document records what the current app does, what we keep, the decisions that are made, and the architecture and phases for the full platform. Nothing in it is built yet.

---

## 1. Audit of the current app (`main` @ `ef885c9`)

### What it is
- Plain HTML/CSS/JS front end with a hand-written router. There is no build step.
- One Node server (`server/index.mjs`) with zero dependencies. It serves the site and a JSON API.
- Hosted on Render free. Data is kept in JSON files that reset on every redeploy.
- 33 tests run with `node --test`. All pass.

### What works and is worth keeping
| Piece | File | Keep how |
|---|---|---|
| Server-authoritative room engine: phases, epochs that cancel stale timers, lead-in sync, late-answer and duplicate rejection, host handoff, reconnect to the same seat | `server/rooms.mjs` | Port to TypeScript in `apps/server`. Generalise for modes and typed answers. |
| Scoring: base points, speed tiers, streak multiplier, with a breakdown | `js/core/scoring.js` | Port as-is into `packages/core`. |
| Question building with similarity-weighted distractors, and a no-repeat song deck | `js/core/questions.js` | Port. Distractors are used in multiple-choice rooms. |
| Track-list parsing ("Title - Artist", numbered lists, tab exports) | `js/core/trackMatching.js` | Port. It powers paste import and CSV. |
| iTunes lookup/search helpers, and the 310 built-in songs pinned to iTunes ids | `js/core/itunes.js`, `js/data/*` | Port. The built-in songs become seed theme playlists. |
| Deezer playlist import (official public API) | `server/imports.mjs` | Keep and extend (see §3). |
| Input cleaning, rate limiting, CSP, static allow-list | `server/index.mjs` | Reuse the patterns. |
| Server tests including multiplayer end-to-end | `tests/*` | Port alongside the code. They are the safety net for the engine port. |

### Bugs, limits and compliance problems found
1. **Spotify import scrapes the embed page** (`parseSpotifyEmbed`) and plays the preview MP3s it finds there. This is not an official API, so it breaks the spec. **It will be removed.**
2. **Apple Music import scrapes the public playlist page** (`parseApplePlaylist`). This is also not official, so **it will be removed.**
3. **The handover says "Deezer gives no previews", which is wrong.** Deezer's public API returns a 30-second `preview` for most tracks. Deezer imports are slow (about 4 s per song) only because they are re-matched on iTunes, whose search allows about 20 calls a minute. That slowness is the "100 songs is slow" problem the spec describes.
4. Matching runs **in the browser**, one or two songs at a time. Closing the tab loses all progress, and nothing is cached across users.
5. Rooms live **only in memory**, so a restart or redeploy ends every game. There are no accounts, no persistent history, and the leaderboard is a JSON file that any client can post to (scores are validated, but still self-reported in solo).
6. Answers are multiple choice only. Only two room modes exist (Classic, Speed).
7. The 12 built-in songs that aren't pinned to an iTunes id are searched mid-game.

---

## 2. Decisions (made 2 December 2026)

| Topic | Decision |
|---|---|
| Stack | **Next.js + TypeScript + Tailwind + Lucide** web app on **Vercel**. **Supabase** for Postgres, Auth and Realtime (import progress). A long-running **Node/TypeScript game server and worker** on **Render free** runs rooms and matching jobs. |
| Answers | **The host picks per room:** multiple choice (4 options) or typed answers. Typed answers are checked on the server with fuzzy matching. |
| Imports | **Official sources only.** Spotify and Apple Music page scraping is removed. Spotify and Apple links get a clear explanation and a "how to export to CSV" guide. |
| Lyric Quiz | **Left out for now.** The mode registry leaves room to add it later if a licensed source turns up. |
| AI | None in the product. |

---

## 3. Providers: what's free and what each is used for

| Provider | Free? | Limits (verify at build time) | Used for |
|---|---|---|---|
| **iTunes Search / Lookup API** | Yes, no key | About 20 calls/min per IP. Lookup takes up to 200 ids per call. | Matching and 30 s previews (primary audio). Previews may be streamed, not stored. |
| **Deezer public API** | Yes, no key | About 50 requests per 5 s per IP | Playlist import, matching, and 30 s previews (second audio source). Preview URLs are signed and expire, so we **store the Deezer track id and fetch a fresh preview URL when the round starts.** |
| **YouTube Data API v3** | Yes, free Google Cloud key | 10,000 units/day. `playlistItems.list` costs 1 unit per 50 tracks; `search.list` costs 100. | **Playlist metadata import only.** YouTube's policies don't allow hiding the player or playing audio without the video, and the video would give the answer away. So YouTube tracks are matched to iTunes or Deezer audio, and `search.list` is never used for matching. |
| **Spotify Web API** | Since February 2026, developer-mode apps need the owner on **Premium** and allow 5 users | n/a | **Not used.** Spotify links show an explanation and a CSV export guide (for example via Exportify, which uses the user's own Spotify login). |
| **Apple Music API / MusicKit** | Needs the **paid** Apple Developer Program ($99/yr) | n/a | **Not used.** Apple Music links show an explanation and a CSV guide. |
| **User-uploaded audio** | Supabase Storage, 1 GB free | 1 GB total, 50 MB per file | Optional, for audio the uploader has rights to. They must confirm a rights checkbox. Clips are capped in size. |
| **Supabase Free** | Yes | 500 MB DB, 1 GB storage, 50k MAU, 200 concurrent Realtime connections, 2 free projects. **Paused after 7 days without activity** (unpause from the dashboard). | DB, Auth, RLS, Storage, Realtime for import progress |
| **Vercel Hobby** | Yes, **non-commercial only** (this project qualifies) | Serverless time limits, cron once a day | Web app and thin API routes |
| **Render Free** | Yes | Sleeps after 15 min idle (about 50 s cold start), 512 MB RAM, 750 h/month | Game server and matching worker |

**Consequence of Render's sleep:** the first room after a quiet spell takes about 50 s to start. The web app shows a "warming up the game server" state instead of failing. Matching jobs pause while the server sleeps and **resume from saved progress** on wake.

---

## 4. Architecture

```
            ┌──────────────── Browser (Next.js app) ────────────────┐
            │ pages · audio playback layer · Supabase JS (auth)     │
            └──────┬─────────────────────┬──────────────────────────┘
       HTTPS (RSC, │                     │ WebSocket (rooms) + REST
       API routes) │                     │ Supabase JWT on connect
                   ▼                     ▼
          ┌──────────────┐      ┌──────────────────────────────┐
          │ Vercel        │      │ Render: game server + worker │
          │ Next.js       │      │  • room engine (authoritative)│
          │ (UI, CRUD via │      │  • import/match job runner    │
          │  Supabase RLS)│      │  • provider adapters          │
          └──────┬───────┘      └──────────────┬───────────────┘
                 │  anon key + user JWT         │ service-role key (server only)
                 ▼                              ▼
          ┌──────────────────── Supabase ───────────────────────┐
          │ Postgres (RLS) · Auth · Storage · Realtime (jobs)    │
          └──────────────────────────────────────────────────────┘
```

### Repository layout (npm workspaces)
```
apps/web        Next.js 15 app router, TS, Tailwind, Lucide
apps/server     Node game server + job worker (TS, `ws` for WebSockets)
packages/core   shared, pure, unit-tested: scoring, modes, answer checking,
                string normalisation + similarity, unified song types, CSV parsing
supabase/       SQL migrations, RLS policies, seed (built-in theme playlists)
legacy/         the current vanilla app, kept runnable until the new web app reaches parity
```

### Who decides what
- **Server decides:** round order, which song plays, deadlines, answer correctness, scores, lives, teams, final stats. Clients send only "my answer is X", and the server timestamps it.
- **Clients decide:** nothing that affects scores. The correct answer isn't sent until the reveal. Typed answers are never checked in the browser.
- **Stats** (`player_stats`) are written only by the server, using the service role, when a game finishes. RLS makes them read-only for everyone else.

### Room engine
- Rooms run in memory on the game server for speed, with a **snapshot in Postgres on every phase change** (`game_rooms.state`). After a restart the server reloads active rooms, and reconnecting players get their seat and current state back.
- Phases: `lobby → starting → round(question) → reveal → … → final`. Epoch counters cancel stale timers, as today.
- Sync: the server sends `startsAt` a few seconds ahead plus its clock. Clients offset by the measured skew and buffer audio during the lead-in. If audio isn't ready at `startsAt`, it starts late and the player's answer window is **still measured from `startsAt`**. That is fair to everyone, and the UI says so.
- A player who joins mid-game is seated and plays from the next round. Score starts at 0, or in Elimination they join as a spectator.

### Game modes: one engine with mode rules
Each mode is an object implementing `onAnswer`, `onRoundEnd`, `isGameOver`, `rank`:
| Mode | Rule |
|---|---|
| **Classic** | Points for a correct answer, plus an optional speed bonus and streak multiplier (the current scoring). |
| **Race** | The first correct answer gets `firstPoints`, later correct answers get `laterPoints`. Answers stay open until the deadline. Typed answers allow retries; multiple choice gets one try. |
| **Elimination** | `lives` (configurable). A wrong or missing answer costs a life. At 0 lives the player becomes a spectator. Last player standing wins; if several survive the final round, the highest score wins. |
| **Team** | Manual or automatic (balanced) team assignment in the lobby. The team score is the sum of its members' scores. Results show team and individual scores. |
| **Theme Challenge** | Not a separate rule set. It is playlist tagging (Bollywood, anime, decades…) plus seed theme playlists from the 310 built-in songs. It works with any mode. |
| ~~Lyric Quiz~~ | Deferred (see §2). |

### Answer checking (typed mode, no AI)
Normalise both strings: lowercase, strip accents and punctuation, collapse spaces, and drop `(feat. …)`, `[Remix]`, ` - Remastered 2011`, `(From "Movie")` and similar suffixes. Accept when:
- the normalised strings are equal, **or**
- Damerau-Levenshtein similarity ≥ 0.85 (length-scaled), **or**
- the guess equals a configured alias (alternate titles saved on the song).

Unit-test this with a table of real cases.

### Audio playback layer
`AudioSource` adapters declare their capabilities: `{ seek, randomStart, maxSnippetSec, needsFreshUrl }`.
- `itunes-preview`: 30 s clip. Seek is supported within the clip, so the random start is limited to 0–(30 − snippet).
- `deezer-preview`: 30 s clip, same capabilities. Needs a fresh URL at round start.
- `upload`: our own storage, so a full seek is possible.

Room settings only offer snippet lengths and start points that every track in the playlist supports. A track with no playable source is skipped, and the lobby shows how many are playable.

---

## 5. Database (Supabase Postgres)

Auth users live in `auth.users`. Other tables are in `public`, all with RLS enabled.

| Table | Key columns | Notes |
|---|---|---|
| `profiles` | `id → auth.users`, `username` unique, `avatar_url` | Created by a trigger on signup |
| `songs` | `id`, `title`, `artist`, `album`, `artwork_url`, `duration_ms`, `isrc`, `norm_key` unique | Reused across playlists. `norm_key` = normalised title + main artist. |
| `song_external_ids` | `song_id`, `provider`, `external_id`, `url` (unique on provider + external_id) | Spotify, YouTube, Deezer, iTunes ids, kept for exact re-matching |
| `audio_matches` | `song_id`, `provider`, `provider_track_id`, `score`, `status`, `reason` | One accepted match per song, plus candidates for review. **Doubles as the global match cache.** |
| `playlists` | `id`, `owner_id`, `title`, `source_provider`, `source_url`, `tags[]`, `visibility` | Themes are tags |
| `playlist_tracks` | `playlist_id`, `song_id`, `position`, `status` | Statuses: `pending / searching / matched / playable / unavailable / failed / needs_review` |
| `background_jobs` | `id`, `kind`, `playlist_id`, `status`, `total`, `processed`, `playable`, `unavailable`, `attempts`, `locked_until`, `error` | Progress is pushed to the browser through Realtime |
| `game_rooms` | `code` unique, `host_id`, `settings` jsonb, `phase`, `state` jsonb, `updated_at` | Snapshot for crash recovery |
| `game_players` | `room_id`, `user_id` (nullable for guests), `display_name`, `team`, `lives`, `seat_token_hash` | |
| `game_rounds` | `room_id`, `number`, `song_id`, `starts_at`, `ends_at` | |
| `player_answers` | `round_id`, `player_id`, `answer`, `correct`, `elapsed_ms`, `points` | Unique on round + player, plus an attempt number for Race retries |
| `game_results` | `room_id`, `player_id`, `final_score`, `rank`, `won` | Written once at `final` |
| `player_stats` | `user_id`, games, wins, total points, correct, answered, total response ms, best score | Updated by the server only. Leaderboards read from here. |
| `friendships` | `user_id`, `friend_id`, `status` | For the friends leaderboard |

The spec's `GameScores` and `GameHistory` are covered by `game_results` together with `game_rounds` and `player_answers`.

**RLS summary:** users read and write their own playlists and tracks. Public or shared playlists are readable by everyone. `songs` and `audio_matches` are readable by everyone and written only by the server. Game tables and stats are readable by participants (stats by everyone) and written only by the server.

---

## 6. Import and matching pipeline

```
paste link / upload CSV
   → detect provider → provider importer (YouTube / Deezer / CSV / paste)
   → upsert songs (dedupe by external id, then norm_key) + playlist_tracks(status=pending)
   → show the track list immediately                      ← target: 100 tracks < 15 s
   → enqueue background_jobs(kind=match)
worker (game server process):
   claim job (UPDATE … SET locked_until … WHERE … FOR UPDATE SKIP LOCKED)
   for each pending track, bounded concurrency per provider:
      1. cache hit in audio_matches?             → done, no API call
      2. exact id path (Deezer id, iTunes id)    → playable
      3. Deezer search  (fast: ~10 req/s budget) → score candidates
      4. iTunes search  (slow: ~20/min budget)   → only if Deezer had nothing good
      score ≥ 0.9 → playable · 0.7–0.9 → needs_review · below → unavailable(reason)
      persist each track's result as it's decided, update job counters
   on 429/5xx: exponential backoff with jitter, a shared per-provider token bucket
```

- **Scoring candidates:** a weighted mix of title similarity and artist similarity (main artist plus featured artists split on `feat. / & / , / x`). Penalties for a remix, live or karaoke tag the source doesn't have. A duration within ±3 s adds a bonus. An exact ISRC match is accepted outright.
- **Speed:** Deezer handles most tracks in seconds, so a 100-track playlist should be mostly playable in under a minute. iTunes is the slow fallback, and its limit is respected.
- **Resumable:** progress lives in Postgres, so the user can close the tab and a restart picks up where it left off.
- **Review UI:** tracks that need review show the top 3 candidates with an audio preview. The user accepts one or marks the track unavailable. "Retry failed" re-queues those tracks.

**CSV format:** a header row with `title, artist[, album][, url_or_id]`. Column names are matched case-insensitively, and common Spotify-export column names are recognised. Rows are validated and the user gets a per-row error report.

---

## 7. Pages

Landing · Login/Register · Dashboard · Create game · Join game · Lobby · Gameplay · Results · Playlist importer · Playlist library (with track detail and review) · Profile · Leaderboards · Settings.

Design direction: dark-first, keeping the current "fun" violet energy rather than a generic dashboard. A design pass comes before page work in Phase 2.

---

## 8. Phases

Each phase ends with tests passing and a working app. The legacy app stays deployable until Phase 3 reaches parity.

| Phase | Deliverable | Done when |
|---|---|---|
| **1. Audit and plan** | This document | Approved |
| **2. Foundation** | Monorepo, `packages/core` (port of scoring, questions and parsing, plus tests), Supabase schema, RLS and migrations, Next.js shell with design system, auth, dashboard, playlist library CRUD, room create/join REST | You can sign up, see the dashboard, create a manual playlist, and create and join a room code |
| **3. Engine and multiplayer** | TypeScript room engine on WebSockets, lobby (ready, kick, settings), Classic in MC and typed modes, snapshots and reconnect, gameplay and results UI | 3+ browser players finish a game. Refresh mid-round restores state. Server restart restores the room. |
| **4. Importing** | Unified song format, YouTube and Deezer importers, CSV and paste, Spotify/Apple explanation flow | 100-track Deezer and YouTube playlists list in under 15 s |
| **5. Matching** | Job worker, cache, rate-limit buckets, scoring, review UI, playback adapters | 100-track import is resumable, and statuses are correct for unavailable tracks |
| **6. Modes** | Race, Elimination, Team, theme tags and seed theme playlists | Each mode has engine tests and a manual multi-player run |
| **7. Profiles and leaderboards** | Stats on game finish, profile, history, global and friends leaderboards | Stats can't be changed from the client (verified by an RLS test) |
| **8. Hardening** | Security review, load test (several rooms at once), mobile pass, deploy docs | Checklist in the spec's §15 Phase 8 passes |

---

## 9. What you'll need to set up (all free)

1. A **Supabase** project. Send me the project URL and anon key; the service-role key goes only into Render's environment, never into chat or the web app.
2. A **Vercel** account connected to the GitHub repo (Hobby plan).
3. The existing **Render** service, repointed at `apps/server` in Phase 3.
4. A **Google Cloud** project with *YouTube Data API v3* enabled and an API key (free) for Phase 4.

I can't create these accounts for you. I'll give step-by-step instructions when each one is needed.

## 10. Open risks
- Supabase free projects pause after 7 days without activity. A paused project means the app is down until you unpause it in the dashboard.
- iTunes and Deezer preview availability varies by region and by track, and some tracks will be unavailable from both.
- Deezer's and Apple's API terms allow personal, non-commercial use as far as we can tell. Re-check them before deploying publicly.
- Render's cold start affects the first game after a quiet spell.
