// The authoritative room engine. One instance per open room, held in memory by the hub.
//
// Every change runs through `run()`, a per-room queue, so timers, answers and host actions
// never interleave. Every change ends with a snapshot (for crash recovery) and a broadcast.
// Rounds and answers reach the readable game tables only once a round is revealed, so a
// player can't look the song up in the database while it is playing.

import {
  ANSWER_GRACE_MS,
  FIRST_ROUND_LEAD_IN_MS,
  type GameView,
  MAX_GUESS_LENGTH,
  type PlayerView,
  REVEAL_MS,
  ROOM_LIMITS,
  ROUND_LEAD_IN_MS,
  type Rng,
  buildQuestion,
  checkTitleGuess,
  cleanText,
  coreTitle,
  scoreAnswer,
  shuffle,
} from '@gts/core';
import {
  type EnginePlayer,
  type EngineState,
  type FinalResult,
  GameError,
  type GameStore,
  type PlayerRecord,
  type PoolSong,
  type PreparedRound,
  type RoomRecord,
  type RoundAnswer,
} from './types.ts';

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface EngineHooks {
  /** State changed: send every connected player their view. */
  onChange(engine: RoomEngine): void;
  /** These players were removed (or everyone, when the room closed). */
  onGone(engine: RoomEngine, reason: 'room_closed' | 'removed', userIds: string[] | null): void;
}

export interface EngineDeps {
  store: GameStore;
  clock?: Clock;
  hooks: EngineHooks;
  rng?: Rng;
  log?: (message: string, error?: unknown) => void;
}

/** Up to this many songs get a preview lookup per game (the iTunes lookup takes 200 ids per call). */
const MAX_AUDIO_LOOKUPS = 200;

function lobbyState(room: RoomRecord): EngineState {
  return {
    version: 1,
    roomId: room.id,
    code: room.code,
    hostUserId: room.hostUserId,
    settings: room.settings,
    playlistId: room.playlistId,
    playlistTitle: room.playlistTitle,
    phase: 'lobby',
    gameId: null,
    rounds: [],
    roundIndex: -1,
    startsAt: 0,
    endsAt: 0,
    phaseEndsAt: null,
    players: [],
    answers: {},
    lastResults: {},
    standings: null,
  };
}

/** What a player answered, for the reveal: only the pick itself, not its timing or points. */
function pickOf(answer: RoundAnswer | undefined): PlayerView['pick'] {
  if (!answer) return null;
  return answer.choice !== undefined ? { choice: answer.choice } : { guess: answer.guess ?? '' };
}

function freshTotals(p: EnginePlayer): EnginePlayer {
  return { ...p, score: 0, streak: 0, bestStreak: 0, correct: 0, answers: 0, totalCorrectMs: 0 };
}

export class RoomEngine {
  state: EngineState;
  private readonly store: GameStore;
  private readonly clock: Clock;
  private readonly hooks: EngineHooks;
  private readonly rng: Rng;
  private readonly log: (message: string, error?: unknown) => void;
  private readonly connections = new Map<string, number>();
  private timer: unknown = null;
  private queue: Promise<unknown> = Promise.resolve();
  private snapshots: Promise<unknown> = Promise.resolve();
  private closed = false;
  lastActivity: number;

  constructor(state: EngineState, deps: EngineDeps) {
    this.state = state;
    this.store = deps.store;
    this.clock = deps.clock ?? systemClock;
    this.hooks = deps.hooks;
    this.rng = deps.rng ?? Math.random;
    this.log = deps.log ?? ((m, e) => console.error(m, e ?? ''));
    this.lastActivity = this.clock.now();
  }

  static forRoom(room: RoomRecord, deps: EngineDeps): RoomEngine {
    return new RoomEngine(lobbyState(room), deps);
  }

  /** Rebuild from a snapshot and pick the timers back up where they were. */
  static restore(state: EngineState, deps: EngineDeps): RoomEngine {
    const engine = new RoomEngine(state, deps);
    void engine.run(() => engine.resume());
    return engine;
  }

  get code(): string {
    return this.state.code;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get connectionCount(): number {
    let n = 0;
    for (const c of this.connections.values()) n += c;
    return n;
  }

  /** Run a change on this room's queue. Errors reach the caller; the queue keeps going. */
  run<T>(fn: () => Promise<T> | T): Promise<T> {
    const result = this.queue.then(() => (this.closed ? Promise.reject(new GameError('room_closed', 'This room has closed.')) : fn()));
    this.queue = result.catch(() => undefined);
    this.lastActivity = this.clock.now();
    return result;
  }

  /** Resolves once queued work and snapshot writes are done (tests and shutdown). */
  async idle(): Promise<void> {
    for (let i = 0; i < 20; i++) {
      const q = this.queue;
      const s = this.snapshots;
      await q;
      await s;
      if (q === this.queue && s === this.snapshots) return;
    }
  }

  // ---- players and connections ------------------------------------------------------------

  /** A player opened a connection. Confirms they're an active member (and seats a newcomer). */
  join(userId: string): Promise<void> {
    return this.run(async () => {
      const player = this.state.players.find((p) => p.userId === userId && p.active);
      if (!player) {
        await this.refreshMembers();
        if (!this.state.players.some((p) => p.userId === userId && p.active)) {
          throw new GameError('not_member', 'You’re not in this room. Join it with its code first.');
        }
      }
      this.connections.set(userId, (this.connections.get(userId) ?? 0) + 1);
      this.changed(false);
    });
  }

  leave(userId: string): void {
    const n = (this.connections.get(userId) ?? 0) - 1;
    if (n > 0) this.connections.set(userId, n);
    else this.connections.delete(userId);
    void this.run(() => {
      if (this.state.phase === 'question' && this.everyoneAnswered()) return this.endQuestion(this.state.roundIndex);
      this.changed(false);
    }).catch(() => undefined);
  }

  isConnected(userId: string): boolean {
    return (this.connections.get(userId) ?? 0) > 0;
  }

  /** Reload the room and its members from the database. Closes the engine if the room closed. */
  private async refreshMembers(): Promise<PlayerRecord[]> {
    const room = await this.store.loadRoom(this.state.code);
    if (!room || room.id !== this.state.roomId) {
      await this.close();
      throw new GameError('room_closed', 'This room has closed.');
    }
    this.state.hostUserId = room.hostUserId;
    if (this.state.phase === 'lobby' || this.state.phase === 'final') {
      this.state.settings = room.settings;
      this.state.playlistId = room.playlistId;
      this.state.playlistTitle = room.playlistTitle;
    }
    const records = await this.store.loadPlayers(room.id);
    const removed = this.syncPlayers(records);
    if (removed.length) this.hooks.onGone(this, 'removed', removed);
    return records;
  }

  /** Returns the user ids that are no longer active members. */
  private syncPlayers(records: PlayerRecord[]): string[] {
    const byUser = new Map(records.map((r) => [r.userId, r]));
    const removed: string[] = [];
    for (const p of this.state.players) {
      const r = byUser.get(p.userId);
      if (r) {
        p.name = r.name;
        p.avatarColor = r.avatarColor;
        p.id = r.id;
        p.isGuest = r.isGuest;
        p.active = true;
        byUser.delete(p.userId);
      } else if (p.active) {
        p.active = false;
        removed.push(p.userId);
      }
    }
    for (const r of byUser.values()) {
      this.state.players.push({
        id: r.id,
        userId: r.userId,
        name: r.name,
        avatarColor: r.avatarColor,
        isGuest: r.isGuest,
        active: true,
        score: 0,
        streak: 0,
        bestStreak: 0,
        correct: 0,
        answers: 0,
        totalCorrectMs: 0,
      });
    }
    // In the lobby, people who left don't need a seat on the board.
    if (this.state.phase === 'lobby') this.state.players = this.state.players.filter((p) => p.active);
    return removed;
  }

  // ---- host actions -----------------------------------------------------------------------

  start(userId: string): Promise<void> {
    return this.run(async () => {
      if (this.state.phase !== 'lobby') throw new GameError('wrong_phase', 'The game has already started.');
      const records = await this.refreshMembers();
      const s = this.state;
      if (s.hostUserId !== userId) throw new GameError('not_host', 'Only the host can start the game.');
      const waiting = records.filter((r) => !r.isReady && r.userId !== s.hostUserId);
      if (waiting.length) {
        const names = waiting.map((r) => r.name);
        const list = names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ');
        throw new GameError('not_ready', `Waiting for ${list} to get ready.`);
      }
      if (!s.playlistId) throw new GameError('not_enough_songs', 'Pick a playlist first.');

      const rounds = await this.prepareRounds(await this.store.loadSongPool(s.playlistId));
      const room: RoomRecord = {
        id: s.roomId,
        code: s.code,
        phase: 'lobby',
        hostUserId: s.hostUserId,
        settings: s.settings,
        playlistId: s.playlistId,
        playlistTitle: s.playlistTitle,
      };
      s.gameId = await this.store.beginGame(room);
      s.rounds = rounds;
      s.players = s.players.filter((p) => p.active).map(freshTotals);
      s.standings = null;
      this.beginQuestion(0, FIRST_ROUND_LEAD_IN_MS);
    });
  }

  playAgain(userId: string): Promise<void> {
    return this.run(async () => {
      if (this.state.phase !== 'final') throw new GameError('wrong_phase', 'Finish this game first.');
      await this.refreshMembers();
      if (this.state.hostUserId !== userId) throw new GameError('not_host', 'Only the host can start another game.');
      await this.store.resetRoom(this.state.roomId, this.state.hostUserId);
      const s = this.state;
      Object.assign(s, {
        phase: 'lobby',
        gameId: null,
        rounds: [],
        roundIndex: -1,
        startsAt: 0,
        endsAt: 0,
        phaseEndsAt: null,
        answers: {},
        lastResults: {},
        standings: null,
      } satisfies Partial<EngineState>);
      s.players = s.players.filter((p) => p.active).map(freshTotals);
      this.changed(true);
    });
  }

  private async prepareRounds(pool: PoolSong[]): Promise<PreparedRound[]> {
    const s = this.state.settings;
    const playable = pool.filter((song) => song.audio);
    if (s.answerFormat === 'choice' && new Set(pool.map((song) => coreTitle(song.title))).size < 4) {
      throw new GameError('not_enough_songs', 'Multiple choice needs at least 4 different songs in the playlist.');
    }
    const candidates = shuffle(playable, this.rng).slice(0, Math.min(MAX_AUDIO_LOOKUPS, s.rounds * 2 + 10));
    let audio;
    try {
      audio = await this.store.resolveAudio(candidates);
    } catch (error) {
      this.log('audio lookup failed', error);
      throw new GameError('server_error', 'Couldn’t reach the music preview service. Try again in a minute.');
    }
    const chosen = candidates.filter((song) => audio.has(song.id)).slice(0, s.rounds);
    if (!chosen.length) throw new GameError('not_enough_songs', 'None of this playlist’s songs have a preview available right now.');

    const maxOffset = Math.max(0, ROOM_LIMITS.previewLengthSec - 1 - s.snippetSec);
    return chosen.map((song) => {
      const resolved = audio.get(song.id)!;
      const round: PreparedRound = {
        songId: song.id,
        title: song.title,
        artist: song.artist,
        artworkUrl: song.artworkUrl ?? resolved.artworkUrl,
        aliases: song.aliases ?? [],
        audioProvider: song.audio!.provider,
        audioUrl: resolved.url,
        offsetSec: Math.floor(this.rng() * (maxOffset + 1)),
      };
      if (s.answerFormat === 'choice') {
        const q = buildQuestion(song, pool, { rng: this.rng });
        round.options = q.options.map((o) => ({ title: o.title, artist: o.artist }));
        round.correctIndex = q.correctIndex;
      }
      return round;
    });
  }

  // ---- rounds -----------------------------------------------------------------------------

  private beginQuestion(index: number, leadInMs: number): void {
    const s = this.state;
    const now = this.clock.now();
    s.phase = 'question';
    s.roundIndex = index;
    s.answers = {};
    s.lastResults = {};
    s.startsAt = now + leadInMs;
    s.endsAt = s.startsAt + s.settings.roundSec * 1000;
    s.phaseEndsAt = s.endsAt;
    this.schedule(s.endsAt - now, () => this.endQuestion(index));
    this.changed(true);
  }

  answer(userId: string, input: { round?: unknown; choice?: unknown; guess?: unknown }, receivedAt = this.clock.now()): Promise<void> {
    return this.run(async () => {
      const s = this.state;
      if (s.phase !== 'question' || input.round !== s.roundIndex + 1) throw new GameError('late', 'That round is over.');
      const player = s.players.find((p) => p.userId === userId && p.active);
      if (!player) throw new GameError('not_member', 'You’re not playing in this game.');
      if (receivedAt < s.startsAt) throw new GameError('wrong_phase', 'Wait for the clip to start.');
      if (receivedAt > s.endsAt + ANSWER_GRACE_MS) throw new GameError('late', 'Time’s up for this round.');
      if (s.answers[player.id]) throw new GameError('already_answered', 'You’ve already answered this round.');

      const round = s.rounds[s.roundIndex]!;
      let correct: boolean;
      const entry: Partial<RoundAnswer> = {};
      if (s.settings.answerFormat === 'choice') {
        const choice = input.choice;
        if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice >= (round.options?.length ?? 0)) {
          throw new GameError('bad_request', 'Pick one of the four answers.');
        }
        correct = choice === round.correctIndex;
        entry.choice = choice;
      } else {
        const guess = cleanText(typeof input.guess === 'string' ? input.guess : '', MAX_GUESS_LENGTH);
        if (!guess) throw new GameError('bad_request', 'Type a title first.');
        correct = checkTitleGuess(guess, round.title, round.aliases).correct;
        entry.guess = guess;
      }

      const elapsedMs = Math.min(s.settings.roundSec * 1000, Math.max(0, receivedAt - s.startsAt));
      const streak = correct ? player.streak + 1 : 0;
      const { points } = scoreAnswer({
        correct,
        elapsedMs,
        timeLimitSec: s.settings.roundSec,
        streak,
        speedBonusMultiplier: s.settings.speedBonus ? 1 : 0,
        useStreaks: s.settings.streaks,
      });
      s.answers[player.id] = { ...entry, correct, elapsedMs, points, streak };

      if (this.everyoneAnswered()) await this.endQuestion(s.roundIndex);
      else this.changed(true);
    });
  }

  /** Every connected, active player has answered (and at least one is connected). */
  private everyoneAnswered(): boolean {
    const here = this.state.players.filter((p) => p.active && this.isConnected(p.userId));
    return here.length > 0 && here.every((p) => this.state.answers[p.id]);
  }

  private async endQuestion(index: number): Promise<void> {
    const s = this.state;
    if (s.phase !== 'question' || s.roundIndex !== index) return;
    this.clearTimer();
    const results: EngineState['lastResults'] = {};
    for (const p of s.players) {
      const a = s.answers[p.id];
      if (a) {
        p.answers += 1;
        p.score += a.points;
        p.streak = a.streak;
        p.bestStreak = Math.max(p.bestStreak, a.streak);
        if (a.correct) {
          p.correct += 1;
          p.totalCorrectMs += a.elapsedMs;
        }
        results[p.id] = { correct: a.correct, points: a.points };
      } else if (p.active) {
        p.streak = 0;
        results[p.id] = { correct: false, points: 0 };
      }
    }
    s.lastResults = results;
    s.phase = 'reveal';
    s.phaseEndsAt = this.clock.now() + REVEAL_MS;
    this.schedule(REVEAL_MS, () => this.afterReveal(index));
    this.changed(true);

    const round = s.rounds[index];
    if (s.gameId && round) {
      const answers = Object.entries(s.answers).map(([playerId, a]) => ({ playerId, ...a }));
      try {
        await this.store.saveRound(s.gameId, round, index + 1, s.startsAt, s.endsAt, answers);
      } catch (error) {
        this.log(`saving round ${index + 1} of ${s.code} failed`, error);
      }
    }
  }

  private async afterReveal(index: number): Promise<void> {
    const s = this.state;
    if (s.phase !== 'reveal' || s.roundIndex !== index) return;
    if (index + 1 >= s.rounds.length) return this.finish();
    try {
      await this.refreshMembers(); // pick up joins, leaves, removals and a new host between rounds
    } catch (error) {
      if (error instanceof GameError && error.code === 'room_closed') return;
      this.log(`refreshing ${s.code} failed`, error); // keep playing with who we have
    }
    this.beginQuestion(index + 1, ROUND_LEAD_IN_MS);
  }

  private async finish(): Promise<void> {
    const s = this.state;
    const ranked = [...s.players]
      .filter((p) => p.active || p.answers > 0)
      .sort((a, b) => b.score - a.score || b.correct - a.correct || a.totalCorrectMs - b.totalCorrectMs);
    let rank = 0;
    let previous: number | null = null;
    const results: FinalResult[] = ranked.map((p, i) => {
      if (p.score !== previous) rank = i + 1;
      previous = p.score;
      return {
        playerId: p.id,
        userId: p.userId,
        name: p.name,
        avatarColor: p.avatarColor,
        score: p.score,
        rank,
        correct: p.correct,
        answers: p.answers,
        bestStreak: p.bestStreak,
        totalCorrectMs: p.totalCorrectMs,
        won: rank === 1 && p.score > 0,
      };
    });
    s.standings = results;
    s.phase = 'final';
    s.phaseEndsAt = null;
    this.changed(true);
    if (s.gameId) {
      try {
        await this.store.finishGame(s.gameId, s.roomId, results);
      } catch (error) {
        this.log(`saving results of ${s.code} failed`, error);
      }
    }
  }

  /** After a restart: continue the phase the snapshot was in. */
  private async resume(): Promise<void> {
    const s = this.state;
    const now = this.clock.now();
    if (s.phase === 'question') {
      if (now >= s.endsAt) await this.endQuestion(s.roundIndex);
      else this.schedule(s.endsAt - now, () => this.endQuestion(s.roundIndex));
    } else if (s.phase === 'reveal') {
      const index = s.roundIndex;
      this.schedule(Math.max(0, (s.phaseEndsAt ?? now) - now), () => this.afterReveal(index));
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.clearTimer();
    const { gameId, phase } = this.state;
    if (gameId && phase !== 'final') await this.store.abandonGame(gameId).catch((e) => this.log('abandon failed', e));
    this.hooks.onGone(this, 'room_closed', null);
  }

  // ---- plumbing ---------------------------------------------------------------------------

  private schedule(ms: number, fn: () => Promise<void> | void): void {
    this.clearTimer();
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      void this.run(fn).catch((error) => this.log(`timer in ${this.state.code} failed`, error));
    }, Math.max(0, ms));
  }

  private clearTimer(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  /** Broadcast, and snapshot when the state itself changed (not just who's connected). */
  private changed(snapshot: boolean): void {
    if (snapshot) {
      const copy = structuredClone(this.state);
      const save = copy.phase === 'lobby' ? null : copy;
      this.snapshots = this.snapshots
        .then(() => this.store.saveSnapshot(copy.roomId, save))
        .catch((error) => this.log(`snapshot of ${copy.code} failed`, error));
    }
    this.hooks.onChange(this);
  }

  // ---- views ------------------------------------------------------------------------------

  /** What one player may see right now. Never includes the answer before the reveal. */
  viewFor(userId: string): GameView {
    const s = this.state;
    const me = s.players.find((p) => p.userId === userId) ?? null;
    const showResults = s.phase === 'reveal' || s.phase === 'final';
    const round = s.roundIndex >= 0 ? s.rounds[s.roundIndex] : undefined;

    const players: PlayerView[] = s.players
      .filter((p) => p.active || p.answers > 0)
      .map((p) => ({
        id: p.id,
        userId: p.userId,
        name: p.name,
        avatarColor: p.avatarColor,
        score: p.score,
        streak: p.streak,
        answered: Boolean(s.answers[p.id]),
        connected: this.isConnected(p.userId),
        active: p.active,
        lastRound: showResults ? (s.lastResults[p.id] ?? null) : undefined,
        pick: s.phase === 'reveal' ? pickOf(s.answers[p.id]) : undefined,
      }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

    const mine = me ? s.answers[me.id] : undefined;
    return {
      phase: s.phase,
      code: s.code,
      hostUserId: s.hostUserId,
      settings: s.settings,
      playlistTitle: s.playlistTitle,
      round: s.roundIndex + 1,
      totalRounds: s.rounds.length || s.settings.rounds,
      phaseEndsAt: s.phaseEndsAt,
      question:
        round && (s.phase === 'question' || s.phase === 'reveal')
          ? {
              number: s.roundIndex + 1,
              startsAt: s.startsAt,
              endsAt: s.endsAt,
              audio: { url: round.audioUrl, offsetSec: round.offsetSec, snippetSec: s.settings.snippetSec },
              format: s.settings.answerFormat,
              options: round.options,
            }
          : null,
      reveal:
        round && s.phase === 'reveal'
          ? { number: s.roundIndex + 1, title: round.title, artist: round.artist, artworkUrl: round.artworkUrl, correctIndex: round.correctIndex }
          : null,
      players,
      you: {
        playerId: me?.id ?? null,
        answer: mine ? { choice: mine.choice, guess: mine.guess } : null,
        result: showResults && me && s.phase === 'reveal' ? (s.lastResults[me.id] ?? null) : null,
      },
      standings: s.standings
        ? s.standings.map(({ userId: _u, totalCorrectMs: _t, ...rest }) => rest)
        : null,
    };
  }
}
