import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

export interface CurrentUser {
  id: string;
  username: string;
  avatarColor: number;
  avatarUrl: string | null;
  isGuest: boolean;
  email: string | null;
}

/**
 * The signed-in user, or null. Verifies the session token (getClaims checks its signature),
 * then loads the profile. Cached for the rest of the request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('username, avatar_color, avatar_url, is_guest')
    .eq('id', claims.sub)
    .maybeSingle();
  if (!profile) return null;
  return {
    id: claims.sub,
    username: profile.username,
    avatarColor: profile.avatar_color,
    avatarUrl: profile.avatar_url,
    isGuest: profile.is_guest || Boolean(claims.is_anonymous),
    email: typeof claims.email === 'string' && claims.email ? claims.email : null,
  };
});

/** Only allow same-site relative paths as post-login destinations. */
export function safeNext(next: unknown, fallback = '/dashboard'): string {
  const value = typeof next === 'string' ? next : '';
  return value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : fallback;
}

/** The signed-in member (not a guest), or a redirect to sign in. */
export async function requireMember(next: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user || user.isGuest) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

/** Any signed-in user, guests included, or a redirect. */
export async function requireUser(next: string, redirectTo = '/login'): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`${redirectTo}?next=${encodeURIComponent(next)}`);
  return user;
}
