import { describe, expect, it } from 'vitest';
import type { ItunesCandidate } from '@gts/core';
import { type HelperStore, Helpers } from '../src/helpers.ts';
import type { TrackRow } from '../src/matcher.ts';

const ALICE = 'alice';
const BOB = 'bob';
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function track(n: number, title: string, artist: string): TrackRow {
  return {
    id: ID(n),
    playlist_id: 'pl',
    swappable: false,
    song: { id: `song-${n}`, title, artist, album: null, duration_ms: null, isrc: null, artwork_url: null, release_year: null, genre: null },
  };
}

function apple(trackId: string, title: string, artist: string, storefront = 'US'): ItunesCandidate {
  return {
    trackId,
    title,
    artist,
    album: null,
    durationMs: null,
    previewUrl: `https://audio.example/${trackId}.m4a`,
    artworkUrl: null,
    releaseYear: null,
    genre: null,
    storefront,
  };
}

/** Alice owns tracks 1–5 and has borrowed 1–4. Track 6 is Bob's, borrowed by Bob. */
function setup(options: { rejected?: Record<string, string[]>; catalogue?: ItunesCandidate[]; lookupFails?: boolean } = {}) {
  const tracks = [
    track(1, 'Blinding Lights', 'The Weeknd'),
    track(2, 'Hallelujah', 'Leonard Cohen'),
    track(3, 'Levitating', 'Dua Lipa'),
    track(4, 'Kesariya', 'Arijit Singh'),
    track(5, 'Not Borrowed', 'Someone'),
    track(6, 'Bobs Song', 'Bob'),
  ];
  const leases = new Map<string, string>([
    [ID(1), ALICE],
    [ID(2), ALICE],
    [ID(3), ALICE],
    [ID(4), ALICE],
    [ID(6), BOB],
  ]);
  const released: { user: string; ids: string[]; checked: boolean }[] = [];
  const saved: { track: string; verdict: string; appleId: string; score: number }[] = [];
  const lookups: { ids: string[]; storefront: string }[] = [];
  const catalogue = new Map((options.catalogue ?? []).map((c) => [`${c.storefront}:${c.trackId}`, c]));

  const store: HelperStore = {
    claim: async () => [],
    leased: async (user, ids) => tracks.filter((t) => ids.includes(t.id) && leases.get(t.id) === user),
    rejected: async (songIds) => new Map(songIds.filter((id) => options.rejected?.[id]).map((id) => [id, new Set(options.rejected![id])])),
    release: async (user, ids, checked) => {
      released.push({ user, ids, checked });
    },
  };
  let now = 0;
  const helpers = new Helpers({
    store,
    storefronts: ['US', 'IN'],
    lookup: async (ids, storefront) => {
      lookups.push({ ids, storefront });
      if (options.lookupFails) throw new Error('Apple is down');
      return new Map(ids.flatMap((id) => (catalogue.has(`${storefront}:${id}`) ? [[id, catalogue.get(`${storefront}:${id}`)!] as const] : [])));
    },
    save: async (t, outcome) => {
      saved.push({ track: t.id, verdict: outcome.verdict, appleId: outcome.candidate.trackId, score: outcome.score });
    },
    now: () => now,
    log: () => {},
  });
  return { helpers, released, saved, lookups, tick: (ms: number) => (now += ms) };
}

describe('browser helper results', () => {
  it('looks every id up again, once per storefront, and saves by its own score', async () => {
    const t = setup({
      catalogue: [
        apple('101', 'Blinding Lights', 'The Weeknd'),
        apple('102', 'Hallelujah', 'Jeff Buckley'),
        apple('103', 'Totally Different', 'Nobody'),
        apple('104', 'Kesariya', 'Arijit Singh', 'IN'),
      ],
    });
    const reply = await t.helpers.submit(ALICE, {
      results: [
        // The browser's own scores are ignored: 103 claims 0.99 but is a different song.
        { trackId: ID(1), appleId: '101', storefront: 'US', score: 0.2 },
        { trackId: ID(2), appleId: '102', storefront: 'US', score: 0.99 },
        { trackId: ID(3), appleId: '103', storefront: 'US', score: 0.99 },
        { trackId: ID(4), appleId: '104', storefront: 'IN', score: 1 },
      ],
    });
    expect(reply).toEqual({ status: 200, body: { accepted: 2, review: 1, released: 1 } });
    expect(t.lookups).toEqual([
      { ids: ['101', '102', '103'], storefront: 'US' },
      { ids: ['104'], storefront: 'IN' },
    ]);
    expect(t.saved.map((s) => [s.track, s.verdict, s.appleId])).toEqual([
      [ID(1), 'accepted', '101'],
      [ID(2), 'review', '102'],
      [ID(4), 'accepted', '104'],
    ]);
    expect(t.saved[0]!.score).toBeGreaterThanOrEqual(0.85);
    // Saved songs are handed back; the below-threshold one goes back to the server as tried.
    expect(t.released).toEqual([
      { user: ALICE, ids: [ID(1), ID(2), ID(4)], checked: false },
      { user: ALICE, ids: [ID(3)], checked: true },
    ]);
  });

  it('ignores Apple ids Apple does not know, and ones the owner rejected', async () => {
    const t = setup({ catalogue: [apple('101', 'Blinding Lights', 'The Weeknd')], rejected: { 'song-1': ['101'] } });
    const reply = await t.helpers.submit(ALICE, {
      results: [
        { trackId: ID(1), appleId: '101', storefront: 'US' },
        { trackId: ID(2), appleId: '555', storefront: 'US' },
      ],
    });
    expect(reply.body).toEqual({ accepted: 0, review: 0, released: 2 });
    expect(t.saved).toEqual([]);
  });

  it('only looks at songs lent to this player: not unborrowed ones, not other players’', async () => {
    const t = setup({ catalogue: [apple('105', 'Not Borrowed', 'Someone'), apple('106', 'Bobs Song', 'Bob')] });
    const reply = await t.helpers.submit(ALICE, {
      results: [
        { trackId: ID(5), appleId: '105', storefront: 'US' },
        { trackId: ID(6), appleId: '106', storefront: 'US' },
        { trackId: ID(99), appleId: '106', storefront: 'US' },
      ],
    });
    expect(reply.body).toEqual({ accepted: 0, review: 0, released: 0 });
    expect(t.lookups).toEqual([]);
    expect(t.saved).toEqual([]);
    expect(t.released).toEqual([]);
  });

  it('never looks in a storefront the server does not use, and saves nothing when Apple can’t be asked', async () => {
    const t = setup({ catalogue: [apple('101', 'Blinding Lights', 'The Weeknd', 'GB')] });
    await t.helpers.submit(ALICE, { results: [{ trackId: ID(1), appleId: '101', storefront: 'GB' }] });
    expect(t.lookups).toEqual([]);
    const down = setup({ lookupFails: true, catalogue: [apple('101', 'Blinding Lights', 'The Weeknd')] });
    const reply = await down.helpers.submit(ALICE, { results: [{ trackId: ID(1), appleId: '101', storefront: 'US' }] });
    expect(reply.body).toEqual({ accepted: 0, review: 0, released: 1 });
    expect(down.saved).toEqual([]);
  });

  it('turns away malformed requests', async () => {
    const t = setup();
    expect((await t.helpers.submit(ALICE, { results: 'nope' })).status).toBe(400);
    expect((await t.helpers.submit(ALICE, null)).status).toBe(400);
    expect((await t.helpers.claim(ALICE, { playlistId: 'not-an-id' })).status).toBe(400);
    expect((await t.helpers.claim(ALICE, {})).status).toBe(400);
  });

  it('limits each player’s requests per minute', async () => {
    const t = setup();
    for (let i = 0; i < 8; i++) expect((await t.helpers.submit(ALICE, { results: [] })).status).toBe(200);
    const limited = await t.helpers.submit(ALICE, { results: [] });
    expect(limited.status).toBe(429);
    expect(limited.retryAfter).toBe(60);
    expect((await t.helpers.submit(BOB, { results: [] })).status).toBe(200); // per player
    t.tick(60_000);
    expect((await t.helpers.submit(ALICE, { results: [] })).status).toBe(200);

    for (let i = 0; i < 12; i++) expect((await t.helpers.claim(ALICE, { playlistId: ID(1) })).status).toBe(200);
    expect((await t.helpers.claim(ALICE, { playlistId: ID(1) })).status).toBe(429);
  });
});
