'use client';
import { TEXT_LIMITS } from '@gts/core';
import { ArrowRight } from 'lucide-react';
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
          className="input text-lg"
          defaultValue={state.values?.displayName ?? defaultName}
          autoComplete="nickname"
          autoFocus
        />
        <p className="field-hint">This is what the others see on the scoreboard.</p>
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingText="Joining…" className="btn btn-primary btn-lg w-full">
        Join room
        <ArrowRight aria-hidden className="size-5" />
      </SubmitButton>
    </form>
  );
}

/** Start this browser's player, then go on to `next`. */
export function StartButton({ next }: { next: string }) {
  const [state, action] = useActionState(startSession.bind(null, next), EMPTY_FORM);
  return (
    <form action={action} className="space-y-3">
      <SubmitButton pendingText="Starting…" className="btn btn-primary btn-lg w-full">
        Start playing
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
