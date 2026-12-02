// The unified song format. Every importer (YouTube, Deezer, CSV, paste, manual) produces
// `ImportedTrack`s, so the rest of the app never cares where a playlist came from.

/** Where a playlist's track list came from. */
export const SOURCE_PROVIDERS = ['manual', 'csv', 'paste', 'deezer', 'youtube', 'spotify', 'apple_music', 'builtin'] as const;
export type SourceProvider = (typeof SOURCE_PROVIDERS)[number];

/** Authorised sources of playable audio. Metadata providers are not audio providers. */
export const AUDIO_PROVIDERS = ['itunes', 'deezer', 'upload'] as const;
export type AudioProvider = (typeof AUDIO_PROVIDERS)[number];

/** Metadata-only providers whose ids we keep for exact re-matching. */
export const EXTERNAL_ID_PROVIDERS = ['itunes', 'deezer', 'youtube', 'spotify', 'apple_music', 'isrc'] as const;
export type ExternalIdProvider = (typeof EXTERNAL_ID_PROVIDERS)[number];

/**
 * A track's lifecycle in a playlist:
 *   pending → searching → matched → playable
 *                       ↘ needs_review (uncertain match, a person decides)
 *                       ↘ unavailable (no authorised audio found) / failed (an error; can retry)
 */
export const TRACK_STATUSES = ['pending', 'searching', 'matched', 'playable', 'needs_review', 'unavailable', 'failed'] as const;
export type TrackStatus = (typeof TRACK_STATUSES)[number];

export const TRACK_STATUS_INFO: Record<TrackStatus, { label: string; help: string }> = {
  pending: { label: 'Pending', help: 'Waiting to be matched to playable audio.' },
  searching: { label: 'Searching', help: 'Looking for an authorised audio preview.' },
  matched: { label: 'Matched', help: 'Found a match; checking that it can play.' },
  playable: { label: 'Playable', help: 'Ready to use in games.' },
  needs_review: { label: 'Needs review', help: 'We found a possible match but aren’t sure. Check it and accept or reject.' },
  unavailable: { label: 'Unavailable', help: 'No authorised audio preview exists for this song.' },
  failed: { label: 'Failed', help: 'Something went wrong while matching. You can retry.' },
};

export interface ExternalId {
  provider: ExternalIdProvider;
  id: string;
  url?: string;
}

/** One track as an importer produces it. Only title and artist are required. */
export interface ImportedTrack {
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  durationMs?: number;
  releaseYear?: number;
  genre?: string;
  externalIds?: ExternalId[];
}

/** A song as the game engine sees it. */
export interface GameSong {
  id: string;
  title: string;
  artist: string;
  album?: string | null;
  artworkUrl?: string | null;
  genre?: string | null;
  releaseYear?: number | null;
  /** Alternate accepted titles for typed answers. */
  aliases?: string[];
}

export const TEXT_LIMITS = {
  title: 200,
  artist: 200,
  album: 200,
  playlistTitle: 80,
  playlistDescription: 300,
  displayName: 20,
  username: 20,
  guess: 120,
} as const;

/** Trim, drop control characters, collapse spaces and cap length. */
export function cleanText(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
