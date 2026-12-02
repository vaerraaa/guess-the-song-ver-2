'use client';
// Add songs to a playlist (or start a new one) from a link, an exported file or a pasted list.
// Files and lists are read right here in the browser and shown before anything is saved; the
// server checks every row again. Links are read on the server through each service's API.

import {
  MAX_IMPORT_TRACKS,
  type ParsedImport,
  type ParsedPlaylists,
  type SourceLink,
  type SourceProvider,
  TEXT_LIMITS,
  detectSource,
  parseImportFile,
  parseList,
} from '@gts/core';
import { CircleAlert, FileUp, Link2, ListMusic, Music2, Plus } from 'lucide-react';
import { type ReactNode, useActionState, useId, useMemo, useState } from 'react';
import { importLinkAction, importRowsAction } from '@/app/actions/playlists';
import { EMPTY_FORM } from '@/lib/forms';
import { FormMessage } from './FormMessage';
import { SubmitButton } from './SubmitButton';

type Tab = 'one' | 'link' | 'file' | 'list' | 'empty';

const TAB_INFO: Record<Tab, { label: string; icon: typeof Link2 }> = {
  one: { label: 'One song', icon: Plus },
  link: { label: 'Link', icon: Link2 },
  file: { label: 'File', icon: FileUp },
  list: { label: 'List', icon: ListMusic },
  empty: { label: 'Empty', icon: Music2 },
};

/**
 * `playlistId` null makes a new playlist from the import. `extra` fills the "One song" or
 * "Empty" tab, whichever this page offers.
 */
export function ImportPanel({ playlistId, tabs, extra }: { playlistId: string | null; tabs: Tab[]; extra?: ReactNode }) {
  const [tab, setTab] = useState<Tab>(tabs[0]!);
  const id = useId();
  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="How to add songs" className="flex flex-wrap gap-1 rounded-2xl bg-night/70 p-1 ring-1 ring-plum-line">
        {tabs.map((t) => {
          const Icon = TAB_INFO[t].icon;
          const selected = t === tab;
          return (
            <button
              key={t}
              type="button"
              role="tab"
              id={`${id}-${t}`}
              aria-selected={selected}
              aria-controls={`${id}-${t}-panel`}
              onClick={() => setTab(t)}
              className={`flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors ${
                selected ? 'bg-plum-raised text-paper ring-1 ring-plum-line' : 'text-haze hover:text-paper'
              }`}
            >
              <Icon aria-hidden className="size-4" />
              {TAB_INFO[t].label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${id}-${tab}-panel`} aria-labelledby={`${id}-${tab}`}>
        {tab === 'link' ? <LinkImport playlistId={playlistId} /> : null}
        {tab === 'file' ? <FileImport playlistId={playlistId} /> : null}
        {tab === 'list' ? <ListImport playlistId={playlistId} /> : null}
        {tab === 'one' || tab === 'empty' ? extra : null}
      </div>
    </div>
  );
}

// ── Link ──────────────────────────────────────────────────────────────────────────────────────

function describeLink(link: SourceLink): { label: string; note?: string; ok: boolean } | null {
  switch (link.kind) {
    case 'deezer':
      return { label: link.type === 'album' ? 'Deezer album' : 'Deezer playlist', ok: true };
    case 'deezer_short':
      return { label: 'Deezer share link', ok: true };
    case 'youtube':
      return { label: link.music ? 'YouTube Music playlist' : 'YouTube playlist', note: 'Songs from YouTube Music’s “Artist - Topic” channels match best.', ok: true };
    case 'apple_music':
      return link.type === 'album' ? { label: 'Apple Music album', note: 'Its songs can play straight away.', ok: true } : { label: 'Apple Music playlist', ok: false };
    case 'spotify':
      return { label: `Spotify ${link.type}`, ok: false };
    case 'unsupported':
      return { label: link.reason, ok: false };
    default:
      return null;
  }
}

function LinkImport({ playlistId }: { playlistId: string | null }) {
  const [state, action] = useActionState(importLinkAction.bind(null, playlistId), EMPTY_FORM);
  const [url, setUrl] = useState(state.values?.url ?? '');
  const link = useMemo(() => (url.trim() ? detectSource(url) : null), [url]);
  const info = link ? describeLink(link) : null;
  const blocked = Boolean(link && info && !info.ok);

  return (
    <div className="space-y-5">
      <form action={action} className="space-y-4">
        <div className="field">
          <label htmlFor="import-url" className="field-label">
            Playlist or album link
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="import-url"
              name="url"
              type="url"
              inputMode="url"
              required
              className="input"
              placeholder="https://music.youtube.com/playlist?list=…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              aria-describedby="import-url-hint"
            />
            <SubmitButton pendingText="Importing…" disabled={!link || link.kind === 'invalid' || blocked}>
              Import
            </SubmitButton>
          </div>
          <p id="import-url-hint" className="field-hint" aria-live="polite">
            {info && info.ok ? (
              <>
                <span className="font-semibold text-mint">{info.label}.</span> {info.note}
              </>
            ) : link?.kind === 'invalid' ? (
              'That doesn’t look like a link yet.'
            ) : link?.kind === 'unsupported' ? (
              <span className="text-coral">{info?.label}</span>
            ) : (
              'YouTube, YouTube Music and Deezer playlists, and Deezer or Apple Music albums, of any size.'
            )}
          </p>
        </div>
        <FormMessage state={state} />
      </form>
      {link?.kind === 'spotify' ? <SpotifyHelp /> : null}
      {link?.kind === 'apple_music' && link.type !== 'album' ? <AppleMusicHelp /> : null}
    </div>
  );
}

// ── Help for services whose links can't be read ───────────────────────────────────────────────

function HelpCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-amber/30 bg-amber/5 p-5 text-sm leading-relaxed text-haze">
      <h3 className="flex items-center gap-2 text-base font-bold text-paper">
        <CircleAlert aria-hidden className="size-4 text-amber" />
        {title}
      </h3>
      {children}
    </section>
  );
}

export function SpotifyHelp() {
  return (
    <HelpCard title="Spotify links can’t be read here">
      <p>
        Since February 2026, Spotify only lets an app read a playlist’s songs when the playlist’s owner signs in to that app with a Premium account, and
        only for a handful of approved people per app. So instead, bring the playlist as a file:
      </p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          <strong className="text-paper">Spotify’s own export.</strong> Go to your Spotify account’s Privacy page, choose <em>Download your data</em> and
          request <em>Account data</em>. Spotify emails a zip, usually within a few days. Upload the <code>Playlist1.json</code> file from it in the{' '}
          <em>File</em> tab and pick the playlist.
        </li>
        <li>
          <strong className="text-paper">A CSV file.</strong> Playlist-export tools that sign in with your own Spotify account, such as Exportify, save a
          playlist as a CSV you can upload in the <em>File</em> tab. They rely on Spotify’s rules too, so they may not always work.
        </li>
        <li>
          <strong className="text-paper">A list.</strong> Type or paste the songs as “Title - Artist” lines in the <em>List</em> tab.
        </li>
      </ol>
    </HelpCard>
  );
}

export function AppleMusicHelp() {
  return (
    <HelpCard title="Apple Music playlists can’t be read from a link">
      <p>Apple only opens playlists to its paid developer program. Album links work, though. For a playlist, export it and upload the file:</p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          Open the playlist in the Music app on a Mac (or iTunes on Windows) on a computer signed in to your Apple account. Add it to your library first if
          someone shared it with you.
        </li>
        <li>
          Choose <em>File › Library › Export Playlist…</em> and save it as a text file or XML.
        </li>
        <li>
          Upload that file in the <em>File</em> tab.
        </li>
      </ol>
    </HelpCard>
  );
}

// ── File ──────────────────────────────────────────────────────────────────────────────────────

const MAX_FILE_BYTES = 30 * 1024 * 1024; // Spotify's Playlist1.json can be large

function providerFor(format: string): SourceProvider {
  if (format.startsWith('Spotify')) return 'spotify';
  if (format.startsWith('Apple')) return 'apple_music';
  return 'csv';
}

function FileImport({ playlistId }: { playlistId: string | null }) {
  const [parsed, setParsed] = useState<ParsedPlaylists | null>(null);
  const [fileError, setFileError] = useState('');
  const [pick, setPick] = useState(0);
  const [reading, setReading] = useState(false);

  async function onFile(file: File | undefined) {
    setParsed(null);
    setFileError('');
    setPick(0);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError('That file is too big. Upload one playlist’s export (under 30 MB).');
      return;
    }
    setReading(true);
    try {
      const result = parseImportFile(file.name, new Uint8Array(await file.arrayBuffer()));
      const usable = result.playlists.filter((p) => p.rows.length);
      if (!usable.length) {
        setFileError(
          result.format === 'JSON file'
            ? 'That JSON file isn’t a Spotify playlist export. Upload Playlist1.json from Spotify’s “Download your data”.'
            : 'No songs found. The file needs a title and an artist for each song: a header row with columns like “Track Name” and “Artist Name(s)”, or lines like “Title - Artist”.',
        );
      } else {
        setParsed({ ...result, playlists: usable });
      }
    } catch {
      setFileError('Couldn’t read that file.');
    } finally {
      setReading(false);
    }
  }

  const chosen = parsed?.playlists[pick] ?? null;
  return (
    <div className="space-y-5">
      <div className="field">
        <label htmlFor="import-file" className="field-label">
          Exported playlist file
        </label>
        <input
          id="import-file"
          type="file"
          accept=".csv,.tsv,.txt,.json,.xml,text/csv,text/plain,application/json,text/xml"
          className="input file:mr-3 file:rounded-full file:border-0 file:bg-plum-raised file:px-3 file:py-1 file:text-sm file:font-semibold file:text-paper"
          onChange={(e) => void onFile(e.target.files?.[0])}
          aria-describedby="import-file-hint"
        />
        <p id="import-file-hint" className="field-hint">
          {reading
            ? 'Reading…'
            : 'Spotify’s Playlist1.json, a CSV from a playlist-export tool, an Apple Music playlist export (.txt or .xml), or any CSV with title and artist columns.'}
        </p>
      </div>
      {fileError ? (
        <p role="alert" className="rounded-xl bg-coral/10 px-3 py-2.5 text-sm text-coral">
          {fileError}
        </p>
      ) : null}
      {parsed && parsed.playlists.length > 1 ? (
        <div className="field">
          <label htmlFor="import-pick" className="field-label">
            Playlist ({parsed.playlists.length} in this file)
          </label>
          <select id="import-pick" className="input" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
            {parsed.playlists.map((p, i) => (
              <option key={i} value={i}>
                {p.name} ({p.rows.length} {p.rows.length === 1 ? 'song' : 'songs'})
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {chosen && parsed ? <RowsForm key={`${pick}-${chosen.name}`} playlistId={playlistId} parsed={chosen} provider={providerFor(parsed.format)} /> : null}
      {!parsed ? (
        <details className="group text-sm text-haze">
          <summary className="cursor-pointer font-semibold text-violet-soft hover:text-paper">Where do I get a file?</summary>
          <div className="mt-4 space-y-4">
            <SpotifyHelp />
            <AppleMusicHelp />
          </div>
        </details>
      ) : null}
    </div>
  );
}

// ── Pasted list ───────────────────────────────────────────────────────────────────────────────

function ListImport({ playlistId }: { playlistId: string | null }) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseList(text) : null), [text]);
  return (
    <div className="space-y-5">
      <div className="field">
        <label htmlFor="import-list" className="field-label">
          Songs, one per line
        </label>
        <textarea
          id="import-list"
          rows={8}
          className="input font-mono text-sm leading-relaxed"
          placeholder={'Blinding Lights - The Weeknd\nKesariya - Arijit Singh\nBohemian Rhapsody by Queen'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-describedby="import-list-hint"
        />
        <p id="import-list-hint" className="field-hint">
          “Title - Artist” or “Title by Artist”. If you wrote “Artist - Title” instead, that’s fine: matching tries both ways round.
        </p>
      </div>
      {parsed ? <RowsForm playlistId={playlistId} parsed={parsed} provider="paste" /> : null}
    </div>
  );
}

// ── Preview and submit ────────────────────────────────────────────────────────────────────────

const PREVIEW_ROWS = 6;

function RowsForm({ playlistId, parsed, provider }: { playlistId: string | null; parsed: ParsedImport; provider: SourceProvider }) {
  const [state, action] = useActionState(importRowsAction.bind(null, playlistId), EMPTY_FORM);
  const rows = parsed.rows;
  const payload = useMemo(
    () => JSON.stringify(rows.map((r) => ({ title: r.title, artist: r.artist, album: r.album, durationMs: r.durationMs, swappable: r.swappable || undefined }))),
    [rows],
  );
  if (!rows.length) {
    return <p className="text-sm text-haze">No songs yet: each line needs a title and an artist.</p>;
  }
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="rows" value={payload} />
      <input type="hidden" name="provider" value={provider} />
      <div className="overflow-hidden rounded-2xl ring-1 ring-plum-line">
        <p className="flex flex-wrap items-baseline justify-between gap-2 bg-plum-raised/60 px-4 py-2.5 text-sm">
          <span>
            <strong className="text-paper">{rows.length}</strong> <span className="text-haze">{rows.length === 1 ? 'song' : 'songs'} found</span>
          </span>
          <span className="text-dim">{parsed.format}</span>
        </p>
        <ol className="divide-y divide-plum-line/60 text-sm">
          {rows.slice(0, PREVIEW_ROWS).map((r, i) => (
            <li key={i} className="flex gap-3 px-4 py-2">
              <span className="w-5 shrink-0 text-right text-dim tabular-nums">{i + 1}</span>
              <span className="min-w-0 truncate">
                <span className="font-semibold text-paper">{r.title}</span>
                <span className="ml-2 text-haze">{r.artist}</span>
              </span>
            </li>
          ))}
          {rows.length > PREVIEW_ROWS ? <li className="px-4 py-2 text-dim">and {rows.length - PREVIEW_ROWS} more</li> : null}
        </ol>
      </div>
      {parsed.skipped || parsed.overLimit ? (
        <p className="text-sm text-haze">
          {parsed.skipped ? `${parsed.skipped} ${parsed.skipped === 1 ? 'line was' : 'lines were'} skipped (no artist, or not a song). ` : ''}
          {parsed.overLimit ? `${parsed.overLimit} left out: a playlist holds up to ${MAX_IMPORT_TRACKS.toLocaleString('en-US')} songs.` : ''}
        </p>
      ) : null}
      {playlistId ? null : (
        <div className="field">
          <label htmlFor="import-name" className="field-label">
            Playlist name
          </label>
          <input
            id="import-name"
            name="name"
            required
            maxLength={TEXT_LIMITS.playlistTitle}
            className="input"
            defaultValue={state.values?.name ?? parsed.name ?? ''}
            placeholder="Road trip singalongs"
          />
        </div>
      )}
      <FormMessage state={state} />
      <SubmitButton pendingText="Importing…">
        {playlistId ? `Add ${rows.length} ${rows.length === 1 ? 'song' : 'songs'}` : `Create playlist with ${rows.length} ${rows.length === 1 ? 'song' : 'songs'}`}
      </SubmitButton>
    </form>
  );
}
