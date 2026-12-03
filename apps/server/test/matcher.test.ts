import { describe, expect, it } from 'vitest';
import type { ItunesCandidate } from '../src/audio.ts';
import { RateLimiter, artistNames, createCatalogue, findBestMatch, searchTerm } from '../src/matcher.ts';

function candidate(trackId: string, title: string, artist: string, storefront = 'US', durationMs: number | null = null): ItunesCandidate {
  return { trackId, title, artist, album: null, durationMs, previewUrl: `https://audio.example/${trackId}.m4a`, artworkUrl: null, releaseYear: null, genre: null, storefront };
}

function fakeSearch(byStore: Record<string, ItunesCandidate[]>) {
  const calls: string[] = [];
  return {
    calls,
    search: async (term: string, storefront: string) => {
      calls.push(`${storefront}:${term}`);
      return byStore[storefront] ?? [];
    },
  };
}

describe('findBestMatch', () => {
  it('searches with the core title and main artist', () => {
    expect(searchTerm('Despacito (feat. Justin Bieber) - Remix', 'Luis Fonsi, Daddy Yankee')).toBe('despacito luis fonsi');
  });

  it('accepts a clear match in the first storefront and stops there', async () => {
    const s = fakeSearch({ US: [candidate('2', 'Blinding Lights (Remix)', 'The Weeknd'), candidate('1', 'Blinding Lights', 'The Weeknd')], IN: [] });
    const out = await findBestMatch({ title: 'Blinding Lights', artist: 'The Weeknd', swappable: false }, ['US', 'IN'], s.search);
    expect(out).toMatchObject({ verdict: 'accepted', swapped: false });
    expect(out.candidate?.trackId).toBe('1');
    expect(s.calls).toEqual(['US:blinding lights the weeknd']);
  });

  it('tries the next storefront when the first has nothing good', async () => {
    const s = fakeSearch({ US: [candidate('9', 'Kesariya (Remix)', 'DJ Someone')], IN: [candidate('5', 'Kesariya (From "Brahmastra")', 'Pritam, Arijit Singh & Amitabh Bhattacharya', 'IN')] });
    const out = await findBestMatch({ title: 'Kesariya', artist: 'Arijit Singh', swappable: false }, ['US', 'IN'], s.search);
    expect(out.verdict).toBe('accepted');
    expect(out.candidate).toMatchObject({ trackId: '5', storefront: 'IN' });
    expect(s.calls).toHaveLength(2);
  });

  it('reads a swappable "Artist - Title" the other way round when that matches better', async () => {
    const s = fakeSearch({ US: [candidate('7', 'Levitating', 'Dua Lipa')] });
    // Pasted as "Dua Lipa - Levitating", so the parser guessed title "Dua Lipa", artist "Levitating".
    const out = await findBestMatch({ title: 'Dua Lipa', artist: 'Levitating', swappable: true }, ['US'], s.search);
    expect(out).toMatchObject({ verdict: 'accepted', swapped: true });
    const strict = await findBestMatch({ title: 'Dua Lipa', artist: 'Levitating', swappable: false }, ['US'], s.search);
    expect(strict.verdict).toBe('none');
  });

  it('skips results the owner rejected, and reports near misses for review', async () => {
    const s = fakeSearch({ US: [candidate('1', 'Hallelujah', 'Leonard Cohen'), candidate('2', 'Hallelujah', 'Jeff Buckley')] });
    const out = await findBestMatch({ title: 'Hallelujah', artist: 'Leonard Cohen', swappable: false }, ['US'], s.search, new Set(['1']));
    expect(out.candidate?.trackId).toBe('2');
    expect(out.verdict).not.toBe('accepted');
  });

  it('finds nothing when nothing comes back', async () => {
    const out = await findBestMatch({ title: 'Unknown', artist: 'Nobody', swappable: false }, ['US'], fakeSearch({}).search);
    expect(out).toEqual({ verdict: 'none', score: 0, candidate: null, swapped: false });
  });

  it('falls back to the artist catalogue when search only finds covers (explicit songs are hidden)', async () => {
    const s = fakeSearch({ US: [candidate('1', 'Mo Bamba', 'Blkd Out'), candidate('2', 'Mo Bamba (Karaoke Version)', 'B Lou')], IN: [] });
    const asked: string[] = [];
    const catalogue = async (artist: string, storefront: string) => {
      asked.push(`${storefront}:${artist}`);
      return [candidate('8', 'Mo Bamba (Mixed)', 'Sheck Wes'), candidate('9', 'Mo Bamba', 'Sheck Wes'), candidate('10', 'Live Sheck Wes', 'Sheck Wes')];
    };
    const out = await findBestMatch({ title: 'Mo Bamba', artist: 'Sheck Wes', swappable: false }, ['US', 'IN'], s.search, new Set(), catalogue);
    expect(out).toMatchObject({ verdict: 'accepted', candidate: { trackId: '9' } });
    // Both storefronts searched first; the catalogue only until something is certain.
    expect(s.calls).toHaveLength(2);
    expect(asked).toEqual(['US:Sheck Wes']);
  });

  it('leaves the catalogue alone when search already found the song, and skips rejected ones in it', async () => {
    let used = 0;
    const catalogue = async () => {
      used++;
      return [candidate('3', 'Hallelujah', 'Leonard Cohen')];
    };
    await findBestMatch({ title: 'Blinding Lights', artist: 'The Weeknd', swappable: false }, ['US'], fakeSearch({ US: [candidate('1', 'Blinding Lights', 'The Weeknd')] }).search, new Set(), catalogue);
    expect(used).toBe(0);
    const out = await findBestMatch({ title: 'Hallelujah', artist: 'Leonard Cohen', swappable: false }, ['US'], fakeSearch({}).search, new Set(['3']), catalogue);
    expect(out.candidate).toBeNull();
    expect(used).toBe(1);
  });
});

describe('artist catalogue', () => {
  it('names an artist by the whole lead credit, then the part before a comma', () => {
    expect(artistNames('Tyler, The Creator')).toEqual(['tyler the creator', 'tyler']);
    expect(artistNames('Calvin Harris feat. Dua Lipa')).toEqual(['calvin harris']);
    expect(artistNames('Lil Nas X, Billy Ray Cyrus')).toEqual(['lil nas x billy ray cyrus', 'lil nas x']);
    expect(artistNames('¥$')).toEqual([]);
  });

  function fakeItunes(artists: Record<string, { id: string; name: string }[]>) {
    const calls: string[] = [];
    return {
      calls,
      searchArtists: async (name: string, storefront: string) => {
        calls.push(`artist ${storefront}:${name}`);
        return artists[name] ?? [];
      },
      lookupSongs: async (id: string, storefront: string) => {
        calls.push(`lookup ${storefront}:${id}`);
        return [candidate(`${id}-1`, 'A Song', 'Someone', storefront)];
      },
    };
  }

  it('finds the artist by name, ignoring other artists, and reuses the list', async () => {
    const api = fakeItunes({ 'tyler the creator': [{ id: '5', name: 'Tyler Childers' }, { id: '6', name: 'Tyler, The Creator' }] });
    const catalogue = createCatalogue(api.searchArtists, api.lookupSongs);
    const songs = await catalogue('Tyler, The Creator', 'US', []);
    expect(songs[0]?.trackId).toBe('6-1');
    await catalogue('Tyler, The Creator', 'US', []);
    expect(api.calls).toEqual(['artist US:tyler the creator', 'lookup US:6']);
  });

  it('uses an artist id from the search results, and remembers artists Apple lacks', async () => {
    const api = fakeItunes({});
    const catalogue = createCatalogue(api.searchArtists, api.lookupSongs);
    const seen = [{ ...candidate('1', 'ALL RED', 'Playboi Carti'), artistId: '77' }, { ...candidate('2', 'Other', 'Mustard & Playboi Carti'), artistId: '12' }];
    await catalogue('Playboi Carti', 'US', seen);
    expect(api.calls).toEqual(['lookup US:77']);
    expect(await catalogue('Nobody Known', 'US', [])).toEqual([]);
    expect(await catalogue('Nobody Known', 'US', [])).toEqual([]);
    expect(api.calls.filter((c) => c.includes('nobody'))).toEqual(['artist US:nobody known']);
  });
});

describe('RateLimiter', () => {
  it('spaces calls out and honours a pause', async () => {
    let t = 0;
    const limiter = new RateLimiter(60_000, () => t); // 1 ms apart, so the test stays fast
    await limiter.take();
    await limiter.take();
    limiter.pause(5);
    const start = Date.now();
    await limiter.take();
    expect(Date.now() - start).toBeGreaterThanOrEqual(3);
    t = 1_000;
    const quick = Date.now();
    await limiter.take();
    expect(Date.now() - quick).toBeLessThan(50);
  });

  it('reports how long a pause has left, and only for real pauses', () => {
    let t = 0;
    const limiter = new RateLimiter(20, () => t);
    void limiter.take();
    void limiter.take(); // the normal 3 s gap is not a pause
    expect(limiter.pausedForMs).toBe(0);
    limiter.pause(60_000);
    t = 15_000;
    expect(limiter.pausedForMs).toBe(45_000);
    t = 61_000;
    expect(limiter.pausedForMs).toBe(0);
  });
});
