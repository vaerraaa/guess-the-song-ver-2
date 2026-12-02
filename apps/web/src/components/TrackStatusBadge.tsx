import { TRACK_STATUS_INFO, type TrackStatus } from '@gts/core';
import { CircleCheck, CircleDashed, CircleHelp, CircleSlash, LoaderCircle, TriangleAlert } from 'lucide-react';

const STYLE: Record<TrackStatus, { className: string; icon: typeof CircleCheck }> = {
  pending: { className: 'text-violet-soft bg-violet/10', icon: CircleDashed },
  searching: { className: 'text-violet-soft bg-violet/10', icon: LoaderCircle },
  matched: { className: 'text-violet-soft bg-violet/10', icon: LoaderCircle },
  playable: { className: 'text-mint bg-mint/10', icon: CircleCheck },
  needs_review: { className: 'text-amber bg-amber/10', icon: CircleHelp },
  unavailable: { className: 'text-coral bg-coral/10', icon: CircleSlash },
  failed: { className: 'text-coral bg-coral/10', icon: TriangleAlert },
};

export function TrackStatusBadge({ status, reason }: { status: TrackStatus; reason?: string | null }) {
  const { className, icon: Icon } = STYLE[status];
  const info = TRACK_STATUS_INFO[status];
  return (
    <span className={`chip ${className}`} title={reason ?? info.help}>
      <Icon aria-hidden className={`size-3.5 ${status === 'searching' ? 'animate-spin' : ''}`} />
      {info.label}
    </span>
  );
}
