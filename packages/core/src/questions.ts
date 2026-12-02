// Multiple-choice questions and the no-repeat song deck. Ported from the v1 engine.
import { type Rng, shuffle } from './random.ts';
import type { GameSong } from './types.ts';
import { coreTitle } from './normalize.ts';

export const ANSWER_OPTION_COUNT = 4;

/** Higher = more alike. Used to pick convincing wrong answers. */
export function songAffinity(a: GameSong, b: GameSong): number {
  let score = 0;
  if (a.genre && a.genre === b.genre) score += 3;
  if (a.releaseYear && b.releaseYear) {
    const gap = Math.abs(a.releaseYear - b.releaseYear);
    if (gap <= 3) score += 2;
    else if (gap <= 8) score += 1;
  }
  if (a.artist === b.artist) score -= 1; // same artist is a giveaway in reverse: keep some variety
  return score;
}

export interface DistractorOptions {
  count?: number;
  /** 0 = random wrong answers, 1 = the most similar songs. */
  similarityWeight?: number;
  rng?: Rng;
  /** Used when `candidates` doesn't have enough distinct titles. */
  fallback?: readonly GameSong[];
}

export function pickDistractors(correct: GameSong, candidates: readonly GameSong[], options: DistractorOptions = {}): GameSong[] {
  const { count = ANSWER_OPTION_COUNT - 1, similarityWeight = 0.5, rng = Math.random, fallback = [] } = options;
  const seenTitles = new Set([coreTitle(correct.title)]);
  const chosen: GameSong[] = [];
  const consider = (list: readonly GameSong[]) => {
    const ranked = shuffle(
      list.filter((s) => s.id !== correct.id),
      rng,
    )
      .map((song) => ({ song, rank: songAffinity(correct, song) * similarityWeight + rng() * 6 * (1 - similarityWeight) }))
      .sort((a, b) => b.rank - a.rank);
    for (const { song } of ranked) {
      if (chosen.length >= count) return;
      const key = coreTitle(song.title);
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);
      chosen.push(song);
    }
  };
  consider(candidates);
  if (chosen.length < count) consider(fallback);
  return chosen;
}

export interface Question {
  song: GameSong;
  options: GameSong[];
  correctIndex: number;
}

export function buildQuestion(correct: GameSong, candidates: readonly GameSong[], options: DistractorOptions = {}): Question {
  const distractors = pickDistractors(correct, candidates, options);
  if (distractors.length < ANSWER_OPTION_COUNT - 1) throw new Error('Not enough different songs to build answer choices.');
  const all = shuffle([correct, ...distractors], options.rng);
  return { song: correct, options: all, correctIndex: all.findIndex((s) => s.id === correct.id) };
}

export interface SongDeck {
  next(): GameSong;
  readonly remaining: number;
}

/** Deals songs without repeats. When it runs out it reshuffles, keeping recent songs out. */
export function createSongDeck(pool: readonly GameSong[], rng: Rng = Math.random): SongDeck {
  if (pool.length === 0) throw new Error('A song deck needs at least one song.');
  let queue = shuffle(pool, rng);
  const recent: GameSong[] = [];
  const recentLimit = Math.min(Math.floor(pool.length / 2), 20);
  return {
    next() {
      if (queue.length === 0) {
        const recentIds = new Set(recent.map((s) => s.id));
        queue = shuffle(
          pool.filter((s) => !recentIds.has(s.id)),
          rng,
        );
      }
      const song = queue.shift() as GameSong;
      recent.push(song);
      if (recent.length > recentLimit) recent.shift();
      return song;
    },
    get remaining() {
      return queue.length;
    },
  };
}
