'use client';

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-3xl font-extrabold">This page didn’t load</h1>
      <p className="text-haze">The server hit an error while loading it. Your data is safe. Try again, and if it keeps happening, reload the page.</p>
      <button type="button" className="btn btn-primary" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
