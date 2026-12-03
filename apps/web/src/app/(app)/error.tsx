'use client';
import { Equalizer } from '@/components/ui/Equalizer';

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="max-w-xl space-y-5">
      <Equalizer mode="off" bars={5} height="2rem" barWidth="0.35rem" bottom color="var(--color-danger)" />
      <h1 className="text-4xl font-bold">This page didn’t load</h1>
      <p className="text-muted">
        The server hit an error while loading it. Your data is safe. Try again, and if it keeps happening, reload the page.
      </p>
      <button type="button" className="btn btn-primary" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
