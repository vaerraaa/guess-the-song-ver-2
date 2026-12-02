import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_SETTINGS,
  ROOM_CODE_PATTERN,
  basicNormalize,
  buildQuestion,
  checkTitleGuess,
  cleanText,
  coreTitle,
  createSongDeck,
  editDistance,
  normalizeRoomSettings,
  parseRoomCode,
  parseTrackList,
  primaryArtist,
  roomCode,
  scoreAnswer,
  seededRandom,
  songKey,
  speedBonus,
  splitArtists,
  streakMultiplier,
  type GameSong,
} from '../src/index.ts';

describe('scoring', () => {
  it('awards speed tiers by the fraction of time used', () => {
    expect(speedBonus(1000, 10)).toBe(100);
    expect(speedBonus(4000, 10)).toBe(75);
    expect(speedBonus(7000, 10)).toBe(50);
    expect(speedBonus(10000, 10)).toBe(25);
    expect(speedBonus(12000, 10)).toBe(0);
  });

  it('applies streak multipliers from the highest rule reached', () => {
    expect(streakMultiplier(1)).toBe(1);
    expect(streakMultiplier(2)).toBe(1.1);
    expect(streakMultiplier(3)).toBe(1.2);
    expect(streakMultiplier(9)).toBe(1.5);
  });

  it('scores wrong answers as zero and right ones with a breakdown', () => {
    expect(scoreAnswer({ correct: false, elapsedMs: 0, timeLimitSec: 10, streak: 0 }).points).toBe(0);
    expect(scoreAnswer({ correct: true, elapsedMs: 1000, timeLimitSec: 10, streak: 2 })).toEqual({ base: 100, bonus: 100, multiplier: 1.1, points: 220 });
  });

  it('can turn off the speed bonus and streaks, and override base points', () => {
    expect(scoreAnswer({ correct: true, elapsedMs: 0, timeLimitSec: 10, streak: 5, speedBonusMultiplier: 0, useStreaks: false }).points).toBe(100);
    expect(scoreAnswer({ correct: true, elapsedMs: 0, timeLimitSec: 10, streak: 1, speedBonusMultiplier: 0, basePoints: 200 }).points).toBe(200);
  });
});

describe('normalisation', () => {
  it('strips case, accents, punctuation and spacing', () => {
    expect(basicNormalize('  Déjà   Vu!! ')).toBe('deja vu');
    expect(basicNormalize("Don't Stop Me Now")).toBe('dont stop me now');
    expect(basicNormalize('Rock & Roll')).toBe('rock and roll');
  });

  it('reduces titles to their core', () => {
    expect(coreTitle('Blinding Lights (feat. Someone)')).toBe('blinding lights');
    expect(coreTitle('Bohemian Rhapsody - Remastered 2011')).toBe('bohemian rhapsody');
    expect(coreTitle('Levitating [Remix]')).toBe('levitating');
    expect(coreTitle('Tum Hi Ho (From "Aashiqui 2")')).toBe('tum hi ho');
    expect(coreTitle('Stay - Radio Edit')).toBe('stay');
    expect(coreTitle('Old Town Road ft. Billy Ray Cyrus')).toBe('old town road');
    expect(coreTitle('Fix You - Live')).toBe('fix you');
    // A dash that isn't a version tag is part of the title.
    expect(coreTitle('Thriller - Part 2')).toBe('thriller part 2');
    // A title that is only brackets keeps its text.
    expect(coreTitle('(I Can’t Get No) Satisfaction')).toBe('satisfaction');
  });

  it('splits artists on features and joiners', () => {
    expect(splitArtists('Calvin Harris feat. Dua Lipa & Rihanna, Drake x Future')).toEqual(['calvin harris', 'dua lipa', 'rihanna', 'drake', 'future']);
    expect(primaryArtist('Shankar–Ehsaan–Loy')).toBe('shankar ehsaan loy');
    expect(songKey('Blinding Lights - Remastered', 'The Weeknd feat. X')).toBe('blinding lights|the weeknd');
  });

  it('computes edit distance with transpositions', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('abcd', 'abdc')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
  });
});

describe('typed answer checking', () => {
  const accept: [string, string, string[]?][] = [
    ['blinding lights', 'Blinding Lights'],
    ['BLINDING LIGHTS!!', 'Blinding Lights'],
    ['blinding lihgts', 'Blinding Lights'],
    ['blindinglights', 'Blinding Lights'],
    ['bohemian rhapsody', 'Bohemian Rhapsody - Remastered 2011'],
    ['dont stop me now', "Don't Stop Me Now"],
    ['deja vu', 'déjà vu'],
    ['old town road', 'Old Town Road (feat. Billy Ray Cyrus) - Remix'],
    ['tum hi ho', 'Tum Hi Ho (From "Aashiqui 2")'],
    ['the scientist', 'The Scientist'],
    ['scientist', 'The Scientist'],
    ['satisfaction', "(I Can't Get No) Satisfaction"],
    ['i cant get no satisfaction', "(I Can't Get No) Satisfaction"],
    ['hello', 'Someone Like You', ['Hello']],
  ];
  it.each(accept)('accepts %j for %j', (guess, title, aliases) => {
    expect(checkTitleGuess(guess, title, aliases).correct).toBe(true);
  });

  const reject: [string, string][] = [
    ['', 'Blinding Lights'],
    ['lights', 'Blinding Lights'],
    ['the weeknd', 'Blinding Lights'],
    ['stay', 'Sway'], // short titles get no typo allowance
    ['bad', 'Mad'],
    ['shape of me', 'Shape of You'],
  ];
  it.each(reject)('rejects %j for %j', (guess, title) => {
    expect(checkTitleGuess(guess, title).correct).toBe(false);
  });

  it('reports how close a wrong guess was', () => {
    const { correct, closeness } = checkTitleGuess('blinding night', 'Blinding Lights');
    expect(correct).toBe(false);
    expect(closeness).toBeGreaterThan(0.6);
  });
});

describe('questions and deck', () => {
  const songs: GameSong[] = Array.from({ length: 12 }, (_, i) => ({
    id: `s${i}`,
    title: `Song ${i}`,
    artist: `Artist ${i % 3}`,
    genre: i % 2 ? 'Pop' : 'Rock',
    releaseYear: 2000 + i,
  }));

  it('builds four distinct options including the answer', () => {
    const rng = seededRandom(7);
    const q = buildQuestion(songs[0] as GameSong, songs, { rng });
    expect(q.options).toHaveLength(4);
    expect(new Set(q.options.map((s) => s.id)).size).toBe(4);
    expect(q.options[q.correctIndex]?.id).toBe('s0');
  });

  it('never offers two options with the same core title', () => {
    const dupes: GameSong[] = [
      { id: 'a', title: 'Stay', artist: 'X' },
      { id: 'b', title: 'Stay (Remix)', artist: 'Y' },
      { id: 'c', title: 'STAY', artist: 'Z' },
      ...songs.slice(0, 5),
    ];
    const q = buildQuestion(dupes[0] as GameSong, dupes, { rng: seededRandom(1) });
    expect(q.options.filter((s) => coreTitle(s.title) === 'stay')).toHaveLength(1);
  });

  it('refuses when there are too few distinct songs', () => {
    expect(() => buildQuestion(songs[0] as GameSong, songs.slice(0, 3))).toThrow();
  });

  it('deals every song once before repeating', () => {
    const deck = createSongDeck(songs, seededRandom(3));
    const first = Array.from({ length: songs.length }, () => deck.next().id);
    expect(new Set(first).size).toBe(songs.length);
    const lastSix = new Set(first.slice(-6));
    const next = deck.next().id;
    expect(lastSix.has(next)).toBe(false);
  });
});

describe('rooms', () => {
  it('makes and parses room codes', () => {
    const code = roomCode();
    expect(code).toMatch(ROOM_CODE_PATTERN);
    expect(parseRoomCode(code.toLowerCase())).toBe(code);
    expect(parseRoomCode(' ab-cde ')).toBe('ABCDE');
    expect(parseRoomCode('https://example.com/room/qwxyz')).toBe('QWXYZ');
    expect(parseRoomCode('ABCD')).toBeNull();
    expect(parseRoomCode('ABCIO')).toBeNull(); // I and O are never used
  });

  it('normalises untrusted settings into safe values', () => {
    expect(normalizeRoomSettings(undefined)).toEqual(DEFAULT_ROOM_SETTINGS);
    const s = normalizeRoomSettings({
      mode: 'race', // not available yet
      answerFormat: 'typed',
      rounds: 999,
      snippetSec: 7, // not an allowed length
      roundSec: 2,
      speedBonus: 'yes',
      lives: -4,
      racePoints: { first: 100, later: 500 },
      teams: { count: 9, assignment: 'chaos' },
      score: 1_000_000,
    });
    expect(s.mode).toBe('classic');
    expect(s.answerFormat).toBe('typed');
    expect(s.rounds).toBe(30);
    expect(s.snippetSec).toBe(15);
    expect(s.roundSec).toBe(15); // never shorter than the snippet
    expect(s.speedBonus).toBe(true);
    expect(s.lives).toBe(1);
    expect(s.racePoints).toEqual({ first: 100, later: 100 });
    expect(s.teams).toEqual({ count: 4, assignment: 'auto' });
    expect('score' in s).toBe(false);
  });
});

describe('track lists and text', () => {
  it('parses common pasted formats', () => {
    const items = parseTrackList('1. Blinding Lights - The Weeknd\n\n• Levitating by Dua Lipa\nQueen\tBohemian Rhapsody\nJust A Title');
    expect(items).toEqual([
      { line: 'Blinding Lights - The Weeknd', title: 'Blinding Lights', artist: 'The Weeknd', swappable: true },
      { line: 'Levitating by Dua Lipa', title: 'Levitating', artist: 'Dua Lipa', swappable: false },
      { line: 'Queen\tBohemian Rhapsody', title: 'Queen', artist: 'Bohemian Rhapsody', swappable: true },
      { line: 'Just A Title', title: 'Just A Title', artist: '', swappable: false },
    ]);
  });

  it('cleans untrusted text', () => {
    expect(cleanText('  a\u0000b \n\n c  ', 10)).toBe('a b c');
    expect(cleanText('x'.repeat(50), 5)).toBe('xxxxx');
    expect(cleanText(undefined, 5)).toBe('');
  });
});
