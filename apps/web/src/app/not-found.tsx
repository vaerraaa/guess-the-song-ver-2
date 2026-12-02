import Link from 'next/link';
import { Logo } from '@/components/Logo';

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-4">
      <Logo />
      <h1 className="text-4xl font-extrabold">That page skipped a track</h1>
      <p className="text-haze">The link may be wrong, or what it pointed to was deleted.</p>
      <div className="flex gap-3">
        <Link href="/dashboard" className="btn btn-primary">
          Go home
        </Link>
        <Link href="/join" className="btn btn-secondary">
          Join a game
        </Link>
      </div>
    </div>
  );
}
