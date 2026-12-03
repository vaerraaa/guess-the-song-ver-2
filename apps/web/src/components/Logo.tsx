import Link from 'next/link';

/** The mark: four equaliser bars on a lime key. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 32 32" className="shrink-0">
      <rect width="32" height="32" rx="9" fill="var(--color-lime)" />
      <rect x="7" y="13" width="3.2" height="9" rx="1.6" fill="var(--color-ink)" />
      <rect x="12.3" y="8" width="3.2" height="14" rx="1.6" fill="var(--color-ink)" />
      <rect x="17.6" y="11" width="3.2" height="11" rx="1.6" fill="var(--color-ink)" />
      <rect x="22.9" y="15" width="3.2" height="7" rx="1.6" fill="var(--color-ink)" />
    </svg>
  );
}

/** Wordmark: the mark, then the name. */
export function Logo({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight">
      <span className="transition-transform duration-300 ease-[var(--ease-spring)] group-hover:-rotate-6 group-active:scale-90">
        <LogoMark />
      </span>
      <span>
        Guess<span className="text-muted"> the </span>Song
      </span>
    </Link>
  );
}
