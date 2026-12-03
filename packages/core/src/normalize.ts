// Text normalisation and similarity for song titles and artists. Plain string algorithms, no AI.
// Used to check typed answers, to reuse song records, and (Phase 5) to score audio-match candidates.

const COMBINING_MARKS = /[̀-ͯ]/g;

/** Version / edition tags that don't change which song it is. */
const VERSION_TAG =
  /\b(feat|ft|featuring|with|remaster(ed)?|radio edit|single version|album version|edit|mono|stereo|explicit|clean|original mix|from|deluxe|bonus track|version)\b/;

/** Tags that make a recording a *different* version for matching purposes. */
export const ALTERNATE_VERSION =
  /\b(remix|live|karaoke|instrumental|cover|sped up|slowed|acoustic|unplugged|reprise|mashup|tribute|made famous|8d|lo ?fi|demo|mixed)\b/;

/** Lowercase, strip accents and punctuation, collapse whitespace. "&" becomes "and". */
export function basicNormalize(text: string): string {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The core of a title: drops bracketed parts like "(feat. X)", "[Remastered]", "(From "Movie")"
 * and dash suffixes like " - Remastered 2011" or " - Radio Edit". "Song - Part 2" is kept.
 */
export function coreTitle(title: string): string {
  let t = String(title ?? '');
  t = t.replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ');
  t = t.replace(/\s+[-–—]\s+(.*)$/, (whole, rest: string) => {
    const lower = rest.toLowerCase();
    return VERSION_TAG.test(lower) || ALTERNATE_VERSION.test(lower) || /\b(19|20)\d\d\b/.test(lower) ? '' : whole;
  });
  t = t.replace(/\s+(feat\.?|ft\.?|featuring)\s+.*$/i, '');
  return basicNormalize(t) || basicNormalize(title);
}

/** Split "A feat. B & C, D x E" into ["a", "b", "c", "d", "e"]. */
export function splitArtists(artist: string): string[] {
  return String(artist ?? '')
    .split(/\s*(?:,|;|\/|&|\+|\band\b|\bx\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\bvs\.?)\s*/i)
    .map(basicNormalize)
    .filter(Boolean);
}

export function primaryArtist(artist: string): string {
  return splitArtists(artist)[0] ?? '';
}

/** Stable key used to reuse one song record across playlists: core title + main artist. */
export function songKey(title: string, artist: string): string {
  return `${coreTitle(title)}|${primaryArtist(artist)}`;
}

/** Optimal string alignment distance (Damerau-Levenshtein with adjacent transpositions). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const cols = b.length + 1;
  const d = new Array<number>((a.length + 1) * cols).fill(0);
  const at = (i: number, j: number) => d[i * cols + j] as number;
  for (let i = 0; i <= a.length; i++) d[i * cols] = i;
  for (let j = 0; j <= b.length; j++) d[j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, at(i - 2, j - 2) + 1);
      d[i * cols + j] = v;
    }
  }
  return at(a.length, b.length);
}

/** 0–1, where 1 means identical. */
export function similarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 1 : 1 - editDistance(a, b) / longest;
}

export interface AnswerCheck {
  correct: boolean;
  /** How close the best reading of the guess was (0–1). */
  closeness: number;
}

/**
 * Typos allowed for a title of this many letters (spaces ignored): none for short titles, where
 * one letter often makes a different word ("stay" / "sway"), then 1, 2 and 3 for long titles.
 */
export function allowedTypos(letters: number): number {
  if (letters <= 4) return 0;
  if (letters <= 14) return 1;
  if (letters <= 24) return 2;
  return 3;
}

/**
 * Is a typed guess the song's title? Tolerates case, punctuation, accents, spacing,
 * feature/version tags, a leading "the", and small typos. Aliases are alternate titles.
 */
export function checkTitleGuess(guess: string, title: string, aliases: readonly string[] = []): AnswerCheck {
  const g = coreTitle(guess).replace(/^the /, '').replace(/ /g, '');
  if (!g) return { correct: false, closeness: 0 };
  let best = 0;
  for (const candidate of [title, ...aliases]) {
    for (const reading of new Set([coreTitle(candidate), basicNormalize(candidate)])) {
      const target = reading.replace(/^the /, '').replace(/ /g, '');
      if (!target) continue;
      if (g === target) return { correct: true, closeness: 1 };
      const closeness = similarity(g, target);
      best = Math.max(best, closeness);
      if (editDistance(g, target) <= allowedTypos(target.length)) return { correct: true, closeness };
    }
  }
  return { correct: false, closeness: best };
}
