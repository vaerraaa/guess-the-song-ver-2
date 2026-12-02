'use client';
import Link from 'next/link';
import { useActionState } from 'react';
import { signIn, signUp } from '@/app/actions/auth';
import { EMPTY_FORM } from '@/lib/forms';
import { FieldError, FormMessage } from './FormMessage';
import { SubmitButton } from './SubmitButton';

export function SignInForm({ next }: { next: string }) {
  const [state, action] = useActionState(signIn, EMPTY_FORM);
  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="email" className="field-label">
          Email
        </label>
        <input id="email" name="email" type="email" autoComplete="email" required className="input" defaultValue={state.values?.email} aria-describedby="email-error" />
        <FieldError state={state} name="email" />
      </div>
      <div className="field">
        <label htmlFor="password" className="field-label">
          Password
        </label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className="input" aria-describedby="password-error" />
        <FieldError state={state} name="password" />
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingText="Signing in…" className="btn btn-primary w-full">
        Sign in
      </SubmitButton>
      <p className="text-center text-sm text-haze">
        New here?{' '}
        <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-semibold text-violet-soft underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}

export function SignUpForm({ next, guestName }: { next: string; guestName?: string }) {
  const [state, action] = useActionState(signUp, EMPTY_FORM);
  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="username" className="field-label">
          Username
        </label>
        <input
          id="username"
          name="username"
          autoComplete="username"
          required
          minLength={3}
          maxLength={20}
          pattern="[A-Za-z0-9_]{3,20}"
          className="input"
          defaultValue={state.values?.username ?? guestName}
          aria-describedby="username-hint username-error"
        />
        <p id="username-hint" className="field-hint">
          Shown on leaderboards. Letters, numbers and underscores.
        </p>
        <FieldError state={state} name="username" />
      </div>
      <div className="field">
        <label htmlFor="email" className="field-label">
          Email
        </label>
        <input id="email" name="email" type="email" autoComplete="email" required className="input" defaultValue={state.values?.email} aria-describedby="email-error" />
        <FieldError state={state} name="email" />
      </div>
      <div className="field">
        <label htmlFor="password" className="field-label">
          Password
        </label>
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} className="input" aria-describedby="password-hint password-error" />
        <p id="password-hint" className="field-hint">
          At least 8 characters.
        </p>
        <FieldError state={state} name="password" />
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingText="Creating account…" className="btn btn-primary w-full">
        Create account
      </SubmitButton>
      <p className="text-center text-sm text-haze">
        Already have an account?{' '}
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-semibold text-violet-soft underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
