import Link from 'next/link';

/** Wordmark: a small amber key with a note, then the name. */
export function Logo({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight">
      <span aria-hidden className="key h-9 w-8 rounded-[0.6rem] text-lg shadow-[0_3px_0_var(--color-amber-deep)]">
        ♪
      </span>
      <span>Guess the Song</span>
    </Link>
  );
}
