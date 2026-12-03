import { ROOM_CODE_LENGTH } from '@gts/core';
import type { CSSProperties } from 'react';

/** A room code as a row of lit letter tiles. Empty slots render as unlit tiles. */
export function RoomCode({ code, size = 'md', label }: { code: string; size?: 'md' | 'lg'; label?: string }) {
  const letters = code.padEnd(ROOM_CODE_LENGTH).slice(0, ROOM_CODE_LENGTH).split('');
  return (
    <div role="img" aria-label={label ?? `Room code ${code.split('').join(' ')}`} className={`flex ${size === 'lg' ? 'gap-2 sm:gap-3' : 'gap-2'}`}>
      {letters.map((ch, i) => (
        // Letters drop onto the board one after another; keyed by letter so a change re-drops it.
        <span
          key={`${i}-${ch}`}
          aria-hidden
          className={`key ${size === 'lg' ? 'key-lg' : ''} ${ch.trim() ? 'key-drop' : 'key-empty'}`}
          style={{ '--i': i } as CSSProperties}
        >
          {ch.trim()}
        </span>
      ))}
    </div>
  );
}
