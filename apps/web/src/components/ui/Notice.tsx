import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

const TONES = {
  info: { icon: Info, className: 'bg-lilac/10 text-lilac-soft' },
  success: { icon: CircleCheck, className: 'bg-lime/10 text-lime' },
  warn: { icon: TriangleAlert, className: 'bg-warn/10 text-warn' },
  danger: { icon: CircleAlert, className: 'bg-danger/10 text-danger' },
} as const;

/** A coloured one-paragraph callout with an icon. */
export function Notice({
  tone,
  children,
  role,
  className = '',
}: {
  tone: keyof typeof TONES;
  children: ReactNode;
  role?: 'alert' | 'status';
  className?: string;
}) {
  const { icon: Icon, className: toneClass } = TONES[tone];
  return (
    <div role={role} className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm leading-relaxed ${toneClass} ${className}`}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
