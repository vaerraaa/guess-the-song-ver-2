'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { type ImportRow, MAX_IMPORT_TRACKS, type SourceProvider, TEXT_LIMITS, cleanText } from '@gts/core';
import { getCurrentUser } from '@/lib/auth';
import { type FormState, formValues } from '@/lib/forms';
import { ImportError, importFromLink } from '@/lib/importers';
import {
  type ImportResult,
  PlaylistError,
  addTrack,
  createImportedPlaylist,
  createPlaylist,
  deletePlaylist,
  importTracks,
  removeTrack,
  retryTracks,
  reviewTrack,
  updatePlaylist,
} from '@/lib/playlists';
import { allow } from '@/lib/rateLimit';

async function member(next: string) {
  const user = await getCurrentUser();
  if (!user) redirect(`/start?next=${encodeURIComponent(next)}`);
  return user;
}

function failure(err: unknown, values?: Record<string, string>): FormState {
  if (err instanceof PlaylistError || err instanceof ImportError) return { error: err.message, values };
  console.error(err);
  return { error: 'Something went wrong. Try again.', values };
}

export async function createPlaylistAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await member('/playlists/new');
  const values = formValues(formData, ['title', 'description']);
  if (!allow(`playlist:create:${user.id}`, 20, 10 * 60_000)) return { error: 'You’re creating playlists too quickly. Wait a minute.', values };
  let id: string;
  try {
    id = await createPlaylist(user, values as { title: string; description: string });
  } catch (err) {
    return failure(err, values);
  }
  redirect(`/playlists/${id}`);
}

export async function updatePlaylistAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await member(`/playlists/${id}`);
  const values = formValues(formData, ['title', 'description', 'visibility']);
  try {
    await updatePlaylist(user, id, values as { title: string; description: string; visibility: string });
  } catch (err) {
    return failure(err, values);
  }
  revalidatePath(`/playlists/${id}`);
  return { message: 'Saved.', values };
}

export async function deletePlaylistAction(id: string): Promise<void> {
  const user = await member(`/playlists/${id}`);
  await deletePlaylist(user, id);
  redirect('/playlists');
}

export async function addTrackAction(playlistId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await member(`/playlists/${playlistId}`);
  const values = formValues(formData, ['title', 'artist', 'album']);
  if (!allow(`track:add:${user.id}`, 120, 10 * 60_000)) return { error: 'You’re adding songs too quickly. Wait a minute.', values };
  try {
    const added = await addTrack(user, playlistId, values as { title: string; artist: string; album: string });
    revalidatePath(`/playlists/${playlistId}`);
    return {
      message: added.playable
        ? `Added “${added.title}”. It’s already playable.`
        : `Added “${added.title}”. It’s waiting to be matched to an audio preview.`,
    };
  } catch (err) {
    return failure(err, values);
  }
}

export async function removeTrackAction(playlistId: string, trackId: string): Promise<void> {
  const user = await member(`/playlists/${playlistId}`);
  try {
    await removeTrack(user, playlistId, trackId);
  } catch (err) {
    if (!(err instanceof PlaylistError)) console.error(err);
  }
  revalidatePath(`/playlists/${playlistId}`);
}

function importSummary(r: ImportResult): string {
  if (!r.added) {
    if (r.overLimit) return 'This playlist is full, so nothing was added.';
    return 'Every one of those songs is already in this playlist.';
  }
  const parts = [`Added ${r.added} ${r.added === 1 ? 'song' : 'songs'}.`];
  if (r.playable) parts.push(`${r.playable} can play now.`);
  if (r.pending) parts.push(`${r.pending} ${r.pending === 1 ? 'is' : 'are'} being matched to a preview.`);
  if (r.duplicates) parts.push(`${r.duplicates} already in the playlist.`);
  if (r.overLimit) parts.push(`${r.overLimit} left out: playlists hold up to ${MAX_IMPORT_TRACKS.toLocaleString('en-US')} songs.`);
  return parts.join(' ');
}

/** Import from a playlist or album link: into a new playlist (playlistId null) or an existing one. */
export async function importLinkAction(playlistId: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await member(playlistId ? `/playlists/${playlistId}` : '/playlists/new');
  const values = formValues(formData, ['url']);
  if (!allow(`import:${user.id}`, 15, 10 * 60_000)) return { error: 'You’re importing too quickly. Wait a few minutes.', values };
  let newId: string | null = null;
  try {
    const found = await importFromLink(values.url ?? '');
    if (!found.rows.length) return { error: 'That link has no songs we can read.', values };
    let target = playlistId;
    if (!target) {
      target = await createImportedPlaylist(user, { title: found.name ?? 'Imported playlist', provider: found.provider, sourceUrl: found.sourceUrl, artworkUrl: found.artworkUrl });
      newId = target;
    }
    const result = await importTracks(user, target, found.rows, true);
    if (!playlistId) {
      revalidatePath('/playlists');
    } else {
      revalidatePath(`/playlists/${playlistId}`);
      return { message: importSummary(result) };
    }
  } catch (err) {
    if (newId) await deletePlaylist(user, newId).catch(() => undefined);
    return failure(err, values);
  }
  redirect(`/playlists/${newId}?imported=1`);
}

const FILE_PROVIDERS: SourceProvider[] = ['csv', 'paste', 'spotify', 'apple_music'];

/** Read rows sent by the browser (a parsed file or pasted list). They are re-checked here. */
function readRows(raw: string): ImportRow[] | null {
  // About 200 characters a row at most, for the largest playlist allowed.
  if (raw.length > MAX_IMPORT_TRACKS * 400) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const rows: ImportRow[] = [];
  for (const item of data.slice(0, MAX_IMPORT_TRACKS)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const title = cleanText(r.title, TEXT_LIMITS.title);
    const artist = cleanText(r.artist, TEXT_LIMITS.artist);
    if (!title || !artist) continue;
    rows.push({
      title,
      artist,
      album: typeof r.album === 'string' ? r.album : undefined,
      durationMs: typeof r.durationMs === 'number' ? Math.round(r.durationMs) : undefined,
      swappable: r.swappable === true,
    });
  }
  return rows;
}

/** Import songs from a file or a pasted list (read in the browser, checked again here). */
export async function importRowsAction(playlistId: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await member(playlistId ? `/playlists/${playlistId}` : '/playlists/new');
  const values = formValues(formData, ['name']);
  if (!allow(`import:${user.id}`, 15, 10 * 60_000)) return { error: 'You’re importing too quickly. Wait a few minutes.', values };
  const rows = readRows(String(formData.get('rows') ?? ''));
  if (!rows?.length) return { error: 'There are no songs to import. Each one needs a title and an artist.', values };
  const provider = FILE_PROVIDERS.find((p) => p === formData.get('provider')) ?? 'csv';
  let newId: string | null = null;
  try {
    let target = playlistId;
    if (!target) {
      target = await createImportedPlaylist(user, { title: values.name ?? '', provider });
      newId = target;
    }
    const result = await importTracks(user, target, rows, false);
    if (playlistId) {
      revalidatePath(`/playlists/${playlistId}`);
      return { message: importSummary(result) };
    }
    revalidatePath('/playlists');
  } catch (err) {
    if (newId) await deletePlaylist(user, newId).catch(() => undefined);
    return failure(err, values);
  }
  redirect(`/playlists/${newId}?imported=1`);
}

export async function reviewTrackAction(playlistId: string, trackId: string, accept: boolean): Promise<void> {
  const user = await member(`/playlists/${playlistId}`);
  try {
    await reviewTrack(user, playlistId, trackId, accept);
  } catch (err) {
    if (!(err instanceof PlaylistError)) console.error(err);
  }
  revalidatePath(`/playlists/${playlistId}`);
}

export async function retryTracksAction(playlistId: string, trackId?: string): Promise<void> {
  const user = await member(`/playlists/${playlistId}`);
  if (!allow(`retry:${user.id}`, 60, 10 * 60_000)) return;
  try {
    await retryTracks(user, playlistId, trackId);
  } catch (err) {
    if (!(err instanceof PlaylistError)) console.error(err);
  }
  revalidatePath(`/playlists/${playlistId}`);
}
