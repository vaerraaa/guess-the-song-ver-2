import { TRACK_STATUS_INFO, type TrackStatus } from '@gts/core';
import { CircleCheck, CircleDashed, CircleHelp, CircleSlash, LoaderCircle, TriangleAlert } from 'lucide-react';

const STYLE: Record<TrackStatus, { className: string; icon: typeof CircleCheck }> = {
  pending: { className: 'text-lilac-soft bg-lilac/10', icon: CircleDashed },
  searching: { className: 'text-lilac-soft bg-lilac/10', icon: LoaderCircle },
  matched: { className: 'text-lilac-soft bg-lilac/10', icon: LoaderCircle },
  playable: { className: 'text-lime bg-lime/10', icon: CircleCheck },
  needs_review: { className: 'text-warn bg-warn/10', icon: CircleHelp },
  unavailable: { className: 'text-danger bg-danger/10', icon: CircleSlash },
  failed: { className: 'text-danger bg-danger/10', icon: TriangleAlert },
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
