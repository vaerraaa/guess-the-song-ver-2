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
        <select id="playlistId" name="playlistId" className="input text-base font-semibold" value={playlistId} onChange={(e) => setPlaylistId(e.target.value)}>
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

      <fieldset>
        <legend className="field-label mb-3">Mode</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {MODE_IDS.map((id) => {
            const mode = MODES[id];
            return (
              <label key={id} className="option-card">
                <input
                  type="radio"
                  name="mode"
                  value={id}
                  checked={settings.mode === id}
                  disabled={!mode.available}
                  onChange={() => update({ mode: id })}
                  className="peer sr-only"
                />
                <CheckDot />
                <span className="space-y-0.5">
                  <span className="flex flex-wrap items-center gap-2 font-display font-bold">
                    {mode.name}
                    {mode.available ? null : <span className="chip px-2 py-0.5 text-xs">Coming soon</span>}
                  </span>
                  <span className="block text-sm text-muted">{mode.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="field-label mb-3">Answers</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {ANSWER_FORMATS.map((f) => (
            <label key={f} className="option-card">
              <input type="radio" name="answerFormat" value={f} checked={settings.answerFormat === f} onChange={() => update({ answerFormat: f })} className="peer sr-only" />
              <CheckDot />
              <span className="space-y-0.5">
                <span className="block font-display font-bold">{ANSWER_FORMAT_INFO[f].name}</span>
                <span className="block text-sm text-muted">{ANSWER_FORMAT_INFO[f].description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-6 md:grid-cols-3">
        <PickRow
          legend="Rounds"
          name="rounds"
          values={ROUND_CHOICES}
          value={settings.rounds}
          onChange={(n) => update({ rounds: n })}
        />
        <PickRow
          legend="Clip length"
          name="snippetSec"
          unit="s"
          values={[...SNIPPET_LENGTHS]}
          value={settings.snippetSec}
          onChange={(n) => update({ snippetSec: n as RoomSettings['snippetSec'] })}
        />
        <PickRow
          legend="Time to answer"
          name="roundSec"
          unit="s"
          values={[10, 15, 20, 25, 30, 35, 40, 45].filter((n) => n >= Math.max(ROOM_LIMITS.minRoundSec, settings.snippetSec))}
          value={settings.roundSec}
          onChange={(n) => update({ roundSec: n })}
        />
      </div>
      <p className="-mt-4 text-sm text-muted">Previews are 30 seconds long, so clips are 30 seconds at most. The answer timer starts when the clip does.</p>

      <fieldset className="space-y-3">
        <legend className="field-label mb-3">Scoring</legend>
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-ink-2 p-4 ring-1 ring-line-strong">
          <span>
            <span className="block font-display font-bold">Speed bonus</span>
            <span className="text-sm text-muted">Up to 100 extra points for answering quickly.</span>
          </span>
          <input type="checkbox" name="speedBonus" checked={settings.speedBonus} onChange={(e) => update({ speedBonus: e.target.checked })} className="sr-only" />
          <span className="switch" aria-hidden />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-ink-2 p-4 ring-1 ring-line-strong">
          <span>
            <span className="block font-display font-bold">Streak multiplier</span>
            <span className="text-sm text-muted">Points grow by up to 1.5× for several right answers in a row.</span>
          </span>
          <input type="checkbox" name="streaks" checked={settings.streaks} onChange={(e) => update({ streaks: e.target.checked })} className="sr-only" />
          <span className="switch" aria-hidden />
        </label>
      </fieldset>

      <FormMessage state={state} />
      <SubmitButton className="btn btn-primary btn-lg w-full sm:w-auto" pendingText={pendingLabel} disabled={tooFew}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}

/** The round marker in an option card: an empty ring that fills lime when chosen. */
function CheckDot() {
  return (
    <span
      aria-hidden
      className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ring-2 ring-line-strong transition-colors peer-checked:bg-lime peer-checked:ring-lime"
    >
      <span className="size-2 rounded-full bg-ink" />
    </span>
  );
}

/** A row of number chips that work as radio buttons (so the form sends the same values as a select). */
function PickRow({
  legend,
  name,
  values,
  value,
  unit = '',
  onChange,
}: {
  legend: string;
  name: string;
  values: number[];
  value: number;
  unit?: string;
  onChange: (n: number) => void;
}) {
  // Always offer the current value, so the form never sends this setting empty.
  const shown = values.includes(value) ? values : [...values, value].sort((x, y) => x - y);
  return (
    <fieldset>
      <legend className="field-label mb-3">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {shown.map((n) => (
          <label key={n} className="pick">
            <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} className="sr-only" />
            {n}
            {unit ? <span className="text-[0.8em] opacity-70">{unit}</span> : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
