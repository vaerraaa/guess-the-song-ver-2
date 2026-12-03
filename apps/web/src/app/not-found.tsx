import Link from 'next/link';
import { Logo } from '@/components/Logo';
import { Equalizer } from '@/components/ui/Equalizer';

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-4">
      <Logo />
      <Equalizer mode="off" bars={12} height="2.5rem" barWidth="0.35rem" bottom />
      <p className="eyebrow">Error 404</p>
      <h1 className="text-5xl font-bold">That page skipped a track</h1>
      <p className="text-lg text-muted">The link may be wrong, or what it pointed to was deleted.</p>
      <div className="flex flex-wrap gap-3">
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
