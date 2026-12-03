'use client';
// Filters a playlist's song list to the songs that need attention. The rows are rendered on the
// server and tagged with data-group; this only switches which group CSS shows (see .track-filter
// in globals.css), so filtering is instant even for thousands of songs and nothing reloads.

import { type ReactNode, useState } from 'react';

export type TrackGroup = 'review' | 'unavailable';
type Filter = 'all' | TrackGroup;

const EMPTY: Record<TrackGroup, string> = {
  review: 'Nothing left to review.',
  unavailable: 'No unavailable songs left.',
};

export function TrackFilter({ total, review, unavailable, children }: { total: number; review: number; unavailable: number; children: ReactNode }) {
  const [filter, setFilter] = useState<Filter>('all');
  const counts: Record<Filter, number> = { all: total, review, unavailable };
  // A filter shows while it has songs, and stays while selected (so it doesn't vanish under you).
  const options = (
    [
      ['all', 'All'],
      ['review', 'Needs review'],
      ['unavailable', 'Unavailable'],
    ] as const
  ).filter(([key]) => key === 'all' || counts[key] > 0 || filter === key);
  const empty = filter !== 'all' && counts[filter] === 0;

  return (
    <div className="space-y-3">
      {options.length > 1 ? (
        <div role="group" aria-label="Show songs" className="flex flex-wrap gap-2">
          {options.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`btn btn-sm ${filter === key ? 'btn-secondary ring-1 ring-violet/60' : 'btn-ghost'}`}
            >
              {label}
              <span className={`tabular-nums ${filter === key ? 'text-paper' : 'text-dim'}`}>{counts[key]}</span>
            </button>
          ))}
        </div>
      ) : null}
      {empty ? (
        <p className="panel flex flex-wrap items-center justify-between gap-3 p-5 text-haze" role="status">
          {EMPTY[filter]}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilter('all')}>
            Show all songs
          </button>
        </p>
      ) : (
        <div className="track-filter" data-filter={filter}>
          {children}
        </div>
      )}
    </div>
  );
}
