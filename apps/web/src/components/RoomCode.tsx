import { ROOM_CODE_LENGTH } from '@gts/core';

/** A room code as a row of jukebox keys. Empty slots render as unlit keys. */
export function RoomCode({ code, size = 'md', label }: { code: string; size?: 'md' | 'lg'; label?: string }) {
  const letters = code.padEnd(ROOM_CODE_LENGTH).slice(0, ROOM_CODE_LENGTH).split('');
  return (
    <div role="img" aria-label={label ?? `Room code ${code.split('').join(' ')}`} className="flex gap-2 sm:gap-3">
      {letters.map((ch, i) => (
        <span key={i} aria-hidden className={`key ${size === 'lg' ? 'key-lg' : ''} ${ch.trim() ? '' : 'key-empty'}`}>
          {ch.trim()}
        </span>
      ))}
    </div>
  );
}
