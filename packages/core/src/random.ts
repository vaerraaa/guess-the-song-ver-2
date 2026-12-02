// Randomness helpers. Every function takes an injectable rng so tests are deterministic.

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** Deterministic PRNG (mulberry32) for reproducible tests. */
export function seededRandom(seed: number): Rng {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Letters that can't be confused with each other or with digits (no I, O). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 5;
export const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** A random room code. Pass a crypto-backed `randomInt` on the server. */
export function roomCode(randomInt: (max: number) => number = (max) => Math.floor(Math.random() * max)): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return code;
}

/** Normalise user input ("abcde", " ab-cde ", or a full invite link) to a room code, or null. */
export function parseRoomCode(input: string): string | null {
  const raw = String(input ?? '').trim();
  const fromLink = raw.match(/\/(?:room|join)\/([A-Za-z]{5})\b/)?.[1];
  const code = (fromLink ?? raw).toUpperCase().replace(/[^A-Z]/g, '');
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}
