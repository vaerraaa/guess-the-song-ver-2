// Room settings: the single source of truth for what a host may configure.
// The server runs every incoming settings object through `normalizeRoomSettings`, so a client
// can never set values outside these limits.

export const ROOM_LIMITS = {
  maxPlayers: 16,
  minRounds: 3,
  maxRounds: 30,
  minRoundSec: 10,
  maxRoundSec: 45,
  minLives: 1,
  maxLives: 5,
  minTeams: 2,
  maxTeams: 4,
  /** Every audio source we use gives 30-second previews. */
  previewLengthSec: 30,
} as const;

export const SNIPPET_LENGTHS = [5, 10, 15, 20, 30] as const;
export type SnippetLength = (typeof SNIPPET_LENGTHS)[number];

export const MODE_IDS = ['classic', 'race', 'elimination', 'team'] as const;
export type ModeId = (typeof MODE_IDS)[number];

export interface ModeInfo {
  id: ModeId;
  name: string;
  tagline: string;
  description: string;
  /** False until the mode's rules ship (Phase 6). Hosts can't pick an unavailable mode. */
  available: boolean;
}

export const MODES: Record<ModeId, ModeInfo> = {
  classic: {
    id: 'classic',
    name: 'Classic',
    tagline: 'Name it, score it',
    description: 'Everyone answers every round. Points for a correct answer, plus a bonus for speed.',
    available: true,
  },
  race: {
    id: 'race',
    name: 'Race',
    tagline: 'First right answer wins big',
    description: 'The first correct answer takes the top prize. Later correct answers still score, but less.',
    available: false,
  },
  elimination: {
    id: 'elimination',
    name: 'Elimination',
    tagline: 'Last one standing',
    description: 'Wrong or missed answers cost a life. Run out and you’re out. The last player left wins.',
    available: false,
  },
  team: {
    id: 'team',
    name: 'Team',
    tagline: 'Squad up',
    description: 'Split into teams. Every member’s points count toward the team total.',
    available: false,
  },
};

export const ANSWER_FORMATS = ['choice', 'typed'] as const;
export type AnswerFormat = (typeof ANSWER_FORMATS)[number];

export const ANSWER_FORMAT_INFO: Record<AnswerFormat, { name: string; description: string }> = {
  choice: { name: 'Multiple choice', description: 'Pick the right title from four options.' },
  typed: { name: 'Type the title', description: 'Type the song’s title. Small typos are forgiven.' },
};

export interface RoomSettings {
  mode: ModeId;
  answerFormat: AnswerFormat;
  rounds: number;
  /** How much of the song plays. */
  snippetSec: SnippetLength;
  /** How long players have to answer, from the moment the snippet starts. */
  roundSec: number;
  speedBonus: boolean;
  streaks: boolean;
  /** Elimination only. */
  lives: number;
  /** Race only. */
  racePoints: { first: number; later: number };
  /** Team only. */
  teams: { count: number; assignment: 'auto' | 'manual' };
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  mode: 'classic',
  answerFormat: 'choice',
  rounds: 10,
  snippetSec: 15,
  roundSec: 20,
  speedBonus: true,
  streaks: true,
  lives: 3,
  racePoints: { first: 200, later: 50 },
  teams: { count: 2, assignment: 'auto' },
};

const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

/** Coerce untrusted input into valid settings. Unknown fields are dropped; bad values fall back. */
export function normalizeRoomSettings(input: unknown, base: RoomSettings = DEFAULT_ROOM_SETTINGS): RoomSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const availableModes = MODE_IDS.filter((m) => MODES[m].available);
  const mode = pick(raw.mode, availableModes, availableModes.includes(base.mode) ? base.mode : 'classic');
  const snippetNum = Number(raw.snippetSec);
  const snippetSec = (SNIPPET_LENGTHS as readonly number[]).includes(snippetNum) ? (snippetNum as SnippetLength) : base.snippetSec;
  const roundSec = clampInt(raw.roundSec, Math.max(ROOM_LIMITS.minRoundSec, snippetSec), ROOM_LIMITS.maxRoundSec, Math.max(base.roundSec, snippetSec));
  const race = (raw.racePoints && typeof raw.racePoints === 'object' ? raw.racePoints : {}) as Record<string, unknown>;
  const teams = (raw.teams && typeof raw.teams === 'object' ? raw.teams : {}) as Record<string, unknown>;
  const first = clampInt(race.first, 10, 1000, base.racePoints.first);
  return {
    mode,
    answerFormat: pick(raw.answerFormat, ANSWER_FORMATS, base.answerFormat),
    rounds: clampInt(raw.rounds, ROOM_LIMITS.minRounds, ROOM_LIMITS.maxRounds, base.rounds),
    snippetSec,
    roundSec,
    speedBonus: typeof raw.speedBonus === 'boolean' ? raw.speedBonus : base.speedBonus,
    streaks: typeof raw.streaks === 'boolean' ? raw.streaks : base.streaks,
    lives: clampInt(raw.lives, ROOM_LIMITS.minLives, ROOM_LIMITS.maxLives, base.lives),
    racePoints: { first, later: clampInt(race.later, 0, first, Math.min(base.racePoints.later, first)) },
    teams: {
      count: clampInt(teams.count, ROOM_LIMITS.minTeams, ROOM_LIMITS.maxTeams, base.teams.count),
      assignment: pick(teams.assignment, ['auto', 'manual'] as const, base.teams.assignment),
    },
  };
}

/** One-line summary for lobby cards, e.g. "Classic · 10 rounds · 15s clips · multiple choice". */
export function describeSettings(s: RoomSettings): string {
  return [MODES[s.mode].name, `${s.rounds} rounds`, `${s.snippetSec}s clips`, ANSWER_FORMAT_INFO[s.answerFormat].name.toLowerCase()].join(' · ');
}

/** Minimum playable tracks a playlist needs for these settings. Multiple choice needs 4 distinct options. */
export function minimumTracksFor(s: RoomSettings): number {
  return Math.max(s.answerFormat === 'choice' ? 4 : 1, Math.min(s.rounds, 4));
}
