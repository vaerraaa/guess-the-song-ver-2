// Public Supabase settings. These two are safe in the browser: the publishable key only
// grants what row-level security allows. The secret key lives in lib/supabase/admin.ts.

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
}

/** The site's own origin, for invite links and auth redirects. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** The game server's WebSocket address (apps/server). Local default: ws://localhost:4000. */
export const GAME_SERVER_URL = (process.env.NEXT_PUBLIC_GAME_SERVER_URL ?? 'ws://localhost:4000').replace(/\/$/, '');
