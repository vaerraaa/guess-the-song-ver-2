import type { GamePhase, GameSong, RoomSettings, ServerErrorCode, StandingView } from '@gts/core';

/** An expected refusal (bad timing, not the host…). Sent to the player as an error message. */
export class GameError extends Error {
  readonly code: ServerErrorCode;
  constructor(code: ServerErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface RoomRecord {
  id: string;
  code: string;
  phase: 'lobby' | 'playing' | 'finished' | 'closed';
  hostUserId: string;
  settings: RoomSettings;
  playlistId: string | null;
  playlistTitle: string | null;
}

export interface PlayerRecord {
  id: string;
  userId: string;
  name: string;
  avatarColor: number;
  isReady: boolean;
  isGuest: boolean;
}

export interface AudioRef {
  provider: string;
  trackId: string;
  storefront: string | null;
  previewUrl: string | null;
}

export interface PoolSong extends GameSong {
  audio: AudioRef | null;
}

export interface ResolvedAudio {
  url: string;
  artworkUrl: string | null;
}

export interface RoundAnswer {
  choice?: number;
  guess?: string;
  correct: boolean;
  elapsedMs: number;
  points: number;
  /** Streak after this answer. */
  streak: number;
}

export interface SavedAnswer extends RoundAnswer {
  playerId: string;
}

export interface FinalResult extends StandingView {
  userId: string;
  totalCorrectMs: number;
}

/** Everything the engine needs from the database and the audio providers. */
export interface GameStore {
  loadRoom(code: string): Promise<RoomRecord | null>;
  loadPlayers(roomId: string): Promise<PlayerRecord[]>;
  loadSongPool(playlistId: string): Promise<PoolSong[]>;
  /** Fresh preview links for these songs. Songs without one are left out of the map. */
  resolveAudio(songs: PoolSong[]): Promise<Map<string, ResolvedAudio>>;
  beginGame(room: RoomRecord): Promise<string>;
  saveRound(gameId: string, round: PreparedRound, number: number, startsAt: number, endsAt: number, answers: SavedAnswer[]): Promise<void>;
  finishGame(gameId: string, roomId: string, results: FinalResult[]): Promise<void>;
  abandonGame(gameId: string): Promise<void>;
  /** Back to the lobby for another game: everyone but the host confirms again. */
  resetRoom(roomId: string, hostUserId: string): Promise<void>;
  saveSnapshot(roomId: string, state: EngineState | null): Promise<void>;
  loadSnapshot(roomId: string): Promise<EngineState | null>;
  /** Snapshots of rooms that are still open, for recovery after a restart. */
  listSnapshots(): Promise<EngineState[]>;
}

export interface PreparedRound {
  songId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  aliases: string[];
  audioProvider: string;
  audioUrl: string;
  offsetSec: number;
  options?: { title: string; artist: string }[];
  correctIndex?: number;
}

export interface EnginePlayer {
  id: string;
  userId: string;
  name: string;
  avatarColor: number;
  isGuest: boolean;
  active: boolean;
  score: number;
  streak: number;
  bestStreak: number;
  correct: number;
  answers: number;
  totalCorrectMs: number;
}

/** The whole room state. Serialisable: it is snapshotted to Postgres and restored after a restart. */
export interface EngineState {
  version: 1;
  roomId: string;
  code: string;
  hostUserId: string;
  settings: RoomSettings;
  playlistId: string | null;
  playlistTitle: string | null;
  phase: GamePhase;
  gameId: string | null;
  rounds: PreparedRound[];
  /** -1 before the first round. */
  roundIndex: number;
  startsAt: number;
  endsAt: number;
  phaseEndsAt: number | null;
  players: EnginePlayer[];
  /** This round's answers, by player id. */
  answers: Record<string, RoundAnswer>;
  /** Last round's outcome per player id, shown during the reveal. */
  lastResults: Record<string, { correct: boolean; points: number }>;
  standings: FinalResult[] | null;
}
