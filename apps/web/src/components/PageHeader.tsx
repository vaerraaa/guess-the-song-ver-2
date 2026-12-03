import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** A short label above the title. */
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4 sm:mb-10">
      <div className="max-w-2xl space-y-3">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1 className="text-4xl font-bold sm:text-5xl">{title}</h1>
        {description ? <p className="text-base text-muted sm:text-lg">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** Heading for a section inside a page, with an optional count and action. */
export function SectionHeader({
  id,
  title,
  count,
  description,
  action,
}: {
  id?: string;
  title: string;
  count?: number;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <h2 id={id} className="flex items-baseline gap-2.5 text-2xl font-bold">
          {title}
          {count !== undefined ? <span className="font-display text-base font-semibold text-faint tabular-nums">{count}</span> : null}
        </h2>
        {description ? <p className="text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** A loading placeholder shaped like a page: title bar plus a few shimmering blocks. */
export function PageSkeleton({ blocks = 3 }: { blocks?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-6">
      <div className="skeleton h-12 w-72 max-w-full rounded-2xl" />
      {Array.from({ length: blocks }, (_, i) => (
        <div key={i} className="skeleton h-32 rounded-[var(--radius-card)]" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  );
}
