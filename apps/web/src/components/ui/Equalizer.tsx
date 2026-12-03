import type { CSSProperties } from 'react';

export type EqualizerMode = 'on' | 'off' | 'idle' | 'wave' | 'shape';

/** Pseudo-random but fixed per bar, so server and browser draw the same bars. */
function rand(i: number, n: number): number {
  return Math.abs(Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1;
}

/**
 * The site's signature: a row of bars. `on` dances (music is playing), `idle` breathes (waiting for
 * the next clip), `off` rests low, and `wave` sways slowly as decoration. All motion is CSS (see
 * .eq in globals.css), so it costs nothing on the main thread and stops for reduced motion.
 */
export function Equalizer({
  mode,
  bars = 7,
  height = '4rem',
  barWidth = '0.4rem',
  gap = '0.3rem',
  bottom = false,
  className = '',
  color,
  seed = 0,
}: {
  mode: EqualizerMode;
  bars?: number;
  height?: string;
  barWidth?: string;
  gap?: string;
  /** Bars grow from the bottom instead of the middle. */
  bottom?: boolean;
  className?: string;
  color?: string;
  /** Varies the bar pattern (for example per playlist). */
  seed?: number;
}) {
  return (
    <div
      aria-hidden
      className={`eq eq-${mode} ${bottom ? 'eq-bottom' : ''} ${className}`}
      style={{ '--h': height, '--w': barWidth, '--gap': gap, ...(color ? { '--c': color } : null) } as CSSProperties}
    >
      {Array.from({ length: bars }, (_, n) => {
        const i = n + seed * 31;
        // A soft hump across the row, so the waveform looks like a sound, not noise.
        const envelope = Math.sin((Math.PI * (n + 0.5)) / bars);
        const style = {
          '--i': n,
          '--t': `${Math.round(520 + rand(i, 1) * 560)}ms`,
          '--d': `${-Math.round(rand(i, 2) * 1200)}ms`,
          '--peak': (0.5 + rand(i, 3) * 0.5).toFixed(2),
          '--rest':
            mode === 'wave' || mode === 'idle'
              ? (0.18 + envelope * (0.45 + rand(i, 4) * 0.4)).toFixed(2)
              : mode === 'shape'
                ? (0.12 + rand(i, 4) * 0.88 * (0.45 + 0.55 * envelope)).toFixed(2)
                : '0.18',
        } as CSSProperties;
        return <span key={n} style={style} />;
      })}
    </div>
  );
}

/** A loading state with a music feel: breathing bars and a short label. */
export function LoadingBars({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-10 text-sm text-muted">
      <Equalizer mode="idle" bars={5} height="1.75rem" barWidth="0.3rem" gap="0.25rem" />
      <span>{label}…</span>
    </div>
  );
}
