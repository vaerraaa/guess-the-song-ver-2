import type { FormState } from '@/lib/forms';
import { Notice } from './ui/Notice';

/** The form-level error or success line under a form. Announced to screen readers. */
export function FormMessage({ state }: { state: FormState }) {
  if (state.error) {
    return (
      <Notice tone="danger" role="alert">
        {state.error}
      </Notice>
    );
  }
  if (state.message) {
    return (
      <Notice tone="success" role="status">
        {state.message}
      </Notice>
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
