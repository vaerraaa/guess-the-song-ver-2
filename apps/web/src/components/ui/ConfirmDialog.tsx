'use client';
import { type ReactNode, useId, useRef } from 'react';
import { SubmitButton } from '../SubmitButton';

/**
 * A button that asks first, in a modal dialog (native <dialog>: focus is trapped, Escape closes it).
 * Confirming submits `action` as a normal form, so server actions behave exactly as before.
 */
export function ConfirmDialog({
  trigger,
  triggerClassName,
  title,
  children,
  confirmLabel,
  pendingText,
  cancelLabel = 'Cancel',
  action,
  danger = false,
}: {
  trigger: ReactNode;
  triggerClassName: string;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  pendingText?: string;
  cancelLabel?: string;
  action: (formData: FormData) => void | Promise<void>;
  danger?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <>
      <button type="button" className={triggerClassName} onClick={() => ref.current?.showModal()}>
        {trigger}
      </button>
      <dialog
        ref={ref}
        className="dialog"
        aria-labelledby={titleId}
        onClick={(e) => {
          // A click on the backdrop (the dialog element itself) closes it.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <form action={action} className="space-y-5 p-6">
          <div className="space-y-2">
            <h2 id={titleId} className="text-xl font-bold">
              {title}
            </h2>
            {children ? <div className="text-sm leading-relaxed text-muted">{children}</div> : null}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn btn-ghost" onClick={() => ref.current?.close()} autoFocus>
              {cancelLabel}
            </button>
            <SubmitButton className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`} pendingText={pendingText}>
              {confirmLabel}
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  );
}
