// The WebSocket protocol between the browser and the game server.
// Clients only ever send intentions ("start", "my answer is X"). The server decides timing,
// correctness and scores, and sends each player a view that never contains an answer early.

import type { RoomSettings } from './rooms.ts';

export const PROTOCOL_VERSION = 1;

/**
 * A short gap before each clip, so every browser has the new round and its audio buffered when
 * it starts. There's no visible countdown: the last song keeps playing through it while the new
 * answers animate in.
 */
export const ROUND_LEAD_IN_MS = 1_200;
/** A little longer before the first round, when nobody has any audio loaded yet. */
export const FIRST_ROUND_LEAD_IN_MS = 2_000;
/** How long the answer and scores stay on screen between rounds. */
export const REVEAL_MS = 6_000;
/** Answers that arrive this soon after the deadline still count (network delay). */
export const ANSWER_GRACE_MS = 400;
export const MAX_GUESS_LENGTH = 120;

export type ClientMessage =
  | { type: 'hello'; v: number; code: string; token: string; clientTime: number }
  | { type: 'ping'; clientTime: number }
  | { type: 'start' }
  | { type: 'answer'; round: number; choice?: number; guess?: string }
  | { type: 'playAgain' };

export type GamePhase = 'lobby' | 'question' | 'reveal' | 'final';

export interface PlayerView {
  id: string;
  userId: string;
  name: string;
  avatarColor: number;
  score: number;
  streak: number;
  /** Answered the current round (never says what or whether it was right until the reveal). */
  answered: boolean;
  connected: boolean;
  /** False once they left or were removed; their score still counts on the board. */
  active: boolean;
  /** Only during the reveal and final. */
  lastRound?: { correct: boolean; points: number } | null;
  /**
   * Only during the reveal: what they answered this round (an option's index, or their typed
   * guess), or null if they didn't answer. Never sent while the round is open.
   */
  pick?: { choice?: number; guess?: string } | null;
}

export interface QuestionView {
  number: number;
  /** Server clock (ms). The clip starts and the answer timer runs from here. */
  startsAt: number;
  endsAt: number;
  audio: { url: string; offsetSec: number; snippetSec: number };
  format: RoomSettings['answerFormat'];
  /** Multiple choice only. */
  options?: { title: string; artist: string }[];
}

export interface RevealView {
  number: number;
  title: string;
  artist: string;
  artworkUrl: string | null;
  correctIndex?: number;
}

export interface StandingView {
  playerId: string;
  name: string;
  avatarColor: number;
  score: number;
  rank: number;
  correct: number;
  answers: number;
  bestStreak: number;
  won: boolean;
}

export interface GameView {
  phase: GamePhase;
  code: string;
  hostUserId: string;
  settings: RoomSettings;
  playlistTitle: string | null;
  round: number;
  totalRounds: number;
  /** Server clock (ms) when the current phase ends, if it ends on a timer. */
  phaseEndsAt: number | null;
  question: QuestionView | null;
  reveal: RevealView | null;
  players: PlayerView[];
  you: {
    playerId: string | null;
    /** What you sent this round. */
    answer: { choice?: number; guess?: string } | null;
    /** Your result, shown once the round is revealed. */
    result: { correct: boolean; points: number } | null;
  };
  standings: StandingView[] | null;
}

export type ServerErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'not_member'
  | 'room_closed'
  | 'not_host'
  | 'not_ready'
  | 'not_enough_songs'
  | 'wrong_phase'
  | 'late'
  | 'already_answered'
  | 'rate_limited'
  | 'server_error';

export type ServerMessage =
  | { type: 'welcome'; v: number; serverTime: number; clientTime: number }
  | { type: 'pong'; serverTime: number; clientTime: number }
  | { type: 'state'; serverTime: number; view: GameView }
  | { type: 'error'; code: ServerErrorCode; message: string }
  /** The room closed or you were removed; the socket closes after this. */
  | { type: 'gone'; reason: 'room_closed' | 'removed' };
