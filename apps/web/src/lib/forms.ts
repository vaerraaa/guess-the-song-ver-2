// The shape every form action returns, for useActionState.
export interface FormState {
  error?: string;
  fieldErrors?: Record<string, string>;
  message?: string;
  /** Echo back what was typed so a failed submit doesn't clear the form. */
  values?: Record<string, string>;
}

export const EMPTY_FORM: FormState = {};

export function formValues(formData: FormData, keys: string[]): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k, String(formData.get(k) ?? '')]));
}
