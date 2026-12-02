'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { type FormState, formValues } from '@/lib/forms';
import { PlaylistError, addTrack, createPlaylist, deletePlaylist, removeTrack, updatePlaylist } from '@/lib/playlists';
import { allow } from '@/lib/rateLimit';

async function member(next: string) {
  const user = await getCurrentUser();
  if (!user || user.isGuest) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

function failure(err: unknown, values?: Record<string, string>): FormState {
  if (err instanceof PlaylistError) return { error: err.message, values };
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
