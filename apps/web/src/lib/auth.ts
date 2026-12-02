import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

// There's no sign-in. Each browser gets an anonymous Supabase session on its first visit
// (proxy.ts starts it), and that session is the player: it owns their playlists, hosts their
// rooms and proves who they are to the game server. Clearing site data starts a new player.

export interface CurrentUser {
  id: string;
  username: string;
  avatarColor: number;
  avatarUrl: string | null;
}

/**
 * This browser's player, or null if no session could be started. Verifies the session token
 * (getClaims checks its signature), then loads the profile. Cached for the rest of the request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const { data: profile } = await supabase.from('profiles').select('username, avatar_color, avatar_url').eq('id', claims.sub).maybeSingle();
  if (!profile) return null;
  return { id: claims.sub, username: profile.username, avatarColor: profile.avatar_color, avatarUrl: profile.avatar_url };
});

/** Only allow same-site relative paths as destinations. */
export function safeNext(next: unknown, fallback = '/dashboard'): string {
  const value = typeof next === 'string' ? next : '';
  return value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : fallback;
}

/** This browser's player. If the proxy couldn't start a session, /start tries again. */
export async function requireUser(next: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/start?next=${encodeURIComponent(next)}`);
  return user;
}
