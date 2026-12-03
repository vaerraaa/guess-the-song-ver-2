import { describe, expect, it } from 'vitest';
import { HELPER_MAX_RESULTS, type ItunesCandidate, judgeHelperFind, lookupItunesTracks, parseHelperResults } from '../src/index.ts';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function candidate(trackId: string, title: string, artist: string): ItunesCandidate {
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
    storefront: 'US',
  };
}

describe('parseHelperResults', () => {
  it('reads a browser report: track ids, and the Apple id with its storefront', () => {
    expect(parseHelperResults({ results: [{ trackId: ID(1), appleId: '123', storefront: 'US', score: 0.93 }, { trackId: ID(2) }] })).toEqual([
      { trackId: ID(1), appleId: '123', storefront: 'US', score: 0.93 },
      { trackId: ID(2) },
    ]);
  });

  it('rejects things that are not a list', () => {
    expect(parseHelperResults(null)).toBeNull();
    expect(parseHelperResults('x')).toBeNull();
    expect(parseHelperResults({ results: 'x' })).toBeNull();
  });

  it('drops malformed entries, duplicates and anything past the limit', () => {
    const out = parseHelperResults({
      results: [
        { trackId: 'not-a-uuid', appleId: '1', storefront: 'US' },
        { trackId: ID(1), appleId: '1; drop table', storefront: 'US' },
        { trackId: ID(1), appleId: '2', storefront: 'US' }, // duplicate
        { trackId: ID(3), appleId: '3', storefront: 'usa' },
        { trackId: ID(4), appleId: '4' }, // no storefront
        { trackId: ID(5), score: 7 },
        5,
      ],
    });
    expect(out).toEqual([{ trackId: ID(1) }, { trackId: ID(3) }, { trackId: ID(4) }, { trackId: ID(5), score: 1 }]);
    const many = Array.from({ length: 30 }, (_, i) => ({ trackId: ID(i + 10) }));
    expect(parseHelperResults({ results: many })).toHaveLength(HELPER_MAX_RESULTS);
  });
});

describe('judgeHelperFind', () => {
  const song = { title: 'Blinding Lights', artist: 'The Weeknd' };

  it('accepts a clear match, asks about a near one, and ignores the rest', () => {
    expect(judgeHelperFind(song, candidate('1', 'Blinding Lights', 'The Weeknd'), new Set()).verdict).toBe('accepted');
    const near = judgeHelperFind(song, candidate('2', 'Blinding Lights', 'Weeknd Tribute Band'), new Set());
    expect(near.score).toBeGreaterThanOrEqual(0.6);
    expect(near.score).toBeLessThan(0.85);
    expect(near.verdict).toBe('review');
    expect(judgeHelperFind(song, candidate('3', 'Levitating', 'Dua Lipa'), new Set()).verdict).toBe('none');
  });

  it('ignores ids Apple does not know, and ones the owner rejected', () => {
    expect(judgeHelperFind(song, undefined, new Set())).toEqual({ verdict: 'none', score: 0 });
    expect(judgeHelperFind(song, candidate('1', 'Blinding Lights', 'The Weeknd'), new Set(['1']))).toEqual({ verdict: 'none', score: 0 });
  });
});

describe('lookupItunesTracks', () => {
  it('asks for every id in one call and leaves unknown ones out', async () => {
    const urls: string[] = [];
    const fake = (async (url: string) => {
      urls.push(url);
      const results = [{ kind: 'song', trackId: 11, trackName: 'A', artistName: 'B', previewUrl: 'https://audio.example/11.m4a' }];
      return new Response(JSON.stringify({ results }), { status: 200 });
    }) as unknown as typeof fetch;
    const found = await lookupItunesTracks(['11', '12', 'x', '11'], 'IN', fake);
    expect(urls).toEqual(['https://itunes.apple.com/lookup?id=11,12&entity=song&country=in']);
    expect([...found.keys()]).toEqual(['11']);
    expect(found.get('11')?.storefront).toBe('IN');
    expect(await lookupItunesTracks(['x'], 'US', fake)).toEqual(new Map());
  });
});
