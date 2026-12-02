import { CircleAlert, CircleCheck } from 'lucide-react';
import type { FormState } from '@/lib/forms';

/** The form-level error or success line under a form. Announced to screen readers. */
export function FormMessage({ state }: { state: FormState }) {
  if (state.error) {
    return (
      <p role="alert" className="flex items-start gap-2 rounded-xl bg-coral/10 px-3 py-2.5 text-sm text-coral">
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="flex items-start gap-2 rounded-xl bg-mint/10 px-3 py-2.5 text-sm text-mint">
        <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
        {state.message}
      </p>
    );
  }
  return null;
}

export function FieldError({ state, name }: { state: FormState; name: string }) {
  const message = state.fieldErrors?.[name];
  return message ? (
    <p id={`${name}-error`} className="field-error">
      {message}
    </p>
  ) : null;
}
