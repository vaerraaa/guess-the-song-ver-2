'use client';
import { ANSWER_FORMATS, ANSWER_FORMAT_INFO, MODES, MODE_IDS, ROOM_LIMITS, type RoomSettings, SNIPPET_LENGTHS, minimumTracksFor, normalizeRoomSettings } from '@gts/core';
import { useActionState, useMemo, useState } from 'react';
import { EMPTY_FORM, type FormState } from '@/lib/forms';
import { FormMessage } from './FormMessage';
import { SubmitButton } from './SubmitButton';

export interface PlaylistOption {
  id: string;
  title: string;
  playableCount: number;
  group: 'yours' | 'themes';
}

const ROUND_CHOICES = [5, 10, 15, 20, 25, 30];

/** Everything a host configures. Values are re-validated on the server by normalizeRoomSettings. */
export function GameSettingsForm({
  action,
  playlists,
  initial,
  initialPlaylistId,
  submitLabel,
  pendingLabel,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  playlists: PlaylistOption[];
  initial: RoomSettings;
  initialPlaylistId?: string;
  submitLabel: string;
  pendingLabel: string;
}) {
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  const firstPlayable = playlists.find((p) => p.playableCount >= 4)?.id ?? playlists[0]?.id ?? '';
  const [playlistId, setPlaylistId] = useState(initialPlaylistId && playlists.some((p) => p.id === initialPlaylistId) ? initialPlaylistId : firstPlayable);
  const [settings, setSettings] = useState(initial);
  const update = (patch: Partial<RoomSettings>) => setSettings((s) => normalizeRoomSettings({ ...s, ...patch }));

  const playlist = playlists.find((p) => p.id === playlistId);
  const needed = minimumTracksFor(settings);
  const tooFew = !playlist || playlist.playableCount < needed;
  const roundsNote = useMemo(() => {
    if (!playlist || playlist.playableCount >= settings.rounds) return null;
    return `This playlist has ${playlist.playableCount} playable songs, so some songs will repeat across ${settings.rounds} rounds.`;
  }, [playlist, settings.rounds]);

  const yours = playlists.filter((p) => p.group === 'yours');
  const themes = playlists.filter((p) => p.group === 'themes');

  return (
    <form action={formAction} className="space-y-8">
      <div className="field">
        <label htmlFor="playlistId" className="field-label">
          Playlist
        </label>
        <select id="playlistId" name="playlistId" className="input" value={playlistId} onChange={(e) => setPlaylistId(e.target.value)}>
          {yours.length ? (
            <optgroup label="Your playlists">
              {yours.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.playableCount} playable)
                </option>
              ))}
            </optgroup>
          ) : null}
          <optgroup label="Theme playlists">
            {themes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.playableCount} playable)
              </option>
            ))}
          </optgroup>
        </select>
        {tooFew ? (
          <p className="field-error">
            {playlist ? `This playlist has ${playlist.playableCount} playable ${playlist.playableCount === 1 ? 'song' : 'songs'}; these settings need at least ${needed}.` : 'Pick a playlist.'}
          </p>
        ) : roundsNote ? (
          <p className="field-hint">{roundsNote}</p>
        ) : null}
      </div>

      <fieldset className="space-y-2">
        <legend className="field-label mb-2">Mode</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {MODE_IDS.map((id) => {
            const mode = MODES[id];
            return (
              <label
                key={id}
                className={`flex gap-3 rounded-2xl border border-plum-line p-4 has-[:checked]:border-amber has-[:checked]:bg-amber/[0.07] ${mode.available ? 'cursor-pointer' : 'opacity-50'}`}
              >
                <input
                  type="radio"
                  name="mode"
                  value={id}
                  checked={settings.mode === id}
                  disabled={!mode.available}
                  onChange={() => update({ mode: id })}
                  className="mt-1 accent-amber"
                />
                <span className="space-y-0.5">
                  <span className="flex items-center gap-2 font-bold">
                    {mode.name}
                    {mode.available ? null : <span className="chip px-2 py-0 text-xs">Coming soon</span>}
                  </span>
                  <span className="block text-sm text-haze">{mode.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="field-label mb-2">Answers</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {ANSWER_FORMATS.map((f) => (
            <label key={f} className="flex cursor-pointer gap-3 rounded-2xl border border-plum-line p-4 has-[:checked]:border-amber has-[:checked]:bg-amber/[0.07]">
              <input type="radio" name="answerFormat" value={f} checked={settings.answerFormat === f} onChange={() => update({ answerFormat: f })} className="mt-1 accent-amber" />
              <span className="space-y-0.5">
                <span className="block font-bold">{ANSWER_FORMAT_INFO[f].name}</span>
                <span className="block text-sm text-haze">{ANSWER_FORMAT_INFO[f].description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-6 sm:grid-cols-3">
        <div className="field">
          <label htmlFor="rounds" className="field-label">
            Rounds
          </label>
          <select id="rounds" name="rounds" className="input" value={settings.rounds} onChange={(e) => update({ rounds: Number(e.target.value) })}>
            {ROUND_CHOICES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="snippetSec" className="field-label">
            Clip length
          </label>
          <select id="snippetSec" name="snippetSec" className="input" value={settings.snippetSec} onChange={(e) => update({ snippetSec: Number(e.target.value) as RoomSettings['snippetSec'] })}>
            {SNIPPET_LENGTHS.map((n) => (
              <option key={n} value={n}>
                {n} seconds
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="roundSec" className="field-label">
            Time to answer
          </label>
          <select id="roundSec" name="roundSec" className="input" value={settings.roundSec} onChange={(e) => update({ roundSec: Number(e.target.value) })}>
            {[10, 15, 20, 25, 30, 35, 40, 45]
              .filter((n) => n >= Math.max(ROOM_LIMITS.minRoundSec, settings.snippetSec))
              .map((n) => (
                <option key={n} value={n}>
                  {n} seconds
                </option>
              ))}
          </select>
        </div>
      </div>
      <p className="-mt-4 text-sm text-dim">Previews are 30 seconds long, so clips are 30 seconds at most. The answer timer starts when the clip does.</p>

      <fieldset className="space-y-3">
        <legend className="field-label mb-2">Scoring</legend>
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" name="speedBonus" checked={settings.speedBonus} onChange={(e) => update({ speedBonus: e.target.checked })} className="mt-1 size-4 accent-amber" />
          <span>
            <span className="block font-semibold">Speed bonus</span>
            <span className="text-sm text-haze">Up to 100 extra points for answering quickly.</span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" name="streaks" checked={settings.streaks} onChange={(e) => update({ streaks: e.target.checked })} className="mt-1 size-4 accent-amber" />
          <span>
            <span className="block font-semibold">Streak multiplier</span>
            <span className="text-sm text-haze">Points grow by up to 1.5× for several right answers in a row.</span>
          </span>
        </label>
      </fieldset>

      <FormMessage state={state} />
      <SubmitButton pendingText={pendingLabel} disabled={tooFew}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
