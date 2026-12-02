# Guess the Song v2

> Bring your playlist. Challenge your friends. Guess the song.

A multiplayer music quiz. Players join a room with a 5-letter code, hear a 30-second-preview clip, and race to name it.
Version 2 rebuilds [v1](../guess-the-song) on Next.js and Supabase, reusing v1's game logic and its 310 songs.
The plan and its decisions are in [docs/PLAN.md](docs/PLAN.md).

Personal, non-commercial project. No AI features. Everything runs on free tiers.

## Status

| Phase | State |
|---|---|
| 1. Audit and plan | Done: [docs/PLAN.md](docs/PLAN.md) |
| 2. Foundation: accounts, dashboard, playlists, rooms and lobby | Done |
| 3. Live game engine and multiplayer rounds | **Done** (this release) |
| 4. Playlist import (YouTube, Deezer, CSV, paste) | Next |
| 5. Automatic audio matching in the background | Planned |
| 6. Race, Elimination and Team modes, themes | Planned |
| 7. Profiles, stats, history, leaderboards | Planned (tables already exist) |
| 8. Hardening and testing | Planned |

### What works now
- Sign up, sign in and sign out with email and password. Guests can join a friend's room without an account, then upgrade to a full account and keep their identity.
- Dashboard with quick actions, your playlists and the theme playlists.
- **15 built-in theme playlists** (Global Mix, Pop, Rock, Hip-Hop, Electronic, K-Pop, Latin, Country, Bollywood, Movie Songs and the 80s through 2020s). 298 of their 310 songs are pinned to an iTunes preview and are playable.
- Your own playlists: create, rename, describe, choose who can see them, delete, add songs by title and artist, remove songs. Every track shows its status.
- Rooms: the host picks a playlist and settings and gets a room code and an invite link. Players join by code or link. The lobby updates live and shows who's host and who's ready. The host can remove players and change the game. Anyone can leave, and if the host leaves, the room passes to the next player.
- **Live games (Classic mode)**, run by the game server in `apps/server`:
  - Everyone hears the same clip at the same moment and answers by multiple choice or by typing the title (small typos are forgiven).
  - Fast right answers and streaks score more. After each round the reveal shows the song, the right answer and everyone's points, and the final screen ranks everyone.
  - The host can start another game with the same group.
  - Refreshing the page, losing the connection or restarting the game server doesn't lose the game. Players reconnect to the same round with their answers and scores.
  - Friends can join a game that's already running and play from the next round.
  - Results are saved, and account holders build up lifetime stats (Phase 7 shows them).

### Not yet
- **Matching songs you add yourself.** They stay "Pending" until Phase 5, and only songs that are already matched can be played.
- Importing playlists from links or CSV files (Phase 4), the Race, Elimination and Team modes (Phase 6), and profiles and leaderboards (Phase 7).
- Hosting the game server online. It runs locally now; `render.yaml` describes the free Render service for when you deploy.

## Project layout

```
apps/web          Next.js 16 app (App Router, Cache Components), TypeScript, Tailwind 4, Lucide
apps/server       game server: authoritative rooms over WebSockets (Node, runs TypeScript directly)
  src/app         pages, server actions (actions/), auth callback (auth/confirm)
  src/lib         server-only logic: auth, rooms, playlists, Supabase clients
  src/components  UI (game/ holds the live game screen and its connection)
packages/core     shared, pure game logic with tests: scoring, questions, answer checking,
                  text normalisation, room settings, track-list parsing
supabase/
  migrations/     schema, row-level security, built-in playlists
  tests/          runs the migrations in an in-memory Postgres and checks the security rules
scripts/          dev.mjs (runs web + game server), generate-builtin-playlists.ts (theme playlists migration)
docs/PLAN.md      architecture and roadmap
```

## Set up

Needs Node 22.18 or newer (the game server runs TypeScript directly). Developed on Node 24.

```bash
npm install
npm test            # core logic + database schema/security tests (no Supabase needed)
```

### 1. Create a free Supabase project
1. Sign in at [supabase.com](https://supabase.com) and create a project (Free plan).
2. Apply the database schema. Pick one of these:
   - **CLI:** run `npx supabase login`, then `npx supabase link --project-ref <your-ref>`, then `npx supabase db push`.
   - **Dashboard:** open the SQL Editor and run each file in `supabase/migrations/` in order.
3. **Authentication → Sign In / Providers:**
   - Turn on **Allow anonymous sign-ins** so friends can join as guests.
   - Optional: turn off **Confirm email**. Supabase's built-in email sender is limited to a few emails an hour on the free plan, which is fine for a few friends. With confirmation off, sign-up logs you straight in.
4. **Authentication → URL Configuration:** set the Site URL (`http://localhost:3000` while developing) and add `http://localhost:3000/auth/confirm` plus your production `/auth/confirm` URL to the Redirect URLs.
5. Copy `apps/web/.env.example` to `apps/web/.env.local` and fill it in from **Project Settings → API Keys**.

### 2. Run it

```bash
npm run dev         # web app on http://localhost:3000 + game server on http://localhost:4000
```

The game server reads the same `apps/web/.env.local`, so there's nothing more to set up locally. See [apps/server/README.md](apps/server/README.md) for how it works and how to deploy it.

Without Supabase keys, the public pages still render and account pages explain what's missing.

To try a room with several players on one computer, open each extra player at a different address: `http://127.0.0.1:3000`, `http://p2.localhost:3000`, `http://p3.localhost:3000` and so on. The browser keeps separate cookies for each address, so each one signs in as a different player.

### Checks

```bash
npm test            # unit + schema tests
npm run typecheck
npm run lint
npm run build
```

## Security model
- **Row-level security is on for every table.** Clients can read only what they're allowed to see.
- Users write only their own profile fields, playlist details, track order and removals, and friendships.
- Everything that decides a game or a match is written **only by server code** after permission checks: songs, audio matches, rooms, players, rounds, answers, results and stats. The browser can't change scores, statuses or room membership directly. `supabase/tests/schema.test.ts` checks this for each role.
- **Games are decided on the game server.** Browsers send only "start" and "my answer is X":
  - The server timestamps answers, checks them (typed answers included) and scores them.
  - A player never receives the right answer or the song's title before the reveal.
  - Live game state, including upcoming songs, sits in `game_snapshots`, which no user role can read. Rounds and answers reach the readable tables only after each reveal.
- The game server accepts connections only from the allowed web origins. The sign-in token travels in the first message, not the URL, and is verified against Supabase. Messages are size- and rate-limited.
- The secret key is server-only. The `server-only` import makes it a build error to bundle it for the browser.
- Server actions validate all input. `packages/core` `normalizeRoomSettings` clamps every room setting, and actions are rate-limited.

## Free-tier notes
- **Supabase Free:** pauses a project after 7 days without activity (unpause it from the dashboard). Also 500 MB database, 200 concurrent Realtime connections and 50k monthly active users. All of these are plenty for friends.
- **Vercel Hobby** (planned host for `apps/web`): free for non-commercial use, which this project is.
- **Audio:** only official 30-second previews, from iTunes now and Deezer later. No audio is downloaded or stored.
