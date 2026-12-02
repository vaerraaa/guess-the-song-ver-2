export const AVATAR_COLORS = [
  '#8a6bff', '#ff6b8b', '#ffc547', '#5fe0b0', '#4fb8ff', '#ff8f4f',
  '#d46bff', '#7be05f', '#ff5fd2', '#5fd9e0', '#e0c35f', '#a3a3ff',
] as const;

export function avatarColor(index: number): string {
  return AVATAR_COLORS[((index % AVATAR_COLORS.length) + AVATAR_COLORS.length) % AVATAR_COLORS.length] as string;
}

/** Initial on a coloured disc. Profile photos arrive with profiles (Phase 7). */
export function Avatar({ name, color, size = 40 }: { name: string; color: number; size?: number }) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
  return (
    <span
      aria-hidden
      className="inline-grid shrink-0 place-items-center rounded-full font-display font-extrabold text-night"
      style={{ width: size, height: size, background: avatarColor(color), fontSize: size * 0.45 }}
    >
      {initial}
    </span>
  );
}
