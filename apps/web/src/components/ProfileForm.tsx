'use client';
import { useActionState, useState } from 'react';
import { updateProfile } from '@/app/actions/auth';
import { EMPTY_FORM } from '@/lib/forms';
import { AVATAR_COLORS, Avatar } from './Avatar';
import { FieldError, FormMessage } from './FormMessage';
import { SubmitButton } from './SubmitButton';

export function ProfileForm({ username, avatarColor }: { username: string; avatarColor: number }) {
  const [state, action] = useActionState(updateProfile, EMPTY_FORM);
  const [name, setName] = useState(username);
  const [color, setColor] = useState(avatarColor);
  return (
    <form action={action} className="space-y-6">
      <div className="flex items-center gap-4">
        <Avatar name={name || '?'} color={color} size={64} />
        <div className="field flex-1">
          <label htmlFor="username" className="field-label">
            Nickname
          </label>
          <input
            id="username"
            name="username"
            required
            minLength={3}
            maxLength={20}
            pattern="[A-Za-z0-9_]{3,20}"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-describedby="username-error"
          />
          <FieldError state={state} name="username" />
        </div>
      </div>
      <fieldset>
        <legend className="field-label mb-3">Colour</legend>
        <div className="flex flex-wrap gap-2.5">
          {AVATAR_COLORS.map((hex, i) => (
            <label key={hex} className="cursor-pointer">
              <input type="radio" name="avatarColor" value={i} checked={color === i} onChange={() => setColor(i)} className="peer sr-only" />
              <span
                className="block size-9 rounded-full ring-offset-2 ring-offset-plum peer-checked:ring-2 peer-checked:ring-paper peer-focus-visible:outline-2 peer-focus-visible:outline-violet"
                style={{ background: hex }}
              />
              <span className="sr-only">Colour {i + 1}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <FormMessage state={state} />
      <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
    </form>
  );
}
