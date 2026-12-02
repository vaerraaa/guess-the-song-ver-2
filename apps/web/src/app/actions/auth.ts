'use server';
import { TEXT_LIMITS } from '@gts/core';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getCurrentUser, safeNext } from '@/lib/auth';
import { SITE_URL, isSupabaseConfigured } from '@/lib/env';
import { type FormState, formValues } from '@/lib/forms';
import { allow } from '@/lib/rateLimit';
import { createClient } from '@/lib/supabase/server';

const USERNAME = /^[A-Za-z0-9_]{3,20}$/;

const signUpSchema = z.object({
  username: z.string().trim().regex(USERNAME, 'Use 3–20 letters, numbers or underscores.'),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
  password: z.string().min(8, 'Use at least 8 characters.').max(72, 'Use at most 72 characters.'),
});

const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

async function clientKey(prefix: string) {
  const h = await headers();
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'local';
  return `${prefix}:${ip}`;
}

function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    out[key] ??= issue.message;
  }
  return out;
}

const notConfigured: FormState = { error: 'Accounts aren’t set up on this server yet (Supabase isn’t configured).' };

/** Escape LIKE wildcards so "a_b" matches only "a_b" (case-insensitively). */
const exactILike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return notConfigured;
  const values = formValues(formData, ['username', 'email']);
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), values };
  if (!allow(await clientKey('signup'), 5, 10 * 60_000)) return { error: 'Too many sign-up attempts. Try again in a few minutes.', values };

  const { username, email, password } = parsed.data;
  const supabase = await createClient();
  const current = await getCurrentUser();

  const { data: taken } = await supabase.from('profiles').select('id').ilike('username', exactILike(username)).limit(1);
  if (taken?.length && taken[0]?.id !== current?.id) return { fieldErrors: { username: 'That username is taken.' }, values };

  const next = safeNext(formData.get('next'));
  const emailRedirectTo = `${SITE_URL}/auth/confirm?next=${encodeURIComponent(next)}`;

  // A guest who signs up keeps their identity (and anything they've played) by upgrading in place.
  if (current?.isGuest) {
    const { error } = await supabase.auth.updateUser({ email, password }, { emailRedirectTo });
    if (error) return { error: error.message, values };
    await supabase.from('profiles').update({ username }).eq('id', current.id);
    redirect(`/signup/check-email?email=${encodeURIComponent(email)}`);
  }

  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { username }, emailRedirectTo } });
  if (error) {
    const msg = /already registered|already exists/i.test(error.message) ? 'An account with that email already exists. Sign in instead.' : error.message;
    return { error: msg, values };
  }
  // With email confirmation on, there's no session until the link is clicked.
  if (!data.session) redirect(`/signup/check-email?email=${encodeURIComponent(email)}`);
  redirect(next);
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return notConfigured;
  const values = formValues(formData, ['email']);
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), values };
  if (!allow(await clientKey('signin'), 10, 5 * 60_000)) return { error: 'Too many sign-in attempts. Try again in a few minutes.', values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    const msg = /confirm/i.test(error.message)
      ? 'Confirm your email first: open the link we sent you.'
      : 'That email and password don’t match an account.';
    return { error: msg, values };
  }
  redirect(safeNext(formData.get('next')));
}

export async function signOut(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect('/');
}

/** Start a guest session so someone can join a friend's game without an account. */
export async function continueAsGuest(next: string, _prev?: FormState, _formData?: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return notConfigured;
  if (!allow(await clientKey('guest'), 10, 10 * 60_000)) return { error: 'Too many attempts. Try again in a few minutes.' };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInAnonymously();
  if (error) {
    return {
      error: /anonymous/i.test(error.message)
        ? 'Guest play isn’t turned on for this server. Sign in or create an account to join.'
        : error.message,
    };
  }
  redirect(safeNext(next, '/join'));
}

export async function updateProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/settings');
  const username = String(formData.get('username') ?? '').trim();
  const avatarColor = Number(formData.get('avatarColor'));
  const values = { username, avatarColor: String(avatarColor) };
  if (!USERNAME.test(username) || username.length > TEXT_LIMITS.username) {
    return { fieldErrors: { username: 'Use 3–20 letters, numbers or underscores.' }, values };
  }
  if (!Number.isInteger(avatarColor) || avatarColor < 0 || avatarColor > 11) return { error: 'Pick a colour.', values };

  const supabase = await createClient();
  const { data: taken } = await supabase.from('profiles').select('id').ilike('username', exactILike(username)).limit(1);
  if (taken?.length && taken[0]?.id !== user.id) return { fieldErrors: { username: 'That username is taken.' }, values };
  const { error } = await supabase.from('profiles').update({ username, avatar_color: avatarColor }).eq('id', user.id);
  if (error) return { error: error.code === '23505' ? 'That username is taken.' : 'Couldn’t save your profile. Try again.', values };
  return { message: 'Profile saved.', values };
}
