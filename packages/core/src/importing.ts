// Playlist importing: recognise playlist links, read exported playlist files, clean up video
// titles and score audio-match candidates. Pure functions, shared by the browser (file previews),
// the web server (link imports) and the game server (matching). No AI, no scraping.

import { ALTERNATE_VERSION, basicNormalize, coreTitle, similarity, splitArtists } from './normalize.ts';
import { parseTrackList } from './trackList.ts';
import { TEXT_LIMITS, cleanText } from './types.ts';

/**
 * A safety ceiling, not a size anyone should meet: the most songs one import takes, and one
 * playlist holds. It matches Spotify's own playlist maximum (YouTube's is 5,000), so real
 * playlists fit whole; it only stops a runaway paste from filling the free database.
 */
export const MAX_IMPORT_TRACKS = 10_000;

// ── Links ─────────────────────────────────────────────────────────────────────────────────────

export type SourceLink =
  | { kind: 'deezer'; type: 'playlist' | 'album'; id: string }
  /** A Deezer short link (link.deezer.com/s/…); the server follows it once to find the real link. */
  | { kind: 'deezer_short'; url: string }
  | { kind: 'youtube'; listId: string; music: boolean }
  | { kind: 'apple_music'; type: 'album'; id: string; storefront: string }
  /** Apple Music playlists and songs: no free official API can read them. */
  | { kind: 'apple_music'; type: 'playlist' | 'other'; id: string; storefront: string }
  | { kind: 'spotify'; type: string; id: string }
  | { kind: 'unsupported'; reason: string }
  | { kind: 'invalid' };

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);

/** What a pasted link points to. Never fetches anything. */
export function detectSource(input: string): SourceLink {
  let url: URL;
  try {
    const raw = String(input ?? '').trim();
    url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { kind: 'invalid' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { kind: 'invalid' };
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'deezer.com' || host === 'www.deezer.com') {
    // /playlist/123 or /en/playlist/123
    const at = parts.findIndex((p) => p === 'playlist' || p === 'album');
    const id = at >= 0 ? parts[at + 1] : undefined;
    if (id && /^\d{1,20}$/.test(id)) return { kind: 'deezer', type: parts[at] as 'playlist' | 'album', id };
    return { kind: 'unsupported', reason: 'Paste a link to a Deezer playlist or album.' };
  }
  if (host === 'link.deezer.com' || host === 'deezer.page.link') {
    return parts.length ? { kind: 'deezer_short', url: `https://${host}${url.pathname}` } : { kind: 'invalid' };
  }

  if (YOUTUBE_HOSTS.has(host)) {
    let list = url.searchParams.get('list') ?? '';
    // music.youtube.com/browse/VLPL… is a playlist page too.
    if (!list && parts[0] === 'browse' && parts[1]?.startsWith('VL')) list = parts[1].slice(2);
    if (!list) return { kind: 'unsupported', reason: 'That’s a single video. Paste a link to a YouTube or YouTube Music playlist (it has “list=” in it).' };
    if (/^RD/.test(list)) return { kind: 'unsupported', reason: 'That’s an automatic YouTube mix, which changes for every listener. Save the songs to a playlist and paste that link instead.' };
    if (list === 'LL' || list === 'LM' || list === 'WL') return { kind: 'unsupported', reason: 'Liked songs and Watch later are private to you. Copy them to a public or unlisted playlist and paste that link.' };
    if (!/^[A-Za-z0-9_-]{10,64}$/.test(list)) return { kind: 'invalid' };
    return { kind: 'youtube', listId: list, music: host === 'music.youtube.com' };
  }

  if (host === 'music.apple.com' || host === 'itunes.apple.com' || host === 'geo.music.apple.com') {
    // /us/album/name/1440857781 or /us/playlist/name/pl.u-abc
    const storefront = /^[a-z]{2}$/.test(parts[0] ?? '') ? parts[0]!.toUpperCase() : 'US';
    const typeAt = parts.findIndex((p) => p === 'album' || p === 'playlist' || p === 'song');
    const type = parts[typeAt];
    const id = parts[parts.length - 1] ?? '';
    if (type === 'album' && /^\d{1,20}$/.test(id)) return { kind: 'apple_music', type: 'album', id, storefront };
    return { kind: 'apple_music', type: type === 'playlist' ? 'playlist' : 'other', id, storefront };
  }

  if (host === 'open.spotify.com' || host === 'spotify.link' || host === 'spotify.app.link') {
    const typeAt = parts.findIndex((p) => ['playlist', 'album', 'track', 'artist', 'show', 'episode'].includes(p));
    return { kind: 'spotify', type: typeAt >= 0 ? parts[typeAt]! : 'link', id: typeAt >= 0 ? (parts[typeAt + 1] ?? '') : '' };
  }

  return { kind: 'unsupported', reason: 'Paste a playlist link from YouTube, YouTube Music, Deezer or an Apple Music album, or upload an exported file.' };
}

// ── Files ─────────────────────────────────────────────────────────────────────────────────────

/** Decode a text file: UTF-8, or UTF-16 (Apple Music's playlist export), with or without a BOM. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  // No BOM: lots of zero bytes means UTF-16; their position says which byte order.
  const sample = bytes.subarray(0, 400);
  let evenZeros = 0;
  let oddZeros = 0;
  for (let i = 0; i < sample.length; i++) if (sample[i] === 0) (i % 2 ? oddZeros++ : evenZeros++);
  if (oddZeros > sample.length / 4) return new TextDecoder('utf-16le').decode(bytes);
  if (evenZeros > sample.length / 4) return new TextDecoder('utf-16be').decode(bytes);
  return new TextDecoder('utf-8').decode(bytes);
}

/** A track read from a file, link or list, before it is saved. */
export interface ImportRow {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  isrc?: string;
  artworkUrl?: string;
  /** Where this row came from, kept for exact re-matching later. */
  sourceId?: { provider: 'deezer' | 'youtube' | 'spotify' | 'apple_music' | 'itunes'; id: string; storefront?: string };
  /** "A - B" might be "Artist - Title". Matching tries both readings. */
  swappable?: boolean;
}

export interface ParsedImport {
  /** A name for the playlist, when the file or link has one. */
  name?: string;
  rows: ImportRow[];
  /** Lines or items that couldn't be read as a song (no artist, an episode, a local file…). */
  skipped: number;
  /** Rows left out because the import was over the limit. */
  overLimit: number;
  format: string;
}

/** Several playlists in one file (Spotify's data export). */
export interface ParsedPlaylists {
  playlists: ParsedImport[];
  format: string;
}

/** Split one CSV/TSV line, honouring double-quoted fields (RFC 4180). */
export function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      out.push(field);
      field = '';
    } else field += c;
  }
  out.push(field);
  return out;
}

/** Split CSV text into records. Quoted fields may contain line breaks. */
function splitRecords(text: string): string[] {
  const records: string[] = [];
  let current = '';
  let quotes = 0;
  for (const line of text.split(/\r\n|\n|\r/)) {
    current = current ? `${current}\n${line}` : line;
    quotes += (line.match(/"/g) ?? []).length;
    if (quotes % 2 === 0) {
      records.push(current);
      current = '';
      quotes = 0;
    }
  }
  if (current) records.push(current);
  return records;
}

const COLUMN_NAMES: Record<'title' | 'artist' | 'album' | 'isrc' | 'durationMs' | 'durationSec' | 'duration' | 'uri', string[]> = {
  title: ['track name', 'title', 'name', 'song', 'song name', 'song title', 'track', 'track title'],
  artist: ['artist name(s)', 'artist names', 'artist name', 'artist', 'artists', 'album artist', 'performer', 'creator'],
  album: ['album name', 'album', 'album title'],
  isrc: ['isrc'],
  durationMs: ['duration (ms)', 'track duration (ms)', 'duration_ms', 'duration ms'],
  durationSec: ['time', 'total time'], // Apple Music's export: seconds
  duration: ['duration', 'length'], // seconds or m:ss
  uri: ['track uri', 'spotify uri', 'uri', 'spotify id', 'track id'],
};

function findColumn(headers: string[], names: string[]): number {
  for (const name of names) {
    const at = headers.indexOf(name);
    if (at >= 0) return at;
  }
  return -1;
}

function parseDuration(value: string, unit: 'ms' | 's' | 'auto'): number | undefined {
  const v = value.trim();
  if (!v) return undefined;
  if (unit === 'auto' && /^\d{1,3}:\d{2}(:\d{2})?$/.test(v)) {
    const nums = v.split(':').map(Number);
    const sec = nums.reduce((acc, n) => acc * 60 + n, 0);
    return sec > 0 ? sec * 1000 : undefined;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const ms = unit === 'ms' ? n : unit === 's' ? n * 1000 : n > 20_000 ? n : n * 1000;
  return ms < 24 * 3600_000 ? Math.round(ms) : undefined;
}

export function cleanIsrc(value: unknown): string | undefined {
  const isrc = String(value ?? '').replace(/[-\s]/g, '').toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(isrc) ? isrc : undefined;
}

/** Keep the first artist list readable: "A;B" or "A, B" (Exportify) becomes "A, B". */
function tidyArtists(value: string): string {
  return value
    .split(/\s*;\s*/)
    .filter(Boolean)
    .join(', ');
}

/** Clean a row and drop it if it isn't a song we can look for. */
export function finishRow(row: ImportRow): ImportRow | null {
  const title = cleanText(row.title, TEXT_LIMITS.title);
  const artist = cleanText(row.artist, TEXT_LIMITS.artist);
  if (!title || !artist || basicNormalize(title).length < 1) return null;
  const out: ImportRow = { title, artist };
  const album = cleanText(row.album ?? '', TEXT_LIMITS.album);
  if (album) out.album = album;
  if (row.durationMs && Number.isFinite(row.durationMs) && row.durationMs > 0) out.durationMs = Math.round(row.durationMs);
  const isrc = cleanIsrc(row.isrc);
  if (isrc) out.isrc = isrc;
  if (row.artworkUrl?.startsWith('https://') && row.artworkUrl.length <= 500) out.artworkUrl = row.artworkUrl;
  if (row.sourceId && /^[\w.:-]{1,100}$/.test(row.sourceId.id)) {
    out.sourceId = { provider: row.sourceId.provider, id: row.sourceId.id };
    if (row.sourceId.storefront && /^[A-Z]{2}$/.test(row.sourceId.storefront)) out.sourceId.storefront = row.sourceId.storefront;
  }
  if (row.swappable) out.swappable = true;
  return out;
}

function finish(rows: (ImportRow | null)[], format: string, name?: string, skippedBefore = 0): ParsedImport {
  const kept: ImportRow[] = [];
  const seen = new Set<string>();
  let skipped = skippedBefore;
  let overLimit = 0;
  for (const raw of rows) {
    const row = raw && finishRow(raw);
    if (!row) {
      skipped++;
      continue;
    }
    const key = `${coreTitle(row.title)}|${basicNormalize(row.artist)}`;
    if (seen.has(key)) continue; // the same song twice: keep the first
    seen.add(key);
    if (kept.length >= MAX_IMPORT_TRACKS) overLimit++;
    else kept.push(row);
  }
  const cleanName = name ? cleanText(name, TEXT_LIMITS.playlistTitle) : '';
  return { ...(cleanName ? { name: cleanName } : {}), rows: kept, skipped, overLimit, format };
}

/**
 * A CSV or tab-separated export with a header row: Exportify and other Spotify exporters, Apple
 * Music's "Export Playlist" text file, a spreadsheet. Without a recognisable header, each line is
 * read as "Title - Artist".
 */
export function parseDelimited(text: string): ParsedImport {
  const records = splitRecords(text.replace(/^﻿/, '')).filter((r) => r.trim());
  const header = records[0] ?? '';
  const delimiter = header.includes('\t') ? '\t' : (header.match(/;/g) ?? []).length > (header.match(/,/g) ?? []).length ? ';' : ',';
  const headers = splitDelimitedLine(header, delimiter).map((h) => h.trim().toLowerCase());
  const col = {
    title: findColumn(headers, COLUMN_NAMES.title),
    artist: findColumn(headers, COLUMN_NAMES.artist),
    album: findColumn(headers, COLUMN_NAMES.album),
    isrc: findColumn(headers, COLUMN_NAMES.isrc),
    durationMs: findColumn(headers, COLUMN_NAMES.durationMs),
    durationSec: findColumn(headers, COLUMN_NAMES.durationSec),
    duration: findColumn(headers, COLUMN_NAMES.duration),
    uri: findColumn(headers, COLUMN_NAMES.uri),
  };
  if (col.title < 0 || col.artist < 0) return parseList(text);

  const isAppleExport = delimiter === '\t' && headers.includes('composer') && headers.includes('time');
  const rows = records.slice(1).map((record): ImportRow => {
    const f = splitDelimitedLine(record, delimiter);
    const get = (i: number) => (i >= 0 ? (f[i] ?? '').trim() : '');
    const uri = get(col.uri);
    const spotifyId = uri.match(/^spotify:track:([A-Za-z0-9]{22})$/)?.[1] ?? uri.match(/open\.spotify\.com\/track\/([A-Za-z0-9]{22})/)?.[1];
    return {
      title: get(col.title),
      artist: tidyArtists(get(col.artist)),
      album: get(col.album),
      isrc: get(col.isrc),
      durationMs:
        col.durationMs >= 0
          ? parseDuration(get(col.durationMs), 'ms')
          : col.durationSec >= 0
            ? parseDuration(get(col.durationSec), 's')
            : parseDuration(get(col.duration), 'auto'),
      ...(spotifyId ? { sourceId: { provider: 'spotify' as const, id: spotifyId } } : {}),
    };
  });
  return finish(rows, isAppleExport ? 'Apple Music export' : delimiter === '\t' ? 'Tab-separated file' : 'CSV file');
}

/** A pasted or plain-text list, one song per line. */
export function parseList(text: string): ParsedImport {
  const lines = parseTrackList(text, MAX_IMPORT_TRACKS * 4);
  const rows = lines.map((l): ImportRow | null => (l.artist ? { title: l.title, artist: l.artist, swappable: l.swappable } : null));
  return finish(rows, 'List');
}

interface SpotifyExportPlaylist {
  name?: unknown;
  items?: { track?: { trackName?: unknown; artistName?: unknown; albumName?: unknown; trackUri?: unknown } | null }[];
}

/**
 * Spotify's own "Download your data" export (Playlist1.json, YourLibrary.json). Returns every
 * playlist in the file so the person can pick one.
 */
export function parseSpotifyExport(text: string): ParsedPlaylists | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const obj = data as { playlists?: SpotifyExportPlaylist[]; tracks?: { artist?: unknown; album?: unknown; track?: unknown; uri?: unknown }[] };
  const playlists: ParsedImport[] = [];

  if (Array.isArray(obj.playlists)) {
    for (const p of obj.playlists) {
      const items = Array.isArray(p?.items) ? p.items : [];
      let skipped = 0;
      const rows: ImportRow[] = [];
      for (const item of items) {
        const t = item?.track;
        if (!t || typeof t.trackName !== 'string') {
          skipped++; // podcast episodes, local files
          continue;
        }
        const id = typeof t.trackUri === 'string' ? t.trackUri.match(/^spotify:track:([A-Za-z0-9]{22})$/)?.[1] : undefined;
        rows.push({
          title: t.trackName,
          artist: String(t.artistName ?? ''),
          album: typeof t.albumName === 'string' ? t.albumName : undefined,
          ...(id ? { sourceId: { provider: 'spotify' as const, id } } : {}),
        });
      }
      playlists.push(finish(rows, 'Spotify data export', typeof p?.name === 'string' ? p.name : 'Spotify playlist', skipped));
    }
  }
  if (Array.isArray(obj.tracks)) {
    const rows = obj.tracks.map((t): ImportRow => {
      const id = typeof t?.uri === 'string' ? t.uri.match(/^spotify:track:([A-Za-z0-9]{22})$/)?.[1] : undefined;
      return {
        title: String(t?.track ?? ''),
        artist: String(t?.artist ?? ''),
        album: typeof t?.album === 'string' ? t.album : undefined,
        ...(id ? { sourceId: { provider: 'spotify' as const, id } } : {}),
      };
    });
    playlists.push(finish(rows, 'Spotify data export', 'Liked Songs'));
  }
  return playlists.length ? { playlists, format: 'Spotify data export' } : null;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Read the flat key/value pairs of one plist <dict> (nested dicts and arrays are skipped). */
function plistPairs(dict: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /<key>([^<]*)<\/key>\s*<(string|integer|date|real)>([^<]*)<\/\2>/g;
  for (let m = re.exec(dict); m; m = re.exec(dict)) out.set(decodeXmlEntities(m[1]!), decodeXmlEntities(m[3]!));
  return out;
}

/** Apple Music / iTunes "Export Playlist… → XML" (a property list). */
export function parseAppleXml(text: string): ParsedImport | null {
  if (!/<plist[\s>]/.test(text)) return null;
  const tracks = new Map<string, ImportRow>();
  // Track details come before the playlist section, whose items are also "Track ID" dicts.
  const library = text.split(/<key>Playlists<\/key>/)[0]!;
  const trackDict = /<dict>\s*<key>Track ID<\/key>[\s\S]*?<\/dict>/g;
  for (let m = trackDict.exec(library); m; m = trackDict.exec(library)) {
    const p = plistPairs(m[0]);
    const id = p.get('Track ID');
    if (!id) continue;
    tracks.set(id, {
      title: p.get('Name') ?? '',
      artist: p.get('Artist') ?? p.get('Album Artist') ?? '',
      album: p.get('Album'),
      durationMs: parseDuration(p.get('Total Time') ?? '', 'ms'),
    });
  }
  // Keep the playlist's own order when the file has one.
  const playlist = text.match(/<key>Playlists<\/key>\s*<array>\s*<dict>([\s\S]*?)<key>Playlist Items<\/key>\s*<array>([\s\S]*?)<\/array>/);
  const name = playlist ? plistPairs(playlist[1]!).get('Name') : undefined;
  const order = playlist ? [...playlist[2]!.matchAll(/<key>Track ID<\/key>\s*<integer>(\d+)<\/integer>/g)].map((x) => x[1]!) : [...tracks.keys()];
  const rows = order.map((id) => tracks.get(id) ?? null);
  return finish(rows, 'Apple Music export', name);
}

/**
 * Read an uploaded playlist file. Recognises Spotify's data export (JSON), Apple Music exports
 * (text or XML), CSV/TSV files with a header row, and plain lists.
 */
export function parseImportFile(fileName: string, bytes: Uint8Array): ParsedPlaylists {
  const text = decodeText(bytes);
  const lower = fileName.toLowerCase();
  const baseName = fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
  const trimmed = text.trimStart();
  if (lower.endsWith('.json') || trimmed.startsWith('{')) {
    const spotify = parseSpotifyExport(text);
    if (spotify) return spotify;
    return { playlists: [], format: 'JSON file' };
  }
  if (lower.endsWith('.xml') || trimmed.startsWith('<?xml') || trimmed.startsWith('<plist')) {
    const apple = parseAppleXml(text);
    return apple ? { playlists: [{ ...apple, name: apple.name ?? baseName }], format: apple.format } : { playlists: [], format: 'XML file' };
  }
  const parsed = parseDelimited(text);
  return { playlists: [{ ...parsed, name: parsed.name ?? baseName }], format: parsed.format };
}

// ── YouTube titles ────────────────────────────────────────────────────────────────────────────

const VIDEO_NOISE =
  /\s*[([{【]\s*(official|lyrics?|lyric video|audio|video|music video|visuali[sz]er|hd|hq|4k|mv|m\/v|explicit|clean|color coded|full song|full video|video song|audio song)[^)\]}】]*[)\]}】]/gi;

/**
 * Turn a YouTube video into a title and artist. YouTube Music's auto-generated "Artist - Topic"
 * channels are exact; for other videos, "Artist - Title" is split and marked swappable so the
 * matcher can try both readings.
 */
export function parseYoutubeVideo(videoTitle: string, channelTitle: string): ImportRow | null {
  const raw = String(videoTitle ?? '').trim();
  if (!raw || /^(deleted|private) video$/i.test(raw)) return null;
  let title = raw
    .replace(VIDEO_NOISE, '')
    .replace(/\s*\|.*$/, '') // "Song | Movie | Label"
    .replace(/\s+#\S+/g, '') // hashtags
    .trim();
  const channel = String(channelTitle ?? '').trim();
  const topic = channel.match(/^(.*?)\s+-\s+Topic$/i);
  if (topic) return { title, artist: topic[1]! };

  const artistFromChannel = channel
    .replace(/vevo$/i, '')
    .replace(/\s*(official|music|records|tv|channel)\s*$/gi, '')
    .trim();

  const dash = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) {
    // Usually "Artist - Title"; the matcher also tries it the other way round.
    return { title: dash[2]!.trim(), artist: dash[1]!.trim(), swappable: true };
  }
  const quoted = title.match(/^(.*?)\s*["“](.+?)["”]/);
  if (quoted && quoted[1]) title = quoted[2]!;
  if (!artistFromChannel) return null;
  return { title, artist: artistFromChannel };
}

// ── Matching ──────────────────────────────────────────────────────────────────────────────────

/** Scores at or above this are accepted automatically. */
export const MATCH_ACCEPT = 0.85;
/** Scores between this and MATCH_ACCEPT ask the playlist owner to decide. */
export const MATCH_REVIEW = 0.6;

export interface MatchSubject {
  title: string;
  artist: string;
  durationMs?: number | null;
  isrc?: string | null;
}

function artistScore(wanted: string, found: string): number {
  const a = splitArtists(wanted);
  const b = splitArtists(found);
  if (!a.length || !b.length) return 0;
  const whole = similarity(basicNormalize(wanted), basicNormalize(found));
  let best = whole;
  // Any shared artist counts: "Calvin Harris, Dua Lipa" vs "Calvin Harris & Dua Lipa".
  for (const x of a) for (const y of b) best = Math.max(best, similarity(x, y), x.length > 3 && (y.startsWith(`${x} `) || x.startsWith(`${y} `)) ? 0.9 : 0);
  return best;
}

/**
 * How likely a search result is the wanted song: 0–1. Title counts 60%, artist 40%. A shared
 * ISRC (the recording's global id) is a certain match. Remixes, live and karaoke versions are
 * pushed down unless that's what was asked for, and very different lengths cost a little.
 */
export function scoreCandidate(wanted: MatchSubject, found: MatchSubject): number {
  if (wanted.isrc && found.isrc && wanted.isrc === found.isrc) return 1;
  const wt = coreTitle(wanted.title);
  const ft = coreTitle(found.title);
  let title = similarity(wt, ft);
  if (title < 1 && wt.length >= 4 && ft.length >= 4 && (ft.startsWith(`${wt} `) || wt.startsWith(`${ft} `))) title = Math.max(title, 0.85);
  let score = 0.6 * title + 0.4 * artistScore(wanted.artist, found.artist);

  const wantedFull = basicNormalize(wanted.title);
  const foundFull = basicNormalize(found.title);
  const alt = foundFull.match(ALTERNATE_VERSION)?.[0];
  if (alt && !wantedFull.includes(alt)) score -= 0.3;

  if (wanted.durationMs && found.durationMs) {
    const diff = Math.abs(wanted.durationMs - found.durationMs);
    if (diff <= 3_000) score += 0.05;
    else if (diff > 20_000) score -= 0.1;
  }
  return Math.max(0, Math.min(1, Math.round(score * 1000) / 1000));
}

/** "Accepted", "review" or "none" for a best score. */
export function matchVerdict(score: number): 'accepted' | 'review' | 'none' {
  if (score >= MATCH_ACCEPT) return 'accepted';
  if (score >= MATCH_REVIEW) return 'review';
  return 'none';
}
