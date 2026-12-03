export const AVATAR_COLORS = [
  '#a78bfa', '#ff7a93', '#ffc452', '#c0ff69', '#5cc8ff', '#ff9354',
  '#d68bff', '#7be08a', '#ff6fd8', '#5fe0d2', '#e8d46a', '#9da8ff',
] as const;

export function avatarColor(index: number): string {
  return AVATAR_COLORS[((index % AVATAR_COLORS.length) + AVATAR_COLORS.length) % AVATAR_COLORS.length] as string;
}

/** Initial on a coloured disc. Profile photos arrive with profiles (Phase 7). */
export function Avatar({ name, color, size = 40, className = '' }: { name: string; color: number; size?: number; className?: string }) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
  return (
    <span
      aria-hidden
      className={`inline-grid shrink-0 place-items-center rounded-full font-display font-bold text-ink ${className}`}
      style={{ width: size, height: size, background: avatarColor(color), fontSize: size * 0.44 }}
    >
      {initial}
    </span>
  );
}
