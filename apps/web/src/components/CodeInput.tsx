'use client';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, parseRoomCode } from '@gts/core';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';

const allowed = new RegExp(`[^${ROOM_CODE_ALPHABET}]`, 'g');

/**
 * Room code entry drawn as jukebox keys. A single real <input> sits over the keys, so typing,
 * pasting (including a full invite link) and screen readers all behave like a normal text field.
 */
export function CodeKeys({ value, onChange, autoFocus, id }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; id?: string }) {
  const [focused, setFocused] = useState(false);
  const letters = value.padEnd(ROOM_CODE_LENGTH).split('');
  return (
    <div className="relative w-fit">
      <div aria-hidden className="flex gap-2 sm:gap-3">
        {letters.map((ch, i) => {
          const isCursor = focused && i === Math.min(value.length, ROOM_CODE_LENGTH - 1);
          return (
            <span
              key={i}
              className={`key key-lg transition-shadow ${ch.trim() ? '' : 'key-empty'} ${isCursor ? 'ring-2 ring-violet ring-offset-4 ring-offset-night' : ''}`}
            >
              {ch.trim()}
            </span>
          );
        })}
      </div>
      <input
        id={id}
        name="code"
        value={value}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const raw = e.target.value;
          const fromLink = parseRoomCode(raw);
          onChange(fromLink ?? raw.toUpperCase().replace(allowed, '').slice(0, ROOM_CODE_LENGTH));
        }}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        inputMode="text"
        maxLength={200}
        className="absolute inset-0 cursor-text bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent"
      />
    </div>
  );
}

/** "Got a code?" form: goes to the join screen for that room. */
export function JoinCodeForm({ initial = '', autoFocus }: { initial?: string; autoFocus?: boolean }) {
  const [code, setCode] = useState(initial);
  const [error, setError] = useState('');
  const router = useRouter();
  const inputId = useId();
  const errorRef = useRef<HTMLParagraphElement>(null);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = parseRoomCode(code);
        if (!parsed) {
          setError(`Room codes are ${ROOM_CODE_LENGTH} letters.`);
          return;
        }
        setError('');
        router.push(`/join/${parsed}`);
      }}
      className="space-y-4"
    >
      <label htmlFor={inputId} className="field-label block">
        Room code
      </label>
      <CodeKeys id={inputId} value={code} onChange={(v) => { setCode(v); setError(''); }} autoFocus={autoFocus} />
      {error ? (
        <p ref={errorRef} role="alert" className="field-error">
          {error}
        </p>
      ) : null}
      <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={code.length === 0}>
        Join game
      </button>
    </form>
  );
}
