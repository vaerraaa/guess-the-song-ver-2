'use client';
import { useActionState } from 'react';
import { changePassword, signIn, signUp } from '@/app/actions/auth';
import { EMPTY_FORM, type FormState } from '@/lib/forms';
import { FieldError, FormMessage } from './FormMessage';
import { SubmitButton } from './SubmitButton';

function Field({
  name,
  label,
  state,
  hint,
  ...input
}: { name: string; label: string; state: FormState; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const described = [hint ? `${name}-hint` : null, state.fieldErrors?.[name] ? `${name}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={name} className="field-label">
        {label}
      </label>
      <input
        id={name}
        name={name}
        className="input"
        aria-invalid={state.fieldErrors?.[name] ? true : undefined}
        aria-describedby={described}
        {...input}
      />
      {hint ? (
        <p id={`${name}-hint`} className="text-sm text-dim">
          {hint}
        </p>
      ) : null}
      <FieldError state={state} name={name} />
    </div>
  );
}

/** Turn this browser's player into an account. */
export function SignUpForm({ next, defaultUsername }: { next: string; defaultUsername: string }) {
  const [state, action] = useActionState(signUp, EMPTY_FORM);
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="next" value={next} />
      <Field
        name="username"
        label="Username"
        state={state}
        hint="3–20 letters, numbers or underscores. It’s also the name other players see."
        required
        minLength={3}
        maxLength={20}
        pattern="[A-Za-z0-9_]{3,20}"
        autoComplete="username"
        defaultValue={state.values?.username ?? defaultUsername}
      />
      <Field
        name="password"
        label="Password"
        state={state}
        hint="At least 8 characters."
        type="password"
        required
        minLength={8}
        autoComplete="new-password"
      />
      <Field name="confirm" label="Password again" state={state} type="password" required minLength={8} autoComplete="new-password" />
      <FormMessage state={state} />
      <SubmitButton pendingText="Creating…" className="btn btn-primary w-full sm:w-auto">
        Create account
      </SubmitButton>
    </form>
  );
}

export function SignInForm({ next }: { next: string }) {
  const [state, action] = useActionState(signIn, EMPTY_FORM);
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="next" value={next} />
      <Field name="username" label="Username" state={state} required autoComplete="username" defaultValue={state.values?.username ?? ''} autoFocus />
      <Field name="password" label="Password" state={state} type="password" required autoComplete="current-password" />
      <FormMessage state={state} />
      <SubmitButton pendingText="Signing in…" className="btn btn-primary w-full sm:w-auto">
        Sign in
      </SubmitButton>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, action] = useActionState(changePassword, EMPTY_FORM);
  return (
    <form action={action} className="space-y-5" key={state.message ?? 'form'}>
      <Field name="current" label="Current password" state={state} type="password" required autoComplete="current-password" />
      <Field
        name="password"
        label="New password"
        state={state}
        hint="At least 8 characters."
        type="password"
        required
        minLength={8}
        autoComplete="new-password"
      />
      <Field name="confirm" label="New password again" state={state} type="password" required minLength={8} autoComplete="new-password" />
      <FormMessage state={state} />
      <SubmitButton pendingText="Saving…" className="btn btn-secondary">
        Change password
      </SubmitButton>
    </form>
  );
}
