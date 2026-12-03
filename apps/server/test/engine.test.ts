import { DEFAULT_ROOM_SETTINGS, FIRST_ROUND_LEAD_IN_MS, REVEAL_MS, ROUND_LEAD_IN_MS, type RoomSettings, seededRandom } from '@gts/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Clock, type EngineHooks, RoomEngine } from '../src/engine.ts';
import type { EngineState, FinalResult, GameStore, PlayerRecord, PoolSong, RoomRecord, SavedAnswer } from '../src/types.ts';

// ---- a clock we move by hand ------------------------------------------------------------------

class FakeClock implements Clock {
  t = 1_000_000;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private nextId = 1;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = this.nextId++;
    this.timers.push({ at: this.t + ms, fn, id });
    return id;
  };
  clearTimeout = (id: unknown) => {
    this.timers = this.timers.filter((t) => t.id !== id);
  };
  /** Move time forward, firing timers in order and letting the engine settle after each. */
  async advance(ms: number, engine: RoomEngine) {
    const end = this.t + ms;
    for (;;) {
      await engine.idle();
      const due = this.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.t = due.at;
      due.fn();
    }
    this.t = end;
    await engine.idle();
  }
}

// ---- an in-memory database --------------------------------------------------------------------

const HOST = 'user-host';
const ANA = 'user-ana';
const BEN = 'user-ben';

const songs: PoolSong[] = Array.from({ length: 12 }, (_, i) => ({
  id: `song-${i}`,
  title: `Song Number ${['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'][i]}`,
  artist: `Artist ${i}`,
  aliases: [],
  audio: { provider: 'itunes', trackId: String(1000 + i), storefront: 'US', previewUrl: null },
}));

class MemoryStore implements GameStore {
  room: RoomRecord;
  players: PlayerRecord[];
  snapshot: EngineState | null = null;
  rounds: { number: number; songId: string; answers: SavedAnswer[] }[] = [];
  finished: FinalResult[] | null = null;
  abandoned = false;
  reset = 0;

  constructor(settings: Partial<RoomSettings> = {}) {
    this.room = {
      id: 'room-1',
      code: 'ABCDE',
      phase: 'lobby',
      hostUserId: HOST,
      settings: { ...DEFAULT_ROOM_SETTINGS, rounds: 3, roundSec: 20, snippetSec: 15, ...settings },
      playlistId: 'pl-1',
      playlistTitle: 'Test',
    };
    this.players = [
      { id: 'p-host', userId: HOST, name: 'Host', avatarColor: 0, isReady: true, isGuest: false },
      { id: 'p-ana', userId: ANA, name: 'Ana', avatarColor: 1, isReady: true, isGuest: false },
      { id: 'p-ben', userId: BEN, name: 'Ben', avatarColor: 2, isReady: true, isGuest: true },
    ];
  }
  async loadRoom(code: string) {
    return this.room.code === code && this.room.phase !== 'closed' ? { ...this.room } : null;
  }
  async loadPlayers() {
    return this.players.map((p) => ({ ...p }));
  }
  async loadSongPool() {
    return songs;
  }
  async resolveAudio(list: PoolSong[]) {
    return new Map(list.map((s) => [s.id, { url: `https://audio.example/${s.audio!.trackId}.m4a`, artworkUrl: null }]));
  }
  async beginGame() {
    this.room.phase = 'playing';
    return 'game-1';
  }
  async saveRound(_g: string, round: { songId: string }, number: number, _s: number, _e: number, answers: SavedAnswer[]) {
    this.rounds.push({ number, songId: round.songId, answers });
  }
  async finishGame(_g: string, _r: string, results: FinalResult[]) {
    this.finished = results;
    this.room.phase = 'finished';
  }
  async abandonGame() {
    this.abandoned = true;
  }
  async resetRoom() {
    this.reset += 1;
    this.room.phase = 'lobby';
  }
  async saveSnapshot(_r: string, state: EngineState | null) {
    this.snapshot = state ? structuredClone(state) : null;
  }
  async loadSnapshot() {
    return this.snapshot;
  }
  async listSnapshots() {
    return this.snapshot ? [this.snapshot] : [];
  }
}

// ---- helpers ----------------------------------------------------------------------------------

let clock: FakeClock;
let store: MemoryStore;
let gone: { reason: string; userIds: string[] | null }[];
let hooks: EngineHooks;

function makeEngine(s = store) {
  return RoomEngine.forRoom(s.room, { store: s, clock, hooks, rng: seededRandom(7), log: () => {} });
}

async function connectAll(engine: RoomEngine, users = [HOST, ANA, BEN]) {
  for (const u of users) await engine.join(u);
}

/** Answer correctly (choice mode) as `user`, `afterMs` into the clip. */
function correctChoice(engine: RoomEngine) {
  return engine.state.rounds[engine.state.roundIndex]!.correctIndex!;
}

beforeEach(() => {
  clock = new FakeClock();
  store = new MemoryStore();
  gone = [];
  hooks = { onChange: () => {}, onGone: (_e, reason, userIds) => gone.push({ reason, userIds }) };
});

describe('starting a game', () => {
  it('only lets the host start', async () => {
    const engine = makeEngine();
    await connectAll(engine);
    await expect(engine.start(ANA)).rejects.toMatchObject({ code: 'not_host' });
    expect(engine.state.phase).toBe('lobby');
  });

  it('waits until everyone is ready, naming who', async () => {
    store.players[1]!.isReady = false;
    const engine = makeEngine();
    await connectAll(engine);
    await expect(engine.start(HOST)).rejects.toMatchObject({ code: 'not_ready', message: expect.stringContaining('Ana') });
  });

  it('refuses people who are not members of the room', async () => {
    const engine = makeEngine();
    await expect(engine.join('stranger')).rejects.toMatchObject({ code: 'not_member' });
  });

  it('prepares the rounds with a lead-in and keeps the answer out of every view', async () => {
    const engine = makeEngine();
    await connectAll(engine);
    await engine.start(HOST);
    const s = engine.state;
    expect(s.phase).toBe('question');
    expect(s.rounds).toHaveLength(3);
    expect(new Set(s.rounds.map((r) => r.songId)).size).toBe(3);
    expect(s.startsAt).toBe(clock.t + FIRST_ROUND_LEAD_IN_MS);
    for (const r of s.rounds) {
      expect(r.options).toHaveLength(4);
      expect(r.offsetSec).toBeGreaterThanOrEqual(0);
      expect(r.offsetSec + 15).toBeLessThanOrEqual(30);
    }
    const view = engine.viewFor(ANA);
    expect(view.question?.options).toHaveLength(4);
    expect(view.reveal).toBeNull();
    const text = JSON.stringify(view);
    expect(text).not.toContain('correctIndex');
    expect(text).not.toContain(s.rounds[0]!.songId);
    expect(store.room.phase).toBe('playing');
  });
});

describe('a round', () => {
  let engine: RoomEngine;
  beforeEach(async () => {
    engine = makeEngine();
    await connectAll(engine);
    await engine.start(HOST);
  });

  it('rejects answers before the clip starts, twice, or for another round', async () => {
    const right = correctChoice(engine);
    await expect(engine.answer(ANA, { round: 1, choice: right })).rejects.toMatchObject({ code: 'wrong_phase' });
    await clock.advance(FIRST_ROUND_LEAD_IN_MS + 1_000, engine);
    await expect(engine.answer(ANA, { round: 2, choice: right })).rejects.toMatchObject({ code: 'late' });
    await expect(engine.answer(ANA, { round: 1, choice: 9 })).rejects.toMatchObject({ code: 'bad_request' });
    await engine.answer(ANA, { round: 1, choice: right });
    await expect(engine.answer(ANA, { round: 1, choice: right })).rejects.toMatchObject({ code: 'already_answered' });
  });

  it('scores on the server: fast right answers earn more, and nothing shows until the reveal', async () => {
    const right = correctChoice(engine);
    await clock.advance(FIRST_ROUND_LEAD_IN_MS + 1_000, engine);
    await engine.answer(ANA, { round: 1, choice: right }); // 1 s in: top speed bonus
    await clock.advance(9_000, engine);
    await engine.answer(BEN, { round: 1, choice: right }); // 10 s of 20: smaller bonus

    const during = engine.viewFor(ANA);
    expect(during.phase).toBe('question');
    expect(during.players.find((p) => p.userId === ANA)).toMatchObject({ answered: true, score: 0 });
    expect(during.you.result).toBeNull();

    await engine.answer(HOST, { round: 1, choice: (right + 1) % 4 }); // everyone answered: the round ends now
    const reveal = engine.viewFor(ANA);
    expect(reveal.phase).toBe('reveal');
    expect(reveal.reveal?.correctIndex).toBe(right);
    const score = (u: string) => reveal.players.find((p) => p.userId === u)!.score;
    expect(score(ANA)).toBe(200);
    expect(score(BEN)).toBe(175);
    expect(score(HOST)).toBe(0);
    expect(reveal.you.result).toEqual({ correct: true, points: 200 });
    // Everyone sees who picked what once the answer is out, and not a moment before.
    expect(during.players.every((p) => p.pick === undefined)).toBe(true);
    const pick = (u: string) => reveal.players.find((p) => p.userId === u)!.pick;
    expect(pick(ANA)).toEqual({ choice: right });
    expect(pick(BEN)).toEqual({ choice: right });
    expect(pick(HOST)).toEqual({ choice: (right + 1) % 4 });
    expect(store.rounds[0]?.answers).toHaveLength(3);
  });

  it('ends the round at the deadline and moves on after the reveal', async () => {
    await clock.advance(FIRST_ROUND_LEAD_IN_MS + 20_000, engine);
    expect(engine.state.phase).toBe('reveal');
    await expect(engine.answer(ANA, { round: 1, choice: 0 })).rejects.toMatchObject({ code: 'late' });
    expect(engine.viewFor(ANA).players.every((p) => p.pick === null)).toBe(true); // nobody answered
    await clock.advance(REVEAL_MS, engine);
    expect(engine.state.phase).toBe('question');
    expect(engine.viewFor(ANA).players.every((p) => p.pick === undefined)).toBe(true); // hidden again
    expect(engine.state.roundIndex).toBe(1);
    expect(engine.state.startsAt).toBe(clock.t + ROUND_LEAD_IN_MS);
  });

  it('does not wait for players who disconnected', async () => {
    await clock.advance(FIRST_ROUND_LEAD_IN_MS + 500, engine);
    engine.leave(BEN);
    await engine.answer(HOST, { round: 1, choice: 0 });
    await engine.answer(ANA, { round: 1, choice: 0 });
    expect(engine.state.phase).toBe('reveal');
  });

  it('builds streaks and finishes with ranked results', async () => {
    for (let round = 1; round <= 3; round++) {
      await clock.advance(engine.state.startsAt - clock.t + 2_000, engine);
      const right = correctChoice(engine);
      await engine.answer(ANA, { round, choice: right });
      await engine.answer(BEN, { round, choice: round === 2 ? (right + 1) % 4 : right });
      await engine.answer(HOST, { round, choice: (right + 1) % 4 });
      await clock.advance(REVEAL_MS, engine);
    }
    expect(engine.state.phase).toBe('final');
    const results = store.finished!;
    expect(results.map((r) => r.name)).toEqual(['Ana', 'Ben', 'Host']);
    expect(results[0]).toMatchObject({ rank: 1, won: true, correct: 3, answers: 3, bestStreak: 3 });
    // Ana: 200, then 2 in a row ×1.1 = 220, then 3 in a row ×1.2 = 240.
    expect(results[0]!.score).toBe(660);
    expect(results[2]).toMatchObject({ score: 0, won: false });
    expect(store.room.phase).toBe('finished');
    expect(engine.viewFor(BEN).standings).toHaveLength(3);
  });
});

describe('typed answers', () => {
  it('accepts small typos and checks on the server only', async () => {
    store = new MemoryStore({ answerFormat: 'typed' });
    const engine = makeEngine();
    await connectAll(engine);
    await engine.start(HOST);
    await clock.advance(FIRST_ROUND_LEAD_IN_MS + 1_000, engine);
    const title = engine.state.rounds[0]!.title; // "Song Number …"
    expect(engine.viewFor(ANA).question?.options).toBeUndefined();
    await engine.answer(ANA, { round: 1, guess: title.toLowerCase().replace('number', 'numbr') });
    await engine.answer(BEN, { round: 1, guess: 'Something else entirely' });
    await expect(engine.answer(HOST, { round: 1, guess: '   ' })).rejects.toMatchObject({ code: 'bad_request' });
    await engine.answer(HOST, { round: 1, guess: title });
    const players = engine.viewFor(ANA).players;
    expect(players.find((p) => p.userId === ANA)!.lastRound?.correct).toBe(true);
    expect(players.find((p) => p.userId === BEN)!.lastRound?.correct).toBe(false);
    expect(players.find((p) => p.userId === HOST)!.lastRound?.correct).toBe(true);
    expect(players.find((p) => p.userId === BEN)!.pick).toEqual({ guess: 'Something else entirely' });
  });
});

describe('membership changes mid-game', () => {
  it('seats a newcomer for the next round and drops players who left', async () => {
    const engine = makeEngine();
    await connectAll(engine, [HOST, ANA]);
    await engine.start(HOST);
    store.players.push({ id: 'p-cy', userId: 'user-cy', name: 'Cy', avatarColor: 3, isReady: false, isGuest: true });
    await engine.join('user-cy');
    expect(engine.viewFor('user-cy').you.playerId).toBe('p-cy');

    store.players = store.players.filter((p) => p.userId !== BEN);
    await clock.advance(FIRST_ROUND_LEAD_IN_MS + 20_000 + REVEAL_MS, engine);
    expect(gone).toContainEqual({ reason: 'removed', userIds: [BEN] });
    const ben = engine.state.players.find((p) => p.userId === BEN)!;
    expect(ben.active).toBe(false);
    await expect(engine.answer(BEN, { round: 2, choice: 0 })).rejects.toMatchObject({ code: 'not_member' });
  });

  it('stops the game when the room closes', async () => {
    const engine = makeEngine();
    await connectAll(engine);
    await engine.start(HOST);
    store.room.phase = 'closed';
    await clock.advance(FIRST_ROUND_LEAD_IN_MS + 20_000 + REVEAL_MS, engine);
    expect(engine.isClosed).toBe(true);
    expect(store.abandoned).toBe(true);
    expect(gone).toContainEqual({ reason: 'room_closed', userIds: null });
  });
});

describe('recovery', () => {
  it('restores a game mid-round from its snapshot, keeping answers and deadlines', async () => {
    const engine = makeEngine();
    await connectAll(engine);
    await engine.start(HOST);
    await clock.advance(FIRST_ROUND_LEAD_IN_MS + 2_000, engine);
    await engine.answer(ANA, { round: 1, choice: correctChoice(engine) });
    const endsAt = engine.state.endsAt;

    // The process dies; a new one loads the snapshot.
    const restored = RoomEngine.restore(store.snapshot!, { store, clock, hooks, log: () => {} });
    await restored.idle();
    expect(restored.state.phase).toBe('question');
    expect(restored.state.endsAt).toBe(endsAt);
    expect(Object.keys(restored.state.answers)).toEqual(['p-ana']);
    await restored.join(ANA);
    expect(restored.viewFor(ANA).you.answer).not.toBeNull();

    await clock.advance(endsAt - clock.t, restored);
    expect(restored.state.phase).toBe('reveal');
    expect(restored.state.players.find((p) => p.userId === ANA)!.score).toBeGreaterThan(0);
  });

  it('ends a round that expired while the server was down', async () => {
    const engine = makeEngine();
    await connectAll(engine);
    await engine.start(HOST);
    const snapshot = structuredClone(store.snapshot!);
    clock.t += 60_000;
    const restored = RoomEngine.restore(snapshot, { store, clock, hooks, log: () => {} });
    await restored.idle();
    expect(restored.state.phase).toBe('reveal');
  });
});

describe('playing again', () => {
  it('returns to the lobby with fresh scores', async () => {
    store = new MemoryStore({ rounds: 3 });
    const engine = makeEngine();
    await connectAll(engine);
    await engine.start(HOST);
    for (let i = 0; i < 3; i++) await clock.advance(30_000 + REVEAL_MS, engine);
    expect(engine.state.phase).toBe('final');
    await expect(engine.playAgain(ANA)).rejects.toMatchObject({ code: 'not_host' });
    await engine.playAgain(HOST);
    expect(engine.state.phase).toBe('lobby');
    expect(store.reset).toBe(1);
    expect(store.snapshot).toBeNull();
    expect(engine.state.players.every((p) => p.score === 0)).toBe(true);
  });
});
