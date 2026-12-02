'use client';
import { TEXT_LIMITS } from '@gts/core';
import { useActionState } from 'react';
import { startSession } from '@/app/actions/auth';
import { joinRoomAction } from '@/app/actions/rooms';
import { EMPTY_FORM } from '@/lib/forms';
import { FormMessage } from './FormMessage';
import { SubmitButton } from './SubmitButton';

export function JoinRoomForm({ code, defaultName }: { code: string; defaultName: string }) {
  const [state, action] = useActionState(joinRoomAction, EMPTY_FORM);
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="code" value={code} />
      <div className="field">
        <label htmlFor="displayName" className="field-label">
          Your name in this game
        </label>
        <input
          id="displayName"
          name="displayName"
          required
          maxLength={TEXT_LIMITS.displayName}
          className="input"
          defaultValue={state.values?.displayName ?? defaultName}
          autoComplete="nickname"
          autoFocus
        />
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingText="Joining…" className="btn btn-primary w-full sm:w-auto">
        Join room
      </SubmitButton>
    </form>
  );
}

/** Start this browser's player, then go on to `next`. */
export function StartButton({ next }: { next: string }) {
  const [state, action] = useActionState(startSession.bind(null, next), EMPTY_FORM);
  return (
    <form action={action} className="space-y-3">
      <SubmitButton pendingText="Starting…" className="btn btn-primary w-full">
        Start playing
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
