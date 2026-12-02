import type { ReactNode } from 'react';

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl space-y-2">
        <h1 className="text-3xl font-extrabold sm:text-4xl">{title}</h1>
        {description ? <p className="text-haze">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** A loading placeholder shaped like a page: title bar plus a few blocks. */
export function PageSkeleton({ blocks = 3 }: { blocks?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse space-y-6">
      <div className="h-10 w-64 rounded-xl bg-plum-raised" />
      {Array.from({ length: blocks }, (_, i) => (
        <div key={i} className="h-28 rounded-[var(--radius-panel)] bg-plum/80" />
      ))}
    </div>
  );
}
