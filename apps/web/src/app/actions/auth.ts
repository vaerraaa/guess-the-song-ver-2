'use server';
import { TEXT_LIMITS } from '@gts/core';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { accountEmail, getCurrentUser, safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import type { FormState } from '@/lib/forms';
import { allow } from '@/lib/rateLimit';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

const NICKNAME = /^[A-Za-z0-9_]{3,20}$/;
// bcrypt, which Supabase hashes passwords with, reads at most 72 bytes.
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 72;
const WRONG_LOGIN = 'Wrong username or password.';

/** Escape LIKE wildcards so "a_b" matches only "a_b" (case-insensitively). */
const exactILike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'local';
}

function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (new TextEncoder().encode(password).length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  return null;
}

/**
 * Turn this browser's player into an account with a username and password. It stays the same
 * player, so its playlists, stats and nickname come along. No email is involved: the account
 * gets a placeholder address (accountEmail) set through the admin API, which sends no mail.
 */
export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const next = safeNext(formData.get('next'));
  const user = await getCurrentUser();
  if (!user) redirect(`/start?next=${encodeURIComponent('/signup')}`);
  if (user.hasAccount) return { error: 'You already have an account. Sign out first to make another one.' };

  const username = String(formData.get('username') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const confirm = String(formData.get('confirm') ?? '');
  const values = { username };
  if (!NICKNAME.test(username)) return { fieldErrors: { username: 'Use 3–20 letters, numbers or underscores.' }, values };
  const problem = passwordProblem(password);
  if (problem) return { fieldErrors: { password: problem }, values };
  if (password !== confirm) return { fieldErrors: { confirm: 'The passwords don’t match.' }, values };
  if (!allow(`signup:${await clientIp()}`, 5, 60 * 60_000)) return { error: 'Too many new accounts from this network. Try again later.', values };

  // Claim the username first: the unique index settles a race with someone else.
  const supabase = await createClient();
  const { data: taken } = await supabase.from('profiles').select('id').ilike('username', exactILike(username)).limit(1);
  if (taken?.length && taken[0]?.id !== user.id) return { fieldErrors: { username: 'Someone already has that username.' }, values };
  const admin = createAdminClient();
  const { error: nameError } = await admin.from('profiles').update({ username, is_guest: false }).eq('id', user.id);
  if (nameError) {
    return nameError.code === '23505'
      ? { fieldErrors: { username: 'Someone already has that username.' }, values }
      : { error: 'Couldn’t create your account. Try again.', values };
  }

  const { error: authError } = await admin.auth.admin.updateUserById(user.id, { email: accountEmail(user.id), password, email_confirm: true });
  if (authError) {
    console.error('signUp: updateUserById failed:', authError.message);
    return { error: /password/i.test(authError.message) ? authError.message : 'Couldn’t create your account. Try again.', values };
  }
  // Setting the email ends the player's old session, so sign in with the new password.
  const { error: signInError } = await supabase.auth.signInWithPassword({ email: accountEmail(user.id), password });
  if (signInError) {
    console.error('signUp: sign-in after sign-up failed:', signInError.message);
    redirect('/signin?created=1');
  }
  redirect(next);
}

/** Sign in with a username and password. The browser's current unsaved player is left behind. */
export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return { error: 'This server isn’t connected to Supabase yet.' };
  const next = safeNext(formData.get('next'));
  const username = String(formData.get('username') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const values = { username };
  if (!username || !password) return { error: WRONG_LOGIN, values };
  const ip = await clientIp();
  if (!allow(`signin:${ip}`, 20, 10 * 60_000) || !allow(`signin:user:${username.toLowerCase()}`, 8, 10 * 60_000)) {
    return { error: 'Too many attempts. Wait a few minutes and try again.', values };
  }

  // Usernames are the profile nicknames; find the account behind one, and its sign-in email.
  // Every failure gives the same message, so this doesn't reveal which usernames have accounts.
  const admin = createAdminClient();
  if (!NICKNAME.test(username)) return { error: WRONG_LOGIN, values };
  const { data: profile } = await admin.from('profiles').select('id').ilike('username', exactILike(username)).maybeSingle();
  const { data: found } = profile ? await admin.auth.admin.getUserById(profile.id as string) : { data: null };
  const email = found?.user && !found.user.is_anonymous ? found.user.email : null;
  if (!email) return { error: WRONG_LOGIN, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: /rate|limit/i.test(error.message) ? 'Too many attempts. Wait a few minutes and try again.' : WRONG_LOGIN, values };
  redirect(next);
}

/** Sign out of the account. This browser carries on as a fresh, unsaved player. */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: 'local' });
  const { error } = await supabase.auth.signInAnonymously();
  if (error) console.error('signOut: new anonymous player failed:', error.message);
  redirect('/dashboard');
}

/** Change an account's password, after checking the current one. */
export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user?.hasAccount) return { error: 'Only accounts have a password.' };
  const current = String(formData.get('current') ?? '');
  const password = String(formData.get('password') ?? '');
  const confirm = String(formData.get('confirm') ?? '');
  const problem = passwordProblem(password);
  if (problem) return { fieldErrors: { password: problem } };
  if (password !== confirm) return { fieldErrors: { confirm: 'The passwords don’t match.' } };
  if (!allow(`password:${user.id}`, 5, 10 * 60_000)) return { error: 'Too many attempts. Wait a few minutes and try again.' };

  const admin = createAdminClient();
  const { data: found } = await admin.auth.admin.getUserById(user.id);
  const email = found?.user?.email;
  if (!email) return { error: 'Couldn’t change your password. Try again.' };
  const supabase = await createClient();
  const { error: checkError } = await supabase.auth.signInWithPassword({ email, password: current });
  if (checkError) return { fieldErrors: { current: 'That isn’t your current password.' } };
  const { error } = await supabase.auth.updateUser({ password });
  if (error)
    return {
      error: /different|same/i.test(error.message) ? 'Choose a password you haven’t used here.' : 'Couldn’t change your password. Try again.',
    };
  return { message: 'Password changed.' };
}

/**
 * Start this browser's player session. The proxy normally does this on the first visit; this
 * is the retry on /start when that didn't work.
 */
export async function startSession(next: string, _prev?: FormState, _formData?: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return { error: 'This server isn’t connected to Supabase yet.' };
  if (!allow(`start:${await clientIp()}`, 10, 10 * 60_000)) return { error: 'Too many attempts. Try again in a few minutes.' };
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
