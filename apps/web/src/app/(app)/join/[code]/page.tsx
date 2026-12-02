import { MODES, parseRoomCode } from '@gts/core';
import { ListMusic, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { JoinCodeForm } from '@/components/CodeInput';
import { GuestButton, JoinRoomForm } from '@/components/JoinForms';
import { PageSkeleton } from '@/components/PageHeader';
import { RoomCode } from '@/components/RoomCode';
import { SetupNotice } from '@/components/SetupNotice';
import { getCurrentUser } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { getRoomPreview, getRoomView } from '@/lib/rooms';

export const metadata: Metadata = { title: 'Join a game' };

async function JoinRoom({ params }: { params: PageProps<'/join/[code]'>['params'] }) {
  const { code: raw } = await params;
  const code = parseRoomCode(raw);
  const [preview, user] = await Promise.all([code ? getRoomPreview(code) : null, getCurrentUser()]);

  if (!code || !preview) {
    return (
      <div className="max-w-xl space-y-6">
        <h1 className="text-3xl font-extrabold">That room isn’t open</h1>
        <p className="text-haze">No open room has the code {code ?? raw.toUpperCase()}. Check the code with your host; rooms close when everyone leaves.</p>
        <div className="panel p-6">
          <JoinCodeForm />
        </div>
      </div>
    );
  }

  // Already in this room? Go straight back to it.
  if (user && (await getRoomView(user, code))) redirect(`/room/${code}`);

  const next = `/join/${code}`;
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-start">
      <section className="space-y-6">
        <p className="text-haze">
          <strong className="text-paper">{preview.hostName}</strong> invited you to play
        </p>
        <RoomCode code={preview.code} size="lg" />
        <ul className="space-y-2 text-haze">
          {preview.playlistTitle ? (
            <li className="flex items-center gap-2">
              <ListMusic aria-hidden className="size-4 text-amber" /> {preview.playlistTitle}, {MODES[preview.settings.mode].name} mode, {preview.settings.rounds} rounds
            </li>
          ) : null}
          <li className="flex items-center gap-2">
            <Users aria-hidden className="size-4 text-amber" /> {preview.playerCount} {preview.playerCount === 1 ? 'player' : 'players'} in the room
          </li>
        </ul>
      </section>

      <section className="panel p-6 sm:p-8">
        {preview.full ? (
          <p className="text-coral">This room is full. Ask the host to start another one.</p>
        ) : user ? (
          <JoinRoomForm code={preview.code} defaultName={user.username} />
        ) : (
          <div className="space-y-5">
            <h2 className="text-xl font-bold">How do you want to play?</h2>
            <GuestButton next={next} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Link href={`/login?next=${encodeURIComponent(next)}`} className="btn btn-secondary">
                Sign in
              </Link>
              <Link href={`/signup?next=${encodeURIComponent(next)}`} className="btn btn-secondary">
                Create account
              </Link>
            </div>
            <p className="text-sm text-dim">Guests can play right away. An account keeps your stats and lets you host.</p>
          </div>
        )}
      </section>
    </div>
  );
}

export default function JoinCodePage(props: PageProps<'/join/[code]'>) {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  return (
    <Suspense fallback={<PageSkeleton blocks={1} />}>
      <JoinRoom params={props.params} />
    </Suspense>
  );
}
