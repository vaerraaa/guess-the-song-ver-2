import { Settings } from 'lucide-react';
import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth';
import { Avatar } from './Avatar';

/**
 * This browser's player name, linking to settings, plus a sign-in link for players without an
 * account. Reads the session, so it renders inside <Suspense>.
 */
export async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Link href="/signin" className="btn btn-ghost btn-sm">
        Sign in
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-1">
      {user.hasAccount ? null : (
        <Link href="/signin" className="btn btn-ghost btn-sm">
          Sign in
        </Link>
      )}
      <Link
        href="/settings"
        className="flex items-center gap-2 rounded-full bg-ink-2 py-1 pr-1 pl-1 ring-1 ring-line transition-colors hover:bg-surface hover:ring-line-strong sm:pr-3"
        aria-label={`Settings for ${user.username}`}
      >
        <Avatar name={user.username} color={user.avatarColor} size={30} />
        <span className="hidden max-w-32 truncate text-sm font-semibold sm:inline">{user.username}</span>
        <Settings aria-hidden className="mr-1.5 size-4 text-muted sm:hidden" />
      </Link>
    </div>
  );
}

export function UserMenuFallback() {
  return <span aria-hidden className="skeleton block h-[2.375rem] w-28 rounded-full" />;
}
