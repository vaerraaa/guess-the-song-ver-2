import 'server-only';
import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import { SUPABASE_URL } from '@/lib/env';

let admin: SupabaseClient | null = null;

/**
 * A Supabase client with the secret key. It bypasses row-level security, so it's only used for
 * writes the server decides on (songs, rooms, players) after checking the caller's permissions.
 * `server-only` makes importing this from browser code a build error.
 */
export function createAdminClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!SUPABASE_URL || !secret) throw new Error('SUPABASE_SECRET_KEY is not set on the server.');
  admin ??= createClient(SUPABASE_URL, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return admin;
}
