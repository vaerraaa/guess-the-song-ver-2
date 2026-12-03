'use client';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, parseRoomCode } from '@gts/core';
import { ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';

const allowed = new RegExp(`[^${ROOM_CODE_ALPHABET}]`, 'g');

/**
 * Room code entry drawn as letter tiles. A single real <input> sits over the tiles, so typing,
 * pasting (including a full invite link) and screen readers all behave like a normal text field.
 */
export function CodeKeys({
  value,
  onChange,
  autoFocus,
  id,
  size = 'lg',
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
  id?: string;
  size?: 'md' | 'lg';
}) {
  const [focused, setFocused] = useState(false);
  const letters = value.padEnd(ROOM_CODE_LENGTH).split('');
  return (
    <div className="relative w-fit">
      <div aria-hidden className={`flex ${size === 'lg' ? 'gap-2 sm:gap-3' : 'gap-1.5 sm:gap-2'}`}>
        {letters.map((ch, i) => {
          const isCursor = focused && i === Math.min(value.length, ROOM_CODE_LENGTH - 1);
          return (
            <span
              key={i}
              className={`key ${size === 'lg' ? 'key-lg' : 'h-14 w-11 text-2xl sm:h-[3.75rem] sm:w-12'} transition-shadow ${ch.trim() ? 'pop-in' : 'key-empty'} ${
                isCursor ? 'ring-2 ring-lime ring-offset-2 ring-offset-ink' : ''
              }`}
            >
              {ch.trim() || (isCursor ? <span className="h-1/2 w-0.5 animate-pulse rounded-full bg-lime" /> : null)}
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

/** "Got a code?" form: goes to the join screen for that room. `inline` puts the button beside the tiles. */
export function JoinCodeForm({ initial = '', autoFocus, inline = false }: { initial?: string; autoFocus?: boolean; inline?: boolean }) {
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
      className="space-y-3"
    >
      <label htmlFor={inputId} className={inline ? 'sr-only' : 'field-label block'}>
        Room code
      </label>
      <div className={inline ? 'flex flex-wrap items-center gap-3' : 'space-y-5'}>
        <CodeKeys
          id={inputId}
          value={code}
          onChange={(v) => {
            setCode(v);
            setError('');
          }}
          autoFocus={autoFocus}
          size={inline ? 'md' : 'lg'}
        />
        <button type="submit" className={`btn btn-primary ${inline ? 'btn-lg h-14 sm:h-[3.75rem]' : 'btn-lg w-full sm:w-auto'}`} disabled={code.length === 0}>
          Join
          <ArrowRight aria-hidden className="size-5" />
        </button>
      </div>
      {error ? (
        <p ref={errorRef} role="alert" className="field-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
