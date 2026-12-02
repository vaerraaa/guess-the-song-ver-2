'use server';
import { TEXT_LIMITS } from '@gts/core';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentUser, safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import type { FormState } from '@/lib/forms';
import { allow } from '@/lib/rateLimit';
import { createClient } from '@/lib/supabase/server';

const NICKNAME = /^[A-Za-z0-9_]{3,20}$/;

/** Escape LIKE wildcards so "a_b" matches only "a_b" (case-insensitively). */
const exactILike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Start this browser's player session. The proxy normally does this on the first visit; this
 * is the retry on /start when that didn't work.
 */
export async function startSession(next: string, _prev?: FormState, _formData?: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return { error: 'This server isn’t connected to Supabase yet.' };
  const h = await headers();
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'local';
  if (!allow(`start:${ip}`, 10, 10 * 60_000)) return { error: 'Too many attempts. Try again in a few minutes.' };
  if (!(await getCurrentUser())) {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      return {
        error: /anonymous/i.test(error.message)
          ? 'Anonymous sign-ins are turned off in this Supabase project. Turn them on under Authentication → Sign In / Providers.'
          : /rate|limit/i.test(error.message)
            ? 'Too many new players from this network right now. Try again in a few minutes.'
            : 'Couldn’t start your session. Try again.',
      };
    }
  }
  redirect(safeNext(next));
}

export async function updateProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect('/start?next=/settings');
  const username = String(formData.get('username') ?? '').trim();
  const avatarColor = Number(formData.get('avatarColor'));
  const values = { username, avatarColor: String(avatarColor) };
  if (!NICKNAME.test(username) || username.length > TEXT_LIMITS.username) {
    return { fieldErrors: { username: 'Use 3–20 letters, numbers or underscores.' }, values };
  }
  if (!Number.isInteger(avatarColor) || avatarColor < 0 || avatarColor > 11) return { error: 'Pick a colour.', values };

  const supabase = await createClient();
  const { data: taken } = await supabase.from('profiles').select('id').ilike('username', exactILike(username)).limit(1);
  if (taken?.length && taken[0]?.id !== user.id) return { fieldErrors: { username: 'Someone already has that nickname.' }, values };
  const { error } = await supabase.from('profiles').update({ username, avatar_color: avatarColor }).eq('id', user.id);
  if (error) return { error: error.code === '23505' ? 'Someone already has that nickname.' : 'Couldn’t save. Try again.', values };
  return { message: 'Saved.', values };
}
