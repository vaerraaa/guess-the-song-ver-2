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
      <div className="flex items-center gap-5">
        {/* Keyed by colour and initial, so a change pops the preview. */}
        <span key={`${color}-${name.slice(0, 1)}`} className="pop-in rounded-full ring-4 ring-surface-2">
          <Avatar name={name || '?'} color={color} size={72} />
        </span>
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
        <div className="flex flex-wrap gap-3">
          {AVATAR_COLORS.map((hex, i) => (
            <label key={hex} className="cursor-pointer">
              <input type="radio" name="avatarColor" value={i} checked={color === i} onChange={() => setColor(i)} className="peer sr-only" />
              <span
                className="block size-10 rounded-full ring-offset-[3px] ring-offset-surface transition-transform duration-200 hover:scale-110 peer-checked:scale-110 peer-checked:ring-2 peer-checked:ring-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-lime"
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
