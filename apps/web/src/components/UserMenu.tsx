import { LogOut, Settings } from 'lucide-react';
import Link from 'next/link';
import { signOut } from '@/app/actions/auth';
import { getCurrentUser } from '@/lib/auth';
import { Avatar } from './Avatar';

/** Signed-in user's name and quick actions. Reads the session, so it renders inside <Suspense>. */
export async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Link href="/login" className="btn btn-secondary btn-sm">
        Sign in
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <Link href="/settings" className="flex items-center gap-2 rounded-full py-1 pr-3 pl-1 hover:bg-white/5" aria-label={`Settings for ${user.username}`}>
        <Avatar name={user.username} color={user.avatarColor} size={32} />
        <span className="hidden max-w-32 truncate text-sm font-semibold sm:inline">{user.username}</span>
        {user.isGuest ? <span className="chip px-2 py-0.5 text-xs">Guest</span> : null}
        <Settings aria-hidden className="size-4 text-dim sm:hidden" />
      </Link>
      <form action={signOut}>
        <button type="submit" className="btn btn-ghost btn-sm px-2.5" aria-label="Sign out" title="Sign out">
          <LogOut aria-hidden className="size-4" />
        </button>
      </form>
    </div>
  );
}

export function UserMenuFallback() {
  return <span aria-hidden className="block h-10 w-28 animate-pulse rounded-full bg-plum-raised" />;
}
