import { describe, expect, it } from 'vitest';
import {
  MATCH_ACCEPT,
  MATCH_REVIEW,
  MAX_IMPORT_TRACKS,
  decodeText,
  detectSource,
  matchVerdict,
  parseAppleXml,
  parseDelimited,
  parseImportFile,
  parseList,
  parseSpotifyExport,
  parseYoutubeVideo,
  scoreCandidate,
  splitDelimitedLine,
} from '../src/index.ts';

const utf8 = (s: string) => new TextEncoder().encode(s);
function utf16le(s: string, bom = true): Uint8Array {
  const out = new Uint8Array((bom ? 2 : 0) + s.length * 2);
  let i = 0;
  if (bom) {
    out[i++] = 0xff;
    out[i++] = 0xfe;
  }
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    out[i++] = c & 0xff;
    out[i++] = c >> 8;
  }
  return out;
}

describe('detectSource', () => {
  it('recognises Deezer playlists, albums and short links', () => {
    expect(detectSource('https://www.deezer.com/en/playlist/3155776842')).toEqual({ kind: 'deezer', type: 'playlist', id: '3155776842' });
    expect(detectSource('deezer.com/album/302127')).toEqual({ kind: 'deezer', type: 'album', id: '302127' });
    expect(detectSource('https://link.deezer.com/s/30ABCdef')).toEqual({ kind: 'deezer_short', url: 'https://link.deezer.com/s/30ABCdef' });
    expect(detectSource('https://www.deezer.com/track/3135556').kind).toBe('unsupported');
  });

  it('recognises YouTube and YouTube Music playlists and refuses mixes and private lists', () => {
    expect(detectSource('https://music.youtube.com/playlist?list=PL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM')).toEqual({
      kind: 'youtube',
      listId: 'PL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM',
      music: true,
    });
    expect(detectSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijk12345')).toMatchObject({ kind: 'youtube', listId: 'PLabcdefghijk12345', music: false });
    expect(detectSource('https://music.youtube.com/browse/VLPLabcdefghijk12345')).toMatchObject({ kind: 'youtube', listId: 'PLabcdefghijk12345' });
    expect(detectSource('https://music.youtube.com/playlist?list=OLAK5uy_abcdefghijklmnop')).toMatchObject({ kind: 'youtube' });
    expect(detectSource('https://www.youtube.com/watch?v=x&list=RDdQw4w9WgXcQ').kind).toBe('unsupported');
    expect(detectSource('https://music.youtube.com/playlist?list=LM').kind).toBe('unsupported');
    expect(detectSource('https://youtu.be/dQw4w9WgXcQ').kind).toBe('unsupported');
  });

  it('tells Apple Music albums (readable) from playlists (not readable)', () => {
    expect(detectSource('https://music.apple.com/in/album/discovery/697194953')).toEqual({ kind: 'apple_music', type: 'album', id: '697194953', storefront: 'IN' });
    expect(detectSource('https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb')).toMatchObject({ kind: 'apple_music', type: 'playlist' });
  });

  it('recognises Spotify links and rejects junk', () => {
    expect(detectSource('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc')).toEqual({ kind: 'spotify', type: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' });
    expect(detectSource('https://open.spotify.com/intl-de/album/4aawyAB9vmqN3uQ7FjRGTy')).toMatchObject({ kind: 'spotify', type: 'album' });
    expect(detectSource('not a link at all')).toEqual({ kind: 'invalid' });
    expect(detectSource('javascript:alert(1)')).toEqual({ kind: 'invalid' });
    expect(detectSource('https://example.com/playlist/1').kind).toBe('unsupported');
  });
});

describe('decodeText', () => {
  it('reads UTF-8, UTF-8 with BOM and UTF-16 with or without a BOM', () => {
    expect(decodeText(utf8('Beyoncé'))).toBe('Beyoncé');
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('Hi')]))).toBe('Hi');
    expect(decodeText(utf16le('Name\tArtist'))).toBe('Name\tArtist');
    expect(decodeText(utf16le('Name\tArtist', false))).toBe('Name\tArtist');
  });
});

describe('delimited files', () => {
  it('splits quoted CSV fields', () => {
    expect(splitDelimitedLine('"Hello, World",Adele,"Say ""hi"""', ',')).toEqual(['Hello, World', 'Adele', 'Say "hi"']);
  });

  it('reads an Exportify-style CSV', () => {
    const csv = [
      '"Track URI","Track Name","Album Name","Artist Name(s)","Release Date","Duration (ms)","ISRC"',
      '"spotify:track:0VjIjW4GlUZAMYd2vXMi3b","Blinding Lights","After Hours","The Weeknd","2020-03-20","200040","USUG11904206"',
      '"spotify:track:7qiZfU4dY1lWllzX7mPBI3","Shape of You","÷ (Deluxe)","Ed Sheeran","2017-03-03","233712","GBAHS1600463"',
      '"spotify:track:6habFhsOp2NvshLv26DqMb","Despacito - Remix","Despacito Feat. Justin Bieber (Remix)","Luis Fonsi;Daddy Yankee;Justin Bieber","2017","228826",""',
    ].join('\n');
    const out = parseDelimited(csv);
    expect(out.format).toBe('CSV file');
    expect(out.rows).toHaveLength(3);
    expect(out.rows[0]).toEqual({
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'After Hours',
      durationMs: 200040,
      isrc: 'USUG11904206',
      sourceId: { provider: 'spotify', id: '0VjIjW4GlUZAMYd2vXMi3b' },
    });
    expect(out.rows[2]!.artist).toBe('Luis Fonsi, Daddy Yankee, Justin Bieber');
    expect(out.rows[2]!.isrc).toBeUndefined();
  });

  it('reads Apple Music’s UTF-16 “Export Playlist” text file', () => {
    const txt = [
      'Name\tArtist\tComposer\tAlbum\tGrouping\tWork\tMovement Number\tMovement Count\tMovement Name\tGenre\tSize\tTime\tDisc Number',
      'Levitating\tDua Lipa\tClarence Coffee Jr.\tFuture Nostalgia\t\t\t\t\t\tPop\t8012345\t203\t1',
      'Kesariya\tPritam & Arijit Singh\tPritam\tBrahmastra\t\t\t\t\t\tBollywood\t7012345\t268\t1',
    ].join('\r');
    const parsed = parseImportFile('My Playlist.txt', utf16le(txt));
    expect(parsed.format).toBe('Apple Music export');
    expect(parsed.playlists[0]!.name).toBe('My Playlist');
    expect(parsed.playlists[0]!.rows).toEqual([
      { title: 'Levitating', artist: 'Dua Lipa', album: 'Future Nostalgia', durationMs: 203000 },
      { title: 'Kesariya', artist: 'Pritam & Arijit Singh', album: 'Brahmastra', durationMs: 268000 },
    ]);
  });

  it('falls back to “Title - Artist” lines without a header and skips lines with no artist', () => {
    const out = parseDelimited('1. Blinding Lights - The Weeknd\nJust a title\nHello by Adele');
    expect(out.rows).toEqual([
      { title: 'Blinding Lights', artist: 'The Weeknd', swappable: true },
      { title: 'Hello', artist: 'Adele' },
    ]);
    expect(out.skipped).toBe(1);
  });

  it('keeps a long list whole (there is no 500-song limit any more)', () => {
    const lines = Array.from({ length: 2_000 }, (_, i) => `Song ${i} - Artist ${i}`);
    const out = parseList(lines.join('\n'));
    expect(out.rows).toHaveLength(2_000);
    expect(out.overLimit).toBe(0);
  });

  it('drops duplicates and stops at the import limit', () => {
    const lines = Array.from({ length: MAX_IMPORT_TRACKS + 5 }, (_, i) => `Song ${i} - Artist ${i}`);
    const out = parseList(['Same - Band', 'Same - Band', ...lines].join('\n'));
    expect(out.rows[0]).toMatchObject({ title: 'Same' });
    expect(out.rows[1]).toMatchObject({ title: 'Song 0' });
    expect(out.rows).toHaveLength(MAX_IMPORT_TRACKS);
  });
});

describe('Spotify data export', () => {
  it('reads every playlist in Playlist1.json and skips podcast episodes', () => {
    const json = JSON.stringify({
      playlists: [
        {
          name: 'Road trip',
          lastModifiedDate: '2026-01-01',
          items: [
            { track: { trackName: 'Mr. Brightside', artistName: 'The Killers', albumName: 'Hot Fuss', trackUri: 'spotify:track:003vvx7Niy0yvhvHt4a68B' }, episode: null },
            { track: null, episode: { episodeName: 'A podcast' } },
          ],
        },
        { name: 'Empty', items: [] },
      ],
    });
    const out = parseSpotifyExport(json)!;
    expect(out.playlists).toHaveLength(2);
    expect(out.playlists[0]).toMatchObject({ name: 'Road trip', skipped: 1 });
    expect(out.playlists[0]!.rows).toEqual([
      { title: 'Mr. Brightside', artist: 'The Killers', album: 'Hot Fuss', sourceId: { provider: 'spotify', id: '003vvx7Niy0yvhvHt4a68B' } },
    ]);
    expect(parseSpotifyExport('{"tracks":[{"artist":"Queen","album":"A Night at the Opera","track":"Bohemian Rhapsody","uri":"spotify:track:x"}]}')!.playlists[0]!.rows[0]).toEqual({
      title: 'Bohemian Rhapsody',
      artist: 'Queen',
      album: 'A Night at the Opera',
    });
    expect(parseSpotifyExport('not json')).toBeNull();
    expect(parseSpotifyExport('{"other":1}')).toBeNull();
  });
});

describe('Apple Music XML export', () => {
  it('reads tracks in playlist order and decodes entities', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Tracks</key><dict>
  <key>10</key><dict><key>Track ID</key><integer>10</integer><key>Name</key><string>Rock &amp; Roll</string><key>Artist</key><string>Led Zeppelin</string><key>Total Time</key><integer>220000</integer></dict>
  <key>11</key><dict><key>Track ID</key><integer>11</integer><key>Name</key><string>Café del Mar</string><key>Artist</key><string>Energy 52</string></dict>
</dict>
<key>Playlists</key><array><dict><key>Name</key><string>Mix &#38; Match</string><key>Playlist Items</key><array>
  <dict><key>Track ID</key><integer>11</integer></dict>
  <dict><key>Track ID</key><integer>10</integer></dict>
</array></dict></array>
</dict></plist>`;
    const out = parseAppleXml(xml)!;
    expect(out.name).toBe('Mix & Match');
    expect(out.rows.map((r) => r.title)).toEqual(['Café del Mar', 'Rock & Roll']);
    expect(out.rows[1]!.durationMs).toBe(220000);
    expect(parseAppleXml('<html></html>')).toBeNull();
  });
});

describe('YouTube titles', () => {
  it('trusts “Artist - Topic” channels', () => {
    expect(parseYoutubeVideo('Blinding Lights', 'The Weeknd - Topic')).toEqual({ title: 'Blinding Lights', artist: 'The Weeknd' });
  });
  it('splits “Artist - Title (Official Video)” and marks it swappable', () => {
    expect(parseYoutubeVideo('Dua Lipa - Levitating (Official Music Video)', 'Dua Lipa')).toEqual({ title: 'Levitating', artist: 'Dua Lipa', swappable: true });
    expect(parseYoutubeVideo('Kesariya - Brahmastra | Ranbir Kapoor | Pritam | Arijit Singh', 'Sony Music India')).toEqual({
      title: 'Brahmastra',
      artist: 'Kesariya',
      swappable: true,
    });
  });
  it('falls back to the channel name and skips removed videos', () => {
    expect(parseYoutubeVideo('Bad Guy [Official Audio]', 'BillieEilishVEVO')).toEqual({ title: 'Bad Guy', artist: 'BillieEilish' });
    expect(parseYoutubeVideo('Deleted video', '')).toBeNull();
    expect(parseYoutubeVideo('Private video', 'x')).toBeNull();
  });
});

describe('scoreCandidate', () => {
  const wanted = { title: 'Blinding Lights', artist: 'The Weeknd', durationMs: 200040 };
  it('accepts the same song and tolerates tags and featured artists', () => {
    expect(scoreCandidate(wanted, { title: 'Blinding Lights', artist: 'The Weeknd', durationMs: 200040 })).toBe(1);
    expect(scoreCandidate({ title: 'Despacito', artist: 'Luis Fonsi, Daddy Yankee' }, { title: 'Despacito (feat. Daddy Yankee)', artist: 'Luis Fonsi & Daddy Yankee' })).toBeGreaterThanOrEqual(MATCH_ACCEPT);
    expect(scoreCandidate({ title: 'Hey Jude', artist: 'The Beatles' }, { title: 'Hey Jude - Remastered 2015', artist: 'The Beatles' })).toBeGreaterThanOrEqual(MATCH_ACCEPT);
  });
  it('pushes down remixes, live and karaoke versions unless asked for', () => {
    expect(scoreCandidate(wanted, { title: 'Blinding Lights (Remix)', artist: 'The Weeknd' })).toBeLessThan(MATCH_ACCEPT);
    expect(scoreCandidate(wanted, { title: 'Blinding Lights (Karaoke Version)', artist: 'Sing King' })).toBeLessThan(MATCH_REVIEW);
    expect(scoreCandidate({ title: 'Blinding Lights (Remix)', artist: 'The Weeknd' }, { title: 'Blinding Lights (Remix)', artist: 'The Weeknd' })).toBe(1);
  });
  it('rejects a different song and trusts a shared ISRC', () => {
    expect(scoreCandidate(wanted, { title: 'Save Your Tears', artist: 'The Weeknd' })).toBeLessThan(MATCH_REVIEW);
    expect(scoreCandidate({ ...wanted, isrc: 'USUG11904206' }, { title: 'Something else', artist: 'x', isrc: 'USUG11904206' })).toBe(1);
  });
  it('puts a cover by another artist up for review at most', () => {
    const s = scoreCandidate({ title: 'Hallelujah', artist: 'Leonard Cohen' }, { title: 'Hallelujah', artist: 'Jeff Buckley' });
    expect(s).toBeLessThan(MATCH_ACCEPT);
  });
  it('gives verdicts by threshold', () => {
    expect(matchVerdict(0.9)).toBe('accepted');
    expect(matchVerdict(0.7)).toBe('review');
    expect(matchVerdict(0.2)).toBe('none');
  });
});
