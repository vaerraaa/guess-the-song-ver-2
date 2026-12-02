import { Database } from 'lucide-react';

/** Shown in place of rooms and playlists until Supabase keys are added to the environment. */
export function SetupNotice() {
  return (
    <div className="panel flex gap-4 p-5">
      <Database aria-hidden className="mt-0.5 size-5 shrink-0 text-amber" />
      <div className="space-y-1.5 text-sm">
        <p className="font-semibold text-paper">Rooms and playlists need a Supabase project</p>
        <p className="text-haze">
          Add <code className="text-paper">NEXT_PUBLIC_SUPABASE_URL</code>, <code className="text-paper">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> and{' '}
          <code className="text-paper">SUPABASE_SECRET_KEY</code> to <code className="text-paper">apps/web/.env.local</code>, then restart the dev
          server. The README explains where to find them.
        </p>
      </div>
    </div>
  );
}
