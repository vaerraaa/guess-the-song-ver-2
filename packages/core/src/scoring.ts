// Points for a single answer. Shared by every mode that awards points.
//   points = round((base + speedBonus × speedBonusMultiplier) × streakMultiplier)

export interface ScoringConfig {
  basePoints: number;
  /** Bonus by fraction of the time limit used (0–1). The first tier whose `upTo` fits wins. */
  speedTiers: { upTo: number; bonus: number }[];
  /** Checked in order; the first rule whose `minStreak` is reached applies. */
  streakMultipliers: { minStreak: number; multiplier: number }[];
}

export const DEFAULT_SCORING: ScoringConfig = {
  basePoints: 100,
  speedTiers: [
    { upTo: 0.2, bonus: 100 },
    { upTo: 0.5, bonus: 75 },
    { upTo: 0.8, bonus: 50 },
    { upTo: 1.0, bonus: 25 },
  ],
  streakMultipliers: [
    { minStreak: 4, multiplier: 1.5 },
    { minStreak: 3, multiplier: 1.2 },
    { minStreak: 2, multiplier: 1.1 },
  ],
};

export interface ScoreBreakdown {
  base: number;
  bonus: number;
  multiplier: number;
  points: number;
}

export function speedBonus(elapsedMs: number, timeLimitSec: number, config: ScoringConfig = DEFAULT_SCORING): number {
  const fraction = Math.max(0, elapsedMs) / (timeLimitSec * 1000);
  return config.speedTiers.find((t) => fraction <= t.upTo)?.bonus ?? 0;
}

/** `streak` already includes the current answer. */
export function streakMultiplier(streak: number, config: ScoringConfig = DEFAULT_SCORING): number {
  return config.streakMultipliers.find((r) => streak >= r.minStreak)?.multiplier ?? 1;
}

export interface ScoreInput {
  correct: boolean;
  elapsedMs: number;
  timeLimitSec: number;
  streak: number;
  /** Scales the speed bonus; 0 turns it off. */
  speedBonusMultiplier?: number;
  /** Set false to ignore streaks. */
  useStreaks?: boolean;
  /** Overrides the base points (e.g. Race mode's first/later points). */
  basePoints?: number;
}

export function scoreAnswer(input: ScoreInput, config: ScoringConfig = DEFAULT_SCORING): ScoreBreakdown {
  if (!input.correct) return { base: 0, bonus: 0, multiplier: 1, points: 0 };
  const base = input.basePoints ?? config.basePoints;
  const bonus = Math.round(speedBonus(input.elapsedMs, input.timeLimitSec, config) * (input.speedBonusMultiplier ?? 1));
  const multiplier = input.useStreaks === false ? 1 : streakMultiplier(input.streak, config);
  return { base, bonus, multiplier, points: Math.round((base + bonus) * multiplier) };
}
