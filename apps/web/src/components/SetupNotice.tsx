import { Database } from 'lucide-react';

/**
 * Shown in place of rooms and playlists until Supabase keys are added to the environment. Vercel
 * sets VERCEL=1 when it builds and runs the site, so the notice can give the steps for where the
 * site actually runs: a local env file, or the Vercel dashboard plus a rebuild (NEXT_PUBLIC_
 * values are built into the site, so adding them afterwards changes nothing until a redeploy).
 */
export function SetupNotice() {
  const onVercel = process.env.VERCEL === '1';
  const names = (
    <>
      <code className="text-white">NEXT_PUBLIC_SUPABASE_URL</code>, <code className="text-white">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> and{' '}
      <code className="text-white">SUPABASE_SECRET_KEY</code>
    </>
  );
  return (
    <div className="card flex gap-4 p-5">
      <Database aria-hidden className="mt-0.5 size-5 shrink-0 text-warn" />
      <div className="space-y-1.5 text-sm">
        <p className="font-semibold text-white">Rooms and playlists need a Supabase project</p>
        {onVercel ? (
          <p className="text-muted">
            This site was built without its Supabase settings. In Vercel, open the project’s Settings, then Environment Variables, and add {names} for
            Production. Then redeploy the latest deployment without the build cache, because these values are built into the site.
          </p>
        ) : (
          <p className="text-muted">
            Add {names} to <code className="text-white">apps/web/.env.local</code>, then restart the dev server. The README explains where to find
            them.
          </p>
        )}
      </div>
    </div>
  );
}
