import 'server-only';
// Read a playlist from a link, through each service's official, documented API:
//   Deezer         public API, no key        api.deezer.com/playlist/{id}, /album/{id}
//   YouTube        Data API v3, free key     playlistItems.list (1 quota unit per 50 songs)
//   Apple Music    iTunes Lookup API, no key albums only (playlists need the paid Apple Music API)
// Nothing is scraped. Spotify links can't be read this way (see SPOTIFY_HELP in the UI).

import { type ImportRow, MAX_IMPORT_TRACKS, type ParsedImport, type SourceLink, cleanIsrc, detectSource, finishRow, parseYoutubeVideo } from '@gts/core';
import type { SourceProvider } from '@gts/core';

export class ImportError extends Error {}

export interface LinkImport extends ParsedImport {
  provider: SourceProvider;
  sourceUrl: string;
  artworkUrl?: string;
}

const TIMEOUT = 10_000;

async function getJson<T>(url: string, what: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), headers: { accept: 'application/json' }, cache: 'no-store' });
  } catch {
    throw new ImportError(`Couldn’t reach ${what}. Check your connection and try again.`);
  }
  if (res.status === 429) throw new ImportError(`${what} is busy right now. Try again in a minute.`);
  const body = (await res.json().catch(() => null)) as T | null;
  if (!body) throw new ImportError(`${what} sent back something unexpected. Try again later.`);
  return body;
}

function finishLink(rows: ImportRow[], meta: Omit<LinkImport, 'rows' | 'skipped' | 'overLimit'>, skipped: number): LinkImport {
  const kept: ImportRow[] = [];
  let dropped = skipped;
  for (const row of rows) {
    const clean = finishRow(row);
    if (clean) kept.push(clean);
    else dropped++;
  }
  return { ...meta, rows: kept.slice(0, MAX_IMPORT_TRACKS), skipped: dropped, overLimit: Math.max(0, kept.length - MAX_IMPORT_TRACKS) };
}

// ── Deezer ────────────────────────────────────────────────────────────────────────────────────

interface DeezerTrack {
  id?: number;
  title?: string;
  isrc?: string;
  duration?: number;
  type?: string;
  artist?: { name?: string };
  album?: { title?: string; cover_xl?: string; cover_big?: string };
}

interface DeezerError {
  error?: { type?: string; message?: string; code?: number };
}

function deezerFailure(body: DeezerError): never {
  const code = body.error?.code;
  if (code === 4) throw new ImportError('Deezer is busy right now. Try again in a minute.');
  if (code === 800) throw new ImportError('Deezer couldn’t find that. Check the link, and make sure the playlist is public.');
  throw new ImportError('Deezer couldn’t open that link. Check that it’s a public playlist or album.');
}

async function importDeezer(link: Extract<SourceLink, { kind: 'deezer' }>): Promise<LinkImport> {
  const base = `https://api.deezer.com/${link.type}/${link.id}`;
  const meta = await getJson<DeezerError & { title?: string; picture_xl?: string; cover_xl?: string; nb_tracks?: number; artist?: { name?: string } }>(base, 'Deezer');
  if (meta.error) deezerFailure(meta);

  const tracks: DeezerTrack[] = [];
  for (let index = 0; tracks.length < MAX_IMPORT_TRACKS + 1; index += 100) {
    const page = await getJson<DeezerError & { data?: DeezerTrack[]; next?: string }>(`${base}/tracks?index=${index}&limit=100`, 'Deezer');
    if (page.error) deezerFailure(page);
    tracks.push(...(page.data ?? []));
    if (!page.next || !page.data?.length) break;
  }
  const albumArt = meta.cover_xl;
  let skipped = 0;
  const rows: ImportRow[] = [];
  for (const t of tracks) {
    if (!t.title || !t.artist?.name || (t.type && t.type !== 'track')) {
      skipped++;
      continue;
    }
    const art = t.album?.cover_xl ?? albumArt;
    rows.push({
      title: t.title,
      artist: t.artist.name,
      album: t.album?.title ?? (link.type === 'album' ? meta.title : undefined),
      durationMs: t.duration ? t.duration * 1000 : undefined,
      isrc: cleanIsrc(t.isrc),
      artworkUrl: art?.startsWith('https://') ? art : undefined,
      ...(t.id ? { sourceId: { provider: 'deezer' as const, id: String(t.id) } } : {}),
    });
  }
  const artwork = meta.picture_xl ?? meta.cover_xl;
  return finishLink(rows, {
    name: link.type === 'album' && meta.artist?.name ? `${meta.title} – ${meta.artist.name}` : meta.title,
    format: link.type === 'album' ? 'Deezer album' : 'Deezer playlist',
    provider: 'deezer',
    sourceUrl: `https://www.deezer.com/${link.type}/${link.id}`,
    ...(artwork?.startsWith('https://') ? { artworkUrl: artwork } : {}),
  }, skipped);
}

/** Follow a Deezer share link (link.deezer.com/s/…) once to the real playlist or album link. */
async function resolveDeezerShortLink(url: string): Promise<SourceLink> {
  let res: Response;
  try {
    res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT), cache: 'no-store' });
  } catch {
    throw new ImportError('Couldn’t open that Deezer link. Try the full link from deezer.com instead.');
  }
  const location = res.headers.get('location');
  const target = location ? detectSource(new URL(location, url).toString()) : null;
  if (target?.kind === 'deezer') return target;
  throw new ImportError('That Deezer link doesn’t lead to a playlist or album. Open it in your browser and copy the full deezer.com link.');
}

// ── YouTube and YouTube Music ─────────────────────────────────────────────────────────────────

interface YoutubeItem {
  snippet?: {
    title?: string;
    videoOwnerChannelTitle?: string;
    resourceId?: { videoId?: string };
    thumbnails?: Record<string, { url?: string }>;
  };
}

interface YoutubeError {
  error?: { code?: number; message?: string; errors?: { reason?: string }[] };
}

function youtubeFailure(body: YoutubeError): never {
  const reason = body.error?.errors?.[0]?.reason;
  if (reason === 'playlistNotFound' || body.error?.code === 404) {
    throw new ImportError('YouTube couldn’t find that playlist. Make sure it’s public or unlisted, not private.');
  }
  if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') throw new ImportError('The YouTube import allowance for today is used up. Try again tomorrow, or upload a file instead.');
  if (reason === 'keyInvalid' || reason === 'accessNotConfigured' || body.error?.code === 400 || body.error?.code === 403) {
    throw new ImportError('The YouTube API key isn’t working. Check YOUTUBE_API_KEY and that “YouTube Data API v3” is enabled for it.');
  }
  throw new ImportError('YouTube couldn’t open that playlist. Try again later.');
}

async function importYoutube(link: Extract<SourceLink, { kind: 'youtube' }>): Promise<LinkImport> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    throw new ImportError('YouTube imports aren’t set up on this site yet: they need a free YouTube Data API key (YOUTUBE_API_KEY). Upload a file or paste a list instead.');
  }
  const api = 'https://www.googleapis.com/youtube/v3';
  const meta = await getJson<YoutubeError & { items?: { snippet?: { title?: string; thumbnails?: Record<string, { url?: string }> } }[] }>(
    `${api}/playlists?part=snippet&id=${encodeURIComponent(link.listId)}&key=${encodeURIComponent(key)}`,
    'YouTube',
  );
  if (meta.error) youtubeFailure(meta);
  const playlist = meta.items?.[0]?.snippet;
  if (!playlist) throw new ImportError('YouTube couldn’t find that playlist. Make sure it’s public or unlisted, not private.');

  const items: YoutubeItem[] = [];
  let pageToken = '';
  for (let page = 0; page < Math.ceil(MAX_IMPORT_TRACKS / 50) + 1; page++) {
    const body = await getJson<YoutubeError & { items?: YoutubeItem[]; nextPageToken?: string }>(
      `${api}/playlistItems?part=snippet&maxResults=50&playlistId=${encodeURIComponent(link.listId)}&key=${encodeURIComponent(key)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
      'YouTube',
    );
    if (body.error) youtubeFailure(body);
    items.push(...(body.items ?? []));
    if (!body.nextPageToken || items.length > MAX_IMPORT_TRACKS) break;
    pageToken = body.nextPageToken;
  }

  let skipped = 0;
  const rows: ImportRow[] = [];
  for (const item of items) {
    const s = item.snippet;
    const parsed = parseYoutubeVideo(s?.title ?? '', s?.videoOwnerChannelTitle ?? '');
    if (!parsed) {
      skipped++;
      continue;
    }
    const videoId = s?.resourceId?.videoId;
    rows.push({ ...parsed, ...(videoId ? { sourceId: { provider: 'youtube' as const, id: videoId } } : {}) });
  }
  const thumb = playlist.thumbnails?.high?.url ?? playlist.thumbnails?.medium?.url;
  return finishLink(rows, {
    name: playlist.title,
    format: link.music ? 'YouTube Music playlist' : 'YouTube playlist',
    provider: 'youtube',
    sourceUrl: `https://${link.music ? 'music' : 'www'}.youtube.com/playlist?list=${link.listId}`,
    ...(thumb?.startsWith('https://') ? { artworkUrl: thumb } : {}),
  }, skipped);
}

// ── Apple Music albums ────────────────────────────────────────────────────────────────────────

async function importAppleAlbum(link: Extract<SourceLink, { kind: 'apple_music'; type: 'album' }>): Promise<LinkImport> {
  const body = await getJson<{
    results?: {
      wrapperType?: string;
      kind?: string;
      collectionName?: string;
      artistName?: string;
      artworkUrl100?: string;
      trackId?: number;
      trackName?: string;
      trackTimeMillis?: number;
      previewUrl?: string;
    }[];
  }>(`https://itunes.apple.com/lookup?id=${link.id}&entity=song&limit=200&country=${link.storefront.toLowerCase()}`, 'Apple Music');
  const results = body.results ?? [];
  const album = results.find((r) => r.wrapperType === 'collection');
  if (!album) throw new ImportError('Apple Music couldn’t find that album in this country’s store. Check the link.');
  const art = album.artworkUrl100?.replace('100x100bb', '600x600bb');
  let skipped = 0;
  const rows: ImportRow[] = [];
  for (const r of results) {
    if (r.wrapperType !== 'track') continue;
    if (r.kind !== 'song' || !r.trackId || !r.trackName || !r.artistName) {
      skipped++;
      continue;
    }
    rows.push({
      title: r.trackName,
      artist: r.artistName,
      album: album.collectionName,
      durationMs: r.trackTimeMillis,
      artworkUrl: art?.startsWith('https://') ? art : undefined,
      // A preview link means this exact track can be played: it's its own audio match.
      ...(r.previewUrl ? { sourceId: { provider: 'itunes' as const, id: String(r.trackId), storefront: link.storefront } } : {}),
    });
  }
  return finishLink(rows, {
    name: album.collectionName && album.artistName ? `${album.collectionName} – ${album.artistName}` : album.collectionName,
    format: 'Apple Music album',
    provider: 'apple_music',
    sourceUrl: `https://music.apple.com/${link.storefront.toLowerCase()}/album/${link.id}`,
    ...(art?.startsWith('https://') ? { artworkUrl: art } : {}),
  }, skipped);
}

/** Read the songs behind a playlist or album link. Throws ImportError with a message for people. */
export async function importFromLink(input: string): Promise<LinkImport> {
  let link = detectSource(input);
  if (link.kind === 'deezer_short') link = await resolveDeezerShortLink(link.url);
  switch (link.kind) {
    case 'deezer':
      return importDeezer(link);
    case 'youtube':
      return importYoutube(link);
    case 'apple_music':
      if (link.type === 'album') return importAppleAlbum(link as Extract<SourceLink, { kind: 'apple_music'; type: 'album' }>);
      throw new ImportError('Apple Music playlists can only be read with Apple’s paid developer program. Export the playlist from the Music app and upload the file instead.');
    case 'spotify':
      throw new ImportError('Spotify only lets apps read playlists their owner signs in with, on a Premium account. Upload an export of the playlist instead.');
    case 'unsupported':
      throw new ImportError(link.reason);
    default:
      throw new ImportError('That doesn’t look like a link. Paste the full address of a playlist.');
  }
}
