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
| 2. Foundation: players, dashboard, playlists, rooms and lobby | Done |
| 3. Live game engine and multiplayer rounds | Done |
| 4. Playlist import (links, exported files, pasted lists) | **Done** (this release) |
| 5. Automatic audio matching in the background | **Done** (this release) |
| 6. Race, Elimination and Team modes, themes | Planned |
| 7. Profiles, stats, history, leaderboards | Planned (tables already exist) |
| 8. Hardening and testing | Planned |

### What works now
- **Play without signing up.** The first time a browser opens the site it quietly becomes a player with a random nickname (`player_12345`), which can be changed in Settings. Everyone can host, make playlists and play. That player's nickname, playlists and stats belong to the browser: clearing the site's data, a private window or another device starts a new one.
- **Optional accounts with a username and password, no email.** *Create account* turns the current player into an account, so its playlists and stats come along, and *Sign in* opens it on any device. The username is the player's nickname. Account holders can change their password in Settings, and signing out leaves the browser as a fresh unsaved player. There's no email, so a forgotten password can't be reset.
- Dashboard with quick actions, your playlists and the theme playlists.
- **15 built-in theme playlists** (Global Mix, Pop, Rock, Hip-Hop, Electronic, K-Pop, Latin, Country, Bollywood, Movie Songs and the 80s through 2020s). 298 of their 310 songs are pinned to an iTunes preview and are playable.
- Your own playlists: create, rename, describe, choose who can see them, delete, add songs by title and artist, remove songs. Every track shows its status.
- **Importing playlists** (see [Importing](#importing) for what each service allows):
  - **Links:** YouTube and YouTube Music playlists, Deezer playlists and albums, Apple Music albums.
  - **Files:** Spotify's own data export (`Playlist1.json`), CSV files from playlist-export tools, Apple Music playlist exports (.txt or .xml), any CSV with title and artist columns.
  - **Pasted lists:** “Title - Artist” lines. “Artist - Title” works too, because matching tries both readings.
- **Automatic matching.** The game server finds an official 30-second preview for each imported song in the background, and the playlist page shows live progress. Uncertain matches wait for you to choose “Use it” or “Not it”. Songs without a preview can be looked up again.
- Rooms: the host picks a playlist and settings and gets a room code and an invite link. Players join by code or link. The lobby updates live and shows who's host and who's ready. The host can remove players and change the game. Anyone can leave, and if the host leaves, the room passes to the next player.
- **Live games (Classic mode)**, run by the game server in `apps/server`:
  - Everyone hears the same clip at the same moment and answers by multiple choice or by typing the title (small typos are forgiven).
  - Fast right answers and streaks score more. After each round the reveal shows the song, the right answer and everyone's points, and the final screen ranks everyone.
  - The host can start another game with the same group.
  - Refreshing the page, losing the connection or restarting the game server doesn't lose the game. Players reconnect to the same round with their answers and scores.
  - Friends can join a game that's already running and play from the next round.
  - Results are saved, and every player builds up lifetime stats in their browser (Phase 7 shows them).

### Not yet
- The Race, Elimination and Team modes (Phase 6), and profiles and leaderboards (Phase 7).
- Hosting the game server online. It runs locally now; `render.yaml` describes the free Render service for when you deploy.

## Project layout

```
apps/web          Next.js 16 app (App Router, Cache Components), TypeScript, Tailwind 4, Lucide
apps/server       game server: authoritative rooms over WebSockets (Node, runs TypeScript directly)
  src/app         pages and server actions (actions/)
  src/lib         server-only logic: current player, rooms, playlists, Supabase clients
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
3. **Authentication → Sign In / Providers:** turn on **Allow anonymous sign-ins**. This is required: every player is an anonymous Supabase user, created by `apps/web/src/proxy.ts` on their browser's first visit. If Supabase refuses one (its limit on new anonymous users per IP, for example), the visitor lands on `/start`, which explains and retries. Accounts use a username and password, with no email: an account's Supabase email is a placeholder, `<user id>@players.invalid`, set through the admin API so nothing is ever sent (`.invalid` is a reserved domain that can't receive mail). So no email or redirect URL settings are needed, and *Confirm email* can stay on or off.
4. Copy `apps/web/.env.example` to `apps/web/.env.local` and fill it in from **Project Settings → API Keys**.

### 2. Run it

```bash
npm run dev         # web app on http://localhost:3000 + game server on http://localhost:4000
```

The game server reads the same `apps/web/.env.local`, so there's nothing more to set up locally. See [apps/server/README.md](apps/server/README.md) for how it works and how to deploy it.

Without Supabase keys, the public pages still render and the other pages explain what's missing.

To try a room with several players on one computer, open each extra player at a different address: `http://127.0.0.1:3000`, `http://p2.localhost:3000`, `http://p3.localhost:3000` and so on. The browser keeps separate cookies for each address, so each one becomes a different player.

### Checks

```bash
npm test            # unit + schema tests
npm run typecheck
npm run lint
npm run build
```

## Importing

Only official, documented APIs are used, and nothing is scraped. What each service allows:

| Source | How | Why |
|---|---|---|
| YouTube, YouTube Music | Paste a playlist link | YouTube Data API v3. Needs a free API key in `YOUTUBE_API_KEY` (see below). Automatic mixes (“RD…” lists) and Liked songs are private, so they can't be read. |
| Deezer | Paste a playlist or album link | Deezer's public API, no key. Deezer is closed in some countries, India included, but its track lists still read fine. The audio always comes from Apple. |
| Apple Music | Album: paste the link. Playlist: export it from the Music app (or iTunes) with *File › Library › Export Playlist…* and upload the file | Albums come through the free iTunes Lookup API and play straight away. Reading playlists needs Apple's paid developer program. |
| Spotify | Upload `Playlist1.json` from *Download your data* on your Spotify account's Privacy page, or a CSV from a playlist-export tool | Since February 2026, Spotify's API returns a playlist's songs only to an app that the playlist's owner signs in to with Premium, with at most 5 approved users per app ([Spotify's migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)). |

Playlists have no practical size limit: there's only a safety ceiling of 10,000 songs (Spotify's own maximum; YouTube's is 5,000), so a runaway paste can't fill the free database. Big playlists take a while to match, at about 20 songs a minute, but you can host as soon as enough are playable. Files and pasted lists are read in the browser and previewed before anything is saved, and the server checks every row again. Ids, ISRCs and artwork from uploaded files are ignored, because song records are shared between playlists.

**Matching** runs in the game server (`apps/server/src/matcher.ts`). For each song it tries these in order:
1. Reuse a match another playlist already found.
2. Reuse a match for the same recording (same ISRC).
3. Search Apple's catalogue (the `US` store, then `IN`) and score the results with plain string similarity. Remixes, live and karaoke versions score lower unless you asked for one.
4. If nothing is certain, look through the artist's own song list. Apple's search leaves out explicit recordings, but the artist's list still has them.

The server handles about 17 songs a minute: the iTunes API allows roughly 20 calls a minute, and a song not found in the first store costs a second call. Matching runs only while the game server is running (`npm run dev` starts it with the website). If it stops, the playlist page says that matching has paused, and matching picks up where it left off once the server is back. You don't have to wait for the whole playlist: as soon as enough songs are ready the page offers **Host now**, and songs that finish later join your next game.

**Your browser helps** while you have the playlist's page open. It has its own address, so it gets its own allowance from Apple, which roughly doubles the speed. It borrows 5 waiting songs at a time from the game server for 2 minutes, searches the same way (the search code is shared, in `packages/core/src/matching.ts`), keeps to 18 calls a minute, and reports only which Apple track it found. The game server looks every reported track up with Apple itself and scores it against its own song record before saving anything, so a browser can't plant a wrong match. The page says “Your browser is helping match songs” while this happens. It stops when you hide the tab or leave the page, and only one tab helps at a time. Measured on two 40-song playlists matched side by side: the browser alone did about 16 songs a minute and the server alone about 17, so together they do roughly twice the server's speed.

### YouTube API key (optional, free)
1. In [Google Cloud Console](https://console.cloud.google.com/), create a project.
2. In *APIs & Services → Library*, enable **YouTube Data API v3**.
3. In *APIs & Services → Credentials → Create credentials → API key*, create a key and restrict it to YouTube Data API v3.
4. Add `YOUTUBE_API_KEY=...` to `apps/web/.env.local` (and to Vercel later). It's server-only, so give it no `NEXT_PUBLIC_` prefix.

The free quota is 10,000 units a day. An import uses 1 unit per 50 songs.

## Security model
- **Row-level security is on for every table.** Clients can read only what they're allowed to see.
- Each browser holds the session of its own anonymous Supabase user until it signs in, so an unsaved player's playlists and stats are only as durable as that browser's cookies. Link-preview bots and prefetches don't create players.
- Accounts: passwords are checked and stored (bcrypt) by Supabase Auth; the app never stores them. Sign-in gives the same message for an unknown username and a wrong password, and sign-in, sign-up and password changes are rate-limited. Changing a password needs the current one.
- Users write only their own profile fields, playlist details, track order and removals, and friendships.
- Everything that decides a game or a match is written **only by server code** after permission checks: songs, audio matches, rooms, players, rounds, answers, results and stats. The browser can't change scores, statuses or room membership directly. `supabase/tests/schema.test.ts` checks this for each role.
- **Games are decided on the game server.** Browsers send only "start" and "my answer is X":
  - The server timestamps answers, checks them (typed answers included) and scores them.
  - A player never receives the right answer or the song's title before the reveal.
  - Live game state, including upcoming songs, sits in `game_snapshots`, which no user role can read. Rounds and answers reach the readable tables only after each reveal.
- The game server accepts connections only from the allowed web origins. The player's session token travels in the first message, not the URL, and is verified against Supabase. Messages are size- and rate-limited.
- The secret key is server-only. The `server-only` import makes it a build error to bundle it for the browser.
- Server actions validate all input. `packages/core` `normalizeRoomSettings` clamps every room setting, and actions are rate-limited.

## Free-tier notes
- **Supabase Free:** pauses a project after 7 days without activity (unpause it from the dashboard). Also 500 MB database, 200 concurrent Realtime connections and 50k monthly active users. All of these are plenty for friends.
- **Vercel Hobby** (planned host for `apps/web`): free for non-commercial use, which this project is.
- **Audio:** only official 30-second previews from Apple's iTunes catalogue. No audio is downloaded or stored.
- **YouTube Data API:** 10,000 free units a day. Importing a 500-song playlist uses about 11, and the largest YouTube allows (5,000 songs) about 101.
