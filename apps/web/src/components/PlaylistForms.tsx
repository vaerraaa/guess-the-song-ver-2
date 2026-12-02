'use client';
import { TEXT_LIMITS } from '@gts/core';
import { Check, RotateCcw, Trash2, X } from 'lucide-react';
import { useActionState, useEffect, useRef, useState } from 'react';
import {
  addTrackAction,
  createPlaylistAction,
  deletePlaylistAction,
  removeTrackAction,
  retryTracksAction,
  reviewTrackAction,
  updatePlaylistAction,
} from '@/app/actions/playlists';
import { EMPTY_FORM } from '@/lib/forms';
import type { Visibility } from '@/lib/playlists';
import { FormMessage } from './FormMessage';
import { SubmitButton } from './SubmitButton';

export function NewPlaylistForm() {
  const [state, action] = useActionState(createPlaylistAction, EMPTY_FORM);
  return (
    <form action={action} className="space-y-5">
      <div className="field">
        <label htmlFor="title" className="field-label">
          Name
        </label>
        <input id="title" name="title" required maxLength={TEXT_LIMITS.playlistTitle} className="input" placeholder="Road trip singalongs" defaultValue={state.values?.title} />
      </div>
      <div className="field">
        <label htmlFor="description" className="field-label">
          Description <span className="font-normal text-dim">(optional)</span>
        </label>
        <textarea id="description" name="description" rows={3} maxLength={TEXT_LIMITS.playlistDescription} className="input" defaultValue={state.values?.description} />
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingText="Creating…">Create playlist</SubmitButton>
    </form>
  );
}

export function EditPlaylistForm({ id, title, description, visibility }: { id: string; title: string; description: string; visibility: Visibility }) {
  const [state, action] = useActionState(updatePlaylistAction.bind(null, id), EMPTY_FORM);
  return (
    <form action={action} className="space-y-5">
      <div className="field">
        <label htmlFor="edit-title" className="field-label">
          Name
        </label>
        <input id="edit-title" name="title" required maxLength={TEXT_LIMITS.playlistTitle} className="input" defaultValue={title} />
      </div>
      <div className="field">
        <label htmlFor="edit-description" className="field-label">
          Description
        </label>
        <textarea id="edit-description" name="description" rows={2} maxLength={TEXT_LIMITS.playlistDescription} className="input" defaultValue={description} />
      </div>
      <fieldset className="field">
        <legend className="field-label mb-1.5">Who can see it</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {(
            [
              ['private', 'Only you'],
              ['unlisted', 'Anyone with the link'],
              ['public', 'Everyone'],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex cursor-pointer items-center gap-2 rounded-xl border border-plum-line px-3 py-2.5 text-sm has-[:checked]:border-violet has-[:checked]:bg-violet/10">
              <input type="radio" name="visibility" value={value} defaultChecked={visibility === value} className="accent-violet" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <FormMessage state={state} />
      <SubmitButton className="btn btn-secondary" pendingText="Saving…">
        Save changes
      </SubmitButton>
    </form>
  );
}

export function AddTrackForm({ playlistId }: { playlistId: string }) {
  const [state, action] = useActionState(addTrackAction.bind(null, playlistId), EMPTY_FORM);
  const formRef = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  // After a successful add, clear the form and get ready for the next song.
  useEffect(() => {
    if (state.message) {
      formRef.current?.reset();
      titleRef.current?.focus();
    }
  }, [state]);
  return (
    <form ref={formRef} action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="field">
          <label htmlFor="track-title" className="field-label">
            Song title
          </label>
          <input ref={titleRef} id="track-title" name="title" required maxLength={TEXT_LIMITS.title} className="input" placeholder="Blinding Lights" defaultValue={state.error ? state.values?.title : undefined} />
        </div>
        <div className="field">
          <label htmlFor="track-artist" className="field-label">
            Artist
          </label>
          <input id="track-artist" name="artist" required maxLength={TEXT_LIMITS.artist} className="input" placeholder="The Weeknd" defaultValue={state.error ? state.values?.artist : undefined} />
        </div>
        <SubmitButton pendingText="Adding…">Add song</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function RemoveTrackButton({ playlistId, trackId, title }: { playlistId: string; trackId: string; title: string }) {
  return (
    <form action={removeTrackAction.bind(null, playlistId, trackId)}>
      <button type="submit" className="btn btn-ghost btn-sm px-2" aria-label={`Remove ${title}`} title="Remove from playlist">
        <X aria-hidden className="size-4" />
      </button>
    </form>
  );
}

/** "Use it" / "Not it" for a song whose closest preview might be a different version. */
export function ReviewButtons({ playlistId, trackId, title }: { playlistId: string; trackId: string; title: string }) {
  return (
    <div className="flex gap-1.5" role="group" aria-label={`Is the preview right for ${title}?`}>
      <form action={reviewTrackAction.bind(null, playlistId, trackId, true)}>
        <SubmitButton className="btn btn-secondary btn-sm" pendingText="Saving…">
          <Check aria-hidden className="size-4" />
          Use it
        </SubmitButton>
      </form>
      <form action={reviewTrackAction.bind(null, playlistId, trackId, false)}>
        <SubmitButton className="btn btn-ghost btn-sm" pendingText="Saving…">
          Not it
        </SubmitButton>
      </form>
    </div>
  );
}

export function RetryTrackButton({ playlistId, trackId, title }: { playlistId: string; trackId: string; title: string }) {
  return (
    <form action={retryTracksAction.bind(null, playlistId, trackId)}>
      <button type="submit" className="btn btn-ghost btn-sm px-2" aria-label={`Look again for ${title}`} title="Look again">
        <RotateCcw aria-hidden className="size-4" />
      </button>
    </form>
  );
}

/** Two-step delete: the first click asks, the second deletes. */
export function DeletePlaylistButton({ id, title }: { id: string; title: string }) {
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return (
      <button type="button" className="btn btn-danger btn-sm" onClick={() => setArmed(true)}>
        <Trash2 aria-hidden className="size-4" />
        Delete playlist
      </button>
    );
  }
  return (
    <form action={deletePlaylistAction.bind(null, id)} className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm delete">
      <span className="text-sm text-coral">Delete “{title}” and its song list? This can’t be undone.</span>
      <SubmitButton className="btn btn-danger btn-sm" pendingText="Deleting…">
        Delete
      </SubmitButton>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setArmed(false)} autoFocus>
        Keep it
      </button>
    </form>
  );
}
