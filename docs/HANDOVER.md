# Guess the Song v2: handover

_Written 3 December 2026 · branch `rebuild/phase-2-3` · latest commit `53211ba`_

Read this first, then [PLAN.md](PLAN.md) (architecture and phases) and the two READMEs ([root](../README.md), [game server](../apps/server/README.md)). This file says where things stand and how to work with this owner. The other files describe how the code works.

---

## 1. The objective

A **multiplayer music quiz you play with friends using your own playlists**. Tagline: *“Bring your playlist. Challenge your friends. Guess the song.”*

- A host picks a playlist and settings, gets a **5-letter room code** and an invite link, and friends join from their browsers.
- Everyone hears the **same 30-second-preview clip at the same moment** and answers by **multiple choice** or by **typing the title**. Small typos are forgiven.
- Fast right answers and streaks score more. A reveal follows each round, then a final ranking.
- Playlists come from the player's real music: links, exported files, pasted lists. Audio is matched to **official previews** automatically.

### Hard rules from the owner's original spec (don't break these)
- **Free tiers only.** No paid services: Vercel Hobby, Supabase Free, Render Free, keyless iTunes API.
- **Official APIs only, no scraping.** v1 scraped Spotify and Apple pages; that was removed on purpose.
- **No AI features in the product.** Matching and answer checking are plain string algorithms.
- **Personal, non-commercial project.**
- **Keep v1 working and untouched.** v1 lives at `C:\Users\Aarav Bansal\Documents\guess-the-song`, repo `github.com/vaerraaa/guess-the-song`, with its own Render service named `guess-the-song`. It is **reference only**. v2's game logic and 310 built-in songs were ported from it.

### Where the idea came from
v1 was a vanilla HTML/JS game on one zero-dependency Node server: solo, rooms and custom quizzes. Its rooms lived only in memory, data sat in JSON files that reset on every deploy, and imports scraped Spotify and Apple. The owner asked for a full-platform rebuild with real persistence, players, imports from official sources, background matching, more modes, stats and leaderboards. The audit of v1 and the agreed plan are in [PLAN.md](PLAN.md).

---

## 2. Decisions the owner made (ask before changing any)

| Topic | Decision |
|---|---|
| Stack | Next.js + TypeScript + Tailwind + Lucide on **Vercel**; **Supabase** (Postgres, Auth, RLS); a long-running Node game server and matching worker on **Render Free** |
| Answers | Host picks per room: multiple choice (4 options) or typed (fuzzy, checked on the server) |
| Players | **No sign-in needed.** Each browser silently becomes an anonymous Supabase user (in `apps/web/src/proxy.ts`; `/start` is the fallback page). Everyone can host, make playlists and earn stats. |
| Accounts | Optional **username + password, no email**. `/signup` converts the current anonymous player in place. The auth email is a placeholder, `<id>@players.invalid`. No password reset is possible. Email sign-up was removed at the owner's request. |
| Imports | Official sources only. Spotify needs Premium for its API since Feb 2026, and Apple Music's API needs a paid developer program, so both come in as **exported files** (Exportify CSV, Spotify `Playlist1.json`, Apple Music .txt/.xml). |
| Audio | Only Apple's official 30-second iTunes previews, streamed and never stored. Deezer is **closed in India** (where the owner is): its API gives track lists and ISRCs but no search or previews, so Deezer is used for metadata only. |
| Lyric Quiz | Left out for now |
| Playlist size | No practical cap; a safety ceiling of 10,000 songs |

---

## 3. What exists now

### Live deployment (working, confirmed by the owner)
- **Website:** https://guess-the-song-ver-2.vercel.app. Vercel project `guess-the-song-ver-2`, root directory `apps/web`, auto-deploys on push.
- **Game server:** https://guess-the-song-game-417d.onrender.com (`wss://` for WebSockets). Render Blueprint from `render.yaml`, service `guess-the-song-game`, auto-deploys on push. `/health` shows its status.
- **Database:** Supabase project ref `bnvyzfmplcghadwmaffl`. All 7 migrations in `supabase/migrations/` are applied, including `20261204000000_match_helpers.sql` (browser helpers, applied 2026-12-03). **This CLI version pushes to a local Docker stack by default: use `npx supabase db push --remote`** for the live project.
- **Repo:** https://github.com/vaerraaa/guess-the-song-ver-2. Only the branch `rebuild/phase-2-3` exists (no `main` yet), so GitHub shows it as the default. The `gh` CLI isn't installed.

**Vercel environment variables:**
- Set as Config: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_GAME_SERVER_URL=wss://guess-the-song-game-417d.onrender.com`.
- Set as Secret: `SUPABASE_SECRET_KEY`.
- Not added yet: `YOUTUBE_API_KEY`, so YouTube imports don't work in production.

**Render environment variables:** `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ALLOWED_ORIGINS=https://guess-the-song-ver-2.vercel.app`, `MATCH_STOREFRONTS=US,IN`.

### Phase status (see PLAN.md §8)
| Phase | State |
|---|---|
| 1. Audit and plan | Done |
| 2. Foundation: players, dashboard, playlists, rooms, lobby | Done |
| 3. Live game engine, multiplayer, Classic mode | Done |
| 4. Importing: links, files, pasted lists | Done |
| 5. Background matching to previews | Done, and improved since (see §4) |
| 6. Race, Elimination, Team modes; themes | **Not started.** The settings and mode registry already have fields for them, marked `available: false`. |
| 7. Profiles, stats, history, leaderboards | **Not started.** The tables exist and the server already writes results and stats. |
| 8. Hardening: security review, load test, mobile pass | **Not started** |

### Code map
```
apps/web            Next.js 16 (App Router, Cache Components), Tailwind 4, Lucide
  src/proxy.ts      makes every new browser an anonymous player
  src/app/(app)/    dashboard, playlists (+ /new, /[id]), play (host setup), join, room/[code], settings, signin, signup
  src/app/actions/  server actions: auth.ts, playlists.ts, rooms.ts
  src/lib/          server-only logic: auth, playlists (import, review, retry), rooms, importers, Supabase clients
  src/components/   UI; game/ = the live game screen (GameStage.tsx, useSnippet.ts audio hook, connection)
apps/server         Node game server, runs TypeScript directly (Node ≥ 22.18; Render uses 24)
  src/engine.ts     authoritative room engine (phases, timers, scoring, reveal picks)
  src/hub.ts        WebSocket hub (auth via the Supabase token in the first message, rate limits)
  src/store.ts      snapshots for crash recovery; loads the song pool (paged, up to 10,000)
  src/matcher.ts    background matching worker (see §4)
  src/helpers.ts    browser helpers: lend songs to the owner's browser, verify its finds (§4.4)
  src/audio.ts      fresh preview links at play time (iTunes Lookup API)
  src/origins.ts    allowed web origins
packages/core       pure shared logic + tests: scoring, questions, answer checking, normalisation,
                    room settings, track-list and file parsing (importing.ts), iTunes search and
                    match picking shared by server and browser (matching.ts), protocol types
supabase/           migrations, RLS, built-in playlists; tests/ runs them in PGlite and checks security
docs/               PLAN.md, this file
```

### Game feel (all built and live)
- **Rounds:** 10 by default, 15 s clips, 20 s to answer. There is no visible pre-round countdown: a hidden lead-in (1.2 s between rounds, 2.0 s before the first) lets every browser buffer, then the clip starts in sync.
- **After answering:** the song keeps playing. Previews loop when needed until the next round.
- **Fade-out:** the outgoing song fades out over 3 s before the next round (`OUTRO_MS` in `useSnippet.ts`; the server time to fade by comes from `GameStage.tsx`).
- **Reveal:** shows **who picked which option**, with player avatars on each answer tile. The scoreboard shows each player's pick in **bold**. Picks are sent only during the reveal (`PlayerView.pick`).
- **Motion:** CSS motion throughout (`page-enter`, `pop-in`, `rise`, `key-drop` in `globals.css`).
- **Recovery:** a refresh, a dropped connection or a server restart keeps the game. Players reconnect to the same round.

### Playlist page (`/playlists/[id]`)
- **Status:** an availability bar and counts (playable, waiting, to review, unavailable).
- **Filters:** All / Needs review / Unavailable, with counts (`TrackFilter.tsx`; CSS hides rows, so it's instant at any size).
- **Review:** “Use it” / “Not it” for uncertain matches.
- **Look again for unmatched songs:** re-queues both unavailable **and** needs-review songs.

### Tests and checks (all passing with the uncommitted browser-helper work)
- `npm test`: core 64, server 46, database 24.
- `npm run typecheck`, `npm run lint`, `npm run build`.

---

## 4. How it works, end to end

The path a song takes: **a playlist is made → songs come in (typed, link, file or paste) → each song is saved once and shared → the matcher finds an official 30-second Apple preview for it → a host starts a room → the game server picks songs and fetches fresh preview links → every browser plays the same slice of the preview at the same moment → answers are checked and scored on the server.**

### 4.1 Players
- The first time a browser visits, `apps/web/src/proxy.ts` signs it in as an **anonymous Supabase user** and a trigger creates a profile with a random nickname (`player_12345`).
- If Supabase refuses (its limit on anonymous sign-ups per IP), the visitor lands on `/start`, which explains and retries.
- An optional account (`/signup`) turns that same user into a username-and-password account, so playlists and stats carry over.

### 4.2 Making a playlist
- **`/playlists/new`:** create an empty playlist (title, description), or import straight into a new one.
- **`/playlists/[id]`:** the owner can rename it, set visibility (private, unlisted or public), delete it, and add or remove songs.
- **Limits:** up to 100 playlists per player; a safety ceiling of 10,000 songs per playlist (`MAX_IMPORT_TRACKS`).
- **Built-in playlists:** the 15 theme playlists (Global Mix, decades, genres and so on) are seeded by migration `20261202000100_builtin_playlists.sql`, generated by `scripts/generate-builtin-playlists.ts` from v1's 310 songs. They are already pinned to iTunes track ids, so they're playable with no matching.

### 4.3 Getting songs in
The import UI is `apps/web/src/components/ImportPanel.tsx`. It has four tabs: one song, link, file, list.

| Way in | Where it's read | What happens |
|---|---|---|
| **One song** (title + artist) | Server, `addTrack` in `apps/web/src/lib/playlists.ts` | Saved straight away. Playable at once if that song was already matched for anyone; otherwise queued for matching. |
| **Link** | Server, `importFromLink` in `apps/web/src/lib/importers.ts`, after `detectSource` (`packages/core/src/importing.ts`) works out what the link is | See the list below this table. Link rows are **trusted** because the server read them itself, so their ISRCs, artwork and ids are kept. |
| **File** | **In the browser**, `parseImportFile` in `packages/core/src/importing.ts` | See the list below. The browser shows a preview, then sends only title, artist, album and duration as JSON. The server checks every row again (`readRows` in `apps/web/src/app/actions/playlists.ts`). File rows are **untrusted**: ISRCs, ids and artwork are dropped. |
| **Pasted list** | In the browser, `parseList` | One song per line, “Title - Artist” or “Title by Artist”. An ambiguous “A - B” is marked `swappable`, so the matcher tries both readings and fixes the song if it was really “Artist - Title”. |

**Links:**
- **Deezer** playlists and albums: public API, paged 100 at a time. Short links (`link.deezer.com`) are followed once to the real link.
- **YouTube / YouTube Music** playlists: Data API v3, 50 videos per call; needs `YOUTUBE_API_KEY`. Video titles become songs through `parseYoutubeVideo`:
  - “Artist - Topic” channels are exact;
  - otherwise “Artist - Title” is split and marked swappable, and noise such as “(Official Video)” is removed.
- **Apple Music albums:** iTunes Lookup API. Each track that has a preview is saved with its Apple track id as an accepted match, so album songs are playable instantly.
- **Spotify and Apple Music playlist links** are refused with an explanation (§2) and a pointer to the export guides.

**Files** (format detected by content):
- Spotify's `Playlist1.json` data export: every playlist in the file is offered, and the player picks one.
- Apple Music exports, as .txt (tab-separated, UTF-16) or .xml (plist).
- CSV or TSV from tools like Exportify, or any spreadsheet. Column names are matched loosely (`Track Name`, `Artist Name(s)`, `Duration (ms)` and others); extra columns are ignored.
- Anything else is read as a plain list.
- Files up to 30 MB.

**Saving the rows** (`importTracks` in `playlists.ts`):
1. **Clean and de-duplicate.** Each row is cleaned (`cleanText`) and given a **song key**, `songKey` = core title + main artist, normalised. Rows with the same key count once.
2. **Songs are shared across all playlists.** The `songs` table holds one row per song key (`norm_key`), created only if nobody has added that song before (`upsert … ignoreDuplicates`). An existing song record is **never updated** by a later import.
3. **Tracks.** Each playlist gets a `playlist_tracks` row pointing at the shared song:
   - status `playable` if that song already has an accepted match;
   - otherwise `pending`.
4. **Queue matching.** If anything is pending, the web app calls `enqueue_match_job` (one job per playlist in `background_jobs`) and pokes the game server (`POST /poke`), which runs the matcher and wakes Render if it's asleep.

The playlist page shows progress live. `MatchProgress.tsx` listens on Supabase Realtime and also refreshes every 10 s. It asks the game server's `/health` whether matching is working, paused, slow or offline.

**Track statuses:** `pending` → `searching` → `playable` / `needs_review` / `unavailable` / `failed`.

### 4.4 Matching to a preview

For each pending song, `apps/server/src/matcher.ts` tries, in order (the search and scoring code is in `packages/core/src/matching.ts`, shared with the browser helper below):
1. An accepted match for the same song (songs are **shared across all playlists**, so one match fixes it everywhere).
2. An accepted match for the same ISRC.
3. **iTunes search**, US store then IN, scored by `scoreCandidate` in `packages/core/src/importing.ts`:
   - Title counts 60% and artist 40%.
   - A remix, live, karaoke or “(Mixed)” version scores 0.3 lower, unless it's the version asked for.
   - A matching duration adds a little.
   - 0.85 or more is accepted, 0.6–0.85 goes to the owner for review, below 0.6 is unavailable.
4. **New (`53211ba`): the artist's own catalogue.** If nothing is certain, the matcher looks the artist up (`searchItunesArtists`) and fetches their song list (`lookupArtistSongs`, Lookup API, up to 200 songs). Details:
   - Each artist is cached for 6 h per store.
   - An artist id already seen in the search results is reused.
   - Artist names are tried whole first ("Tyler, The Creator"), then the part before the first comma.

**Why step 4 exists.** Apple's song **search no longer returns explicit recordings**, only “cleaned” ones. Songs with no clean edit (lots of rap: “The Box”, “Mo Bamba”, Carti, Tyler, Kendrick) only came back as covers and karaoke. The Lookup API still returns the explicit originals with previews.

**Results before and after.** The owner's 1,516-song “My Spotify Library (1)” had 145 to review and 76 unavailable. Of those 221:
- 116 had matched a cover by a different artist;
- 29 had the right artist but a different version;
- 46 got other songs by the same artist;
- 30 had nothing close.

A dry run of the new matcher on 40 of them (live Apple data, no database writes) matched the **original for 37**.

**Speed.** Every Apple call goes through one rate limiter, with a one-minute pause on “slow down” (403/429/503). The limit is `MATCH_SEARCHES_PER_MINUTE`, default **20** (capped at 30). Render doesn't set it, so production runs at 20 a minute. A failing song costs about 3 calls, so re-matching the 221 songs takes roughly 35 minutes.

**ISRCs and durations.** The Exportify CSV is fully supported. Its extra columns are ignored, and title, artist, album and duration are read. **ISRCs from uploaded files are dropped on purpose**: song records are shared and matches are reused by ISRC, so a bad ISRC in one person's file could give everyone a wrong match. ISRCs are trusted only from imports done on the server, such as links. Re-uploading a song that already exists doesn't fill in its missing details.

**The job loop:**
- The worker claims one playlist job at a time (`claim_match_job`, `FOR UPDATE SKIP LOCKED`, a 2-minute lock it keeps renewing).
- It matches 5 pending songs per batch, writing each result as it goes. It closes the job only when nothing is pending (`finish_match_job`).
- Once a minute a sweep (`enqueue_stale_matches`) re-queues songs left waiting, for example after Render slept or restarted.
- These SQL functions are in `supabase/migrations/20261202000400_importing.sql`.

**When a match is accepted:**
- An `audio_matches` row is saved with the Apple **track id and storefront** (not just the link).
- Every track of that song in **every** playlist becomes `playable`.
- The song's missing artwork, length, album, year and genre are filled in from Apple.

**Review and retry:**
- “Use it” accepts the candidate for everyone; “Not it” marks it `rejected` so it's never offered for that song again.
- “Look again” sets unavailable, failed and needs-review tracks back to `pending`, clears the helper columns, and queues a job.

**Browser helper (uncommitted, built after `53211ba`).** While the owner has `/playlists/[id]` open with songs waiting, their browser matches songs too. It has its own address, so it gets its own ~20 calls a minute from Apple. The iTunes APIs allow any website to call them (CORS `*`).
- **Browser** (`apps/web/src/components/useMatchHelper.ts`, mounted in `MatchProgress.tsx`):
  - It asks the game server to lend it 5 songs (`POST /helper/claim`).
  - It runs core `findBestMatch` on each: US then IN, then the artist catalogue. It keeps to 18 calls a minute and pauses 60 s after a 403/429/503 or a failed request.
  - It sends back only the track id, Apple id, storefront and its own score (`POST /helper/submit`).
  - It runs only in a visible tab, and in one tab at a time (Web Locks `gts-match-helper`). It stops on unmount, and when nothing can be borrowed it looks again every 60 s.
  - The progress box says “Your browser is helping match songs while this page is open.”
- **Server** (`apps/server/src/helpers.ts`, routes in `index.ts` with CORS preflight for allowed origins):
  - It needs a Supabase token. Each player may claim 12 times and submit 8 times a minute.
  - It looks only at songs still lent to that player, still pending, in a playlist they own.
  - It re-fetches the Apple ids itself (one batched Lookup per storefront, through the matcher's rate limiter) and re-scores them against the DB song record. Rejected ids are skipped.
  - Results are saved through `Matcher.saveOutcome`, the same code the worker uses: 0.85 and up accepted, 0.6–0.85 review. Anything else is released with `helper_checked = true`, so only the server tries it again.
- **Database** (`20261204000000_match_helpers.sql`):
  - Adds the columns `playlist_tracks.helper_id`, `helper_until` and `helper_checked`.
  - Adds `claim_helper_tracks` (owner only, skips swappable, tried and already-matched songs, at most 10 held per player, uses the DB clock) and `helper_leased_tracks`.
  - Adds `release_helper_tracks`, and changes `finish_match_job` (a job with only lent songs left stays open, locked until the first lease ends).
  - All of these are service_role only. The matcher skips songs with a live lease. Expired leases simply become free again.
- **Measured (2026-12-03):** two fresh 40-song playlists matched at the same time, one by the browser only (local server with `MATCHING=off` doing verification; Render kept off it with a locked job), one by Render only. The browser did 40 songs in about 150 s (~16/min), Render 40 in about 140 s (~17/min): about 32 songs a minute together, roughly double. 39 browser finds were accepted (all scored ≥ 0.95); one lo-fi remix went to review. These were easy songs (one search each); hard songs that need the catalogue cost more calls on both sides. In production the verification lookups come out of Render's allowance (about 1 call per 5 browser songs), so expect slightly less than double.

### 4.5 Hosting a room
- `/play` is the host setup: the host picks a playlist and settings (`packages/core/src/rooms.ts`).
- **Settings:**
  - mode: only Classic is available;
  - answers: multiple choice or typed;
  - rounds: default 10;
  - clip length: 5, 10, 15, 20 or 30 s, default 15;
  - answer time: default 20 s, never less than the clip;
  - speed bonus and streaks: on or off.
- Every setting is clamped by `normalizeRoomSettings`.
- A playlist needs at least `minimumTracksFor(settings)` playable songs: 4 for multiple choice.
- The room gets a **5-letter code** (letters only, no I or O) and an invite link. Players join from `/join` or `/room/[code]`.
- **Live updates:** the lobby page connects to the game server over WebSocket (`useGameConnection.ts`). The first message carries the player's Supabase session token, which the server verifies.
- **Lobby:** players mark themselves ready. The host can remove players and change settings, and if the host leaves, the next player takes over.

### 4.6 How the game server picks the songs (`apps/server/src/engine.ts`)
When the host presses start, and every player is ready:
1. **Load the pool.** `loadSongPool` (`store.ts`) loads the playlist's **playable** tracks with their accepted match, paged 1,000 at a time, up to 10,000.
2. **Shuffle and take a shortlist.** That's `rounds × 2 + 10` songs, at most 200.
3. **Get fresh preview links.** The server fetches a **fresh preview link for each** from the iTunes Lookup API (`resolveItunesPreviews` in `audio.ts`), batching up to 200 ids per call, grouped by store.
   - Preview links aren't stored for long-term use: they're looked up at game start from the saved track id, so a changed link doesn't break old playlists.
   - Songs whose preview has disappeared are skipped.
4. **Build each round.** The first `rounds` songs that resolved become the rounds. Each round gets:
   - a **random start point** inside the 30-second preview: `offsetSec` between 0 and 29 − clip length, so the clip never runs off the end;
   - for multiple choice, **3 wrong options** from the same playlist (`buildQuestion` / `pickDistractors` in `packages/core/src/questions.ts`). These lean towards songs of the same genre or era, never repeat a title, and are shuffled with the right answer.
5. **Keep the answers server-side.** The answers and upcoming songs stay on the server. Live state is snapshotted to `game_snapshots`, which no browser role can read, so a server restart resumes the game.

### 4.7 A round, on the server
- **Start time.** `beginQuestion` sets `startsAt = now + lead-in`: 2.0 s for the first round, 1.2 s between rounds (`packages/core/src/protocol.ts`). This hidden lead-in gives every browser time to buffer. There is no visible countdown.
- **Deadline.** Answers close at `endsAt = startsAt + answer time`.
- **What each browser receives.** `{ number, startsAt, audio: { url, offsetSec, snippetSec } }` and, for multiple choice, the 4 titles. Never which one is right.
- **Answers.**
  - The browser sends only “my choice is 2” or “my guess is …”. The **server timestamps it**.
  - It rejects answers that come early, late, twice or for the wrong round.
  - It checks typed guesses with `checkTitleGuess` (`normalize.ts`). That ignores case, accents, punctuation, “(feat. …)”, “- Remastered” and a leading “the”, and forgives 0–3 typos depending on length.
  - Aliases on the song also count.
- **Points.** `scoreAnswer` in `packages/core/src/scoring.ts` gives 100 base points:
  - a speed bonus of +100 / +75 / +50 / +25 for answering within 20% / 50% / 80% / 100% of the time;
  - a streak multiplier of ×1.1 at 2 in a row, ×1.2 at 3, ×1.5 at 4 or more.
- **Reveal.** When time is up (or everyone has answered), the reveal lasts 6 s (`REVEAL_MS`). It shows the answer, everyone's points and **each player's pick**. Then the next round's lead-in begins.
- **Final.** After the last round, the server writes the round, answers, results and lifetime stats to the database, and the final screen ranks everyone. “Play again” returns the same group to the lobby.

### 4.8 How the clip plays in the browser (`apps/web/src/components/game/useSnippet.ts`)
**Shared clock**
- `useGameConnection.ts` pings the server every 15 s and keeps the clock offset from the **fastest round trip** (its midpoint). `serverNow()` = local time + offset, so every browser agrees on when `startsAt` is, whatever its own clock says.

**Two audio elements**
- The game holds two `<audio>` elements for its whole life. Rounds alternate between them, so the next clip buffers on one while the current song is still playing on the other.
- Phones only play sound on an element a person has touched. The first tap or key press “unlocks” both, by briefly playing a silent clip, so later rounds can start on their own.
- If a browser still blocks it, a play button appears.

**Each round**
1. **Load.** When the round's view arrives, the idle element loads the preview URL **straight from Apple**. Nothing goes through our servers, and nothing is stored. It seeks to `offsetSec` while buffering.
2. **Start.** A timer fires at `startsAt`: the clip plays from `offsetSec`. A player whose audio was slow, or who joined late, starts at **where everyone else is** (`offsetSec + seconds late`). The clock doesn't wait for them, which keeps the timer fair.
3. **Clip limit.** While a player is still guessing they hear only the clip length; then it fades out quickly (250 ms).
4. **After answering.** Once they've answered, or the reveal is on, the song **keeps playing** from the shared position and loops the 30-second preview if needed.
5. **Wind-down.** During the reveal the song **fades out over 3 s** (`OUTRO_MS`), timed to be silent exactly when the next clip starts, or when the final scores appear. The fade is squared, not straight, so it sounds even.
6. **Volume.** It's remembered in `localStorage` (`gts-volume`).

### 4.9 Where things live in the database (main tables)
| Table | Holds |
|---|---|
| `profiles` | nickname, avatar colour, guest/account flag |
| `playlists` / `playlist_tracks` | playlists, and their songs in order with a status (`playlist_summaries` view gives the counts) |
| `songs` | one shared record per song key: title, artist, album, artwork, length, ISRC, aliases |
| `audio_matches` | Apple matches per song: `accepted` (one at most), `candidate` (needs review), `rejected` |
| `song_external_ids` | ids from the source (Spotify, Deezer, YouTube, iTunes) |
| `background_jobs` | one matching job per playlist, with progress counters and a lock |
| `game_rooms` / `game_players` | rooms, codes, settings, who's in and ready |
| `game_snapshots` | live game state for crash recovery (no user role can read it) |
| `games`, `game_rounds`, `player_answers`, `game_results`, `player_stats` | written by the server only, after each reveal and at the end (`leaderboard` view reads stats) |
| `friendships` | for the planned friends leaderboard (Phase 7) |

Row-level security is on everywhere. Browsers can change only their own profile, playlist details and track order or removals. Everything that decides a match or a game is written only by server code using the secret key.

---

## 5. History (commit by commit)

| Commit | What |
|---|---|
| `88e328a` | Rebuild on Next.js, Supabase and a game server (phases 2 and 3) |
| `0c4df4d` | Import from links, files and lists; match to previews (phases 4 and 5) |
| `6f9c07b` | Drop sign-in (every browser is an anonymous player); clearer, faster matching |
| `2dd3788` | Optional username + password accounts, no email |
| `d796bee` | No pre-round countdown, songs keep playing after you answer, motion added |
| `1701903` | Remove the 500-song playlist cap (10,000 safety ceiling, paged queries, 4 MB server action body limit) |
| `7f5da46` | The Supabase setup notice gives Vercel-specific steps when running on Vercel |
| `93b09ce` | Fade the outgoing song before the next round |
| `8ac4b0c` | Reveal shows who picked which option |
| `c470cb5` | Bold each player's pick on the scoreboard during the reveal |
| `a628af5` | Filter a playlist's songs by Needs review / Unavailable |
| `53211ba` | Match explicit songs through the artist's catalogue; “(Mixed)” counts as an alternate version; “Look again” covers review songs |

### Problems that were hit and fixed
| Problem | Fix |
|---|---|
| Vercel showed the “set up Supabase” notice | No environment variables had been added. They were added, then a redeploy **without build cache** (`NEXT_PUBLIC_` values are baked in at build time). |
| Lobby stuck online | Wrong game-server URL. Plain `guess-the-song-game.onrender.com` belongs to someone else; ours is `-417d`. |
| Long per-deployment Vercel URLs fail | They're login-protected and not in `ALLOWED_ORIGINS`. Always use the short URL. |
| Two game servers on one database | An old local server with matching on ran alongside Render. Never run a local game server with matching on while Render is live; use `MATCHING=off` locally. |
| Explicit songs never matched | Artist catalogue fallback (`53211ba`) |
| “(Mixed)” DJ-mix entries tied with originals | Added `mixed` to `ALTERNATE_VERSION` in `normalize.ts` |
| Playlist filter CSS didn't apply | Rules inside `@layer components` lose to Tailwind's `flex` utility. The rule is unlayered on purpose. |
| Lint error `react-hooks/immutability` setting `el.volume` in a loop | Moved into a module-level helper `setVolumes` |

---

## 6. Open items and known issues

**Waiting on the owner**
- **Browser helper:** the migration is applied; the code is uncommitted. After “commit and push”, check on the live site that the helping message appears and that matching is faster.
- Check that `53211ba` deployed on both Render and Vercel. The button should read “Look again for unmatched songs”.
- Click **Look again for unmatched songs** on one copy of “My Spotify Library (1)” and leave it about 35 minutes.
- The owner has **four copies** of “My Spotify Library (1)” (one of 500 songs, three of about 1,516). They may want to delete the extras.
- Add `YOUTUBE_API_KEY` to Vercel if YouTube imports are wanted.

**Proposed but not built**
- **Cover filter:** when the artist doesn't match at all, mark the song *unavailable* instead of *needs review*. The owner chose to build only the catalogue fallback and the re-match for now.
- **Possible speed-up:** check the artist's catalogue before searching the second store. Explicit songs would take about 2 calls instead of 3, but songs only sold in India would cost a wasted call first. The owner hasn't asked for this.

**Known limits**
- Songs that aren't on Apple at all, and songs by very prolific artists that fall outside the 200 returned, still fail. Estimated at about 30 of the 221.
- Artist names made only of symbols (“¥$”) can't be looked up.
- Render Free sleeps after 15 idle minutes: the first game takes about 50 s to start, and matching pauses while it sleeps, then resumes.
- Supabase Free pauses after 7 days of inactivity. Unpause it from the dashboard.
- Anonymous players live in browser cookies. Clearing site data or using another device starts a new player unless they created an account.

**Docs that are out of date** (fix when convenient)
- Root `README.md`, “Not yet”: it says the game server isn't hosted online. It is, on Render.

**Not verified visually**
- The bold pick on the scoreboard (`c470cb5`) wasn't checked in a live game, because a live room was mid-game at the time.

---

## 7. How to work with this owner

**Rules**
- **Commit or push only when asked.** The owner usually says “Commit and push” after testing on the live site. Both services deploy on push.
- **Ask before changing any decision in §2**, or adding a paid service, scraping, or AI.
- **Secrets:**
  - Never put the Supabase secret key in chat.
  - Never give it a `NEXT_PUBLIC_` prefix.
  - Never commit it. Never commit `.env.local`.
  - Writing `apps/web/.env.local` is blocked for the agent; don't retry it.
- **Supabase CLI** commands (`npx supabase db push --remote`, etc.; without `--remote` it targets a local Docker stack and fails) must run in the owner's own terminal. The CLI login lives in their keyring.
- **Don't run a game server with matching on while Render is live.** Local and Render share one database.

**Style**
- Short, plain-language answers. The owner isn't a deployment expert: give exact steps and say exactly what to paste.
- The owner tests on the live site and reports with screenshots.

### Local testing recipe
1. Look for rooms mid-game first, since local and live share the database. Don't start a local game server if any room is in `playing`/`question`/`reveal`.
2. Start the game server with matching off, from the repo root:
   ```
   MATCHING=off ALLOWED_ORIGINS="http://localhost:3001,http://127.0.0.1:3001" npm run dev -w server
   ```
3. Build and start the web app on port 3001: `npm run build -w web`, then `npx next start -p 3001` inside `apps/web`. Next 16 allows only one `next dev` per app folder, and stale dev servers have blocked testing before.
4. Two players on one machine: `http://localhost:3001` and `http://127.0.0.1:3001`. These have separate cookies, so they become separate players.
5. Afterwards, stop leftover processes on ports 3001 and 4000. Check each process's command line before killing it.

### Gotchas
- **Prettier:** the repo has no Prettier config. Run `npx prettier --write --single-quote --print-width 150 <file>` from the repo root. Several committed files aren't Prettier-formatted, so check the HEAD version first and only format files that already match. Otherwise you'll rewrite whole files.
- **Clock:** the owner's Windows clock runs about 37 s ahead of Supabase. Never compare local `Date.now()` with database timestamps.
- **Next 16** differs from older versions. Read `apps/web/AGENTS.md` and the docs in `node_modules/next/dist/docs/` before using unfamiliar Next APIs.
- **Server env files:** the game server's `start` script doesn't load env files; use `npm run dev -w server` locally.
- **Browser pane:** it auto-cancels `confirm()` dialogs, and background tabs throttle timers. Bring a tab to the front before trusting its game state.
- **Turbopack on Windows** can miss CSS appended from the shell; an edit through the editor makes it reload.
- **Debugging scripts:** in `apps/server/scripts/`, `playlist-status.ts <playlist-id>` prints a playlist's track statuses, and `try-match.ts` tries the matcher by hand. Run them from `apps/server` with `node --env-file=../web/.env.local`.

---

## 8. Suggested next focus

1. **Confirm the matching fix in production**, then build the **cover filter** if the owner still sees covers in review.
2. **Fix the out-of-date docs** listed in §6.
3. **Phase 6, modes:**
   - Race, Elimination and Team. Each implements the mode-rule interface in PLAN.md §4.
   - Turn them on in `packages/core/src/rooms.ts` (`available: true`).
   - Add engine tests and do a multi-player run.
4. **Phase 7:** profile, game history, global and friends leaderboards from `player_stats` / `game_results`. Stats must stay server-written only; add an RLS test.
5. **Phase 8:** security review, a load test with several rooms, a mobile pass, and deploy docs.
