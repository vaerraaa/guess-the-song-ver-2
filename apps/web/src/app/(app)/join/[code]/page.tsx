import { MODES, parseRoomCode } from '@gts/core';
import { ListMusic, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { JoinCodeForm } from '@/components/CodeInput';
import { JoinRoomForm, StartButton } from '@/components/JoinForms';
import { PageSkeleton } from '@/components/PageHeader';
import { RoomCode } from '@/components/RoomCode';
import { SetupNotice } from '@/components/SetupNotice';
import { Equalizer } from '@/components/ui/Equalizer';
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
      <div className="mx-auto max-w-xl space-y-6">
        <Equalizer mode="off" bars={10} height="2rem" barWidth="0.3rem" bottom color="var(--color-danger)" />
        <h1 className="text-4xl font-bold sm:text-5xl">That room isn’t open</h1>
        <p className="text-lg text-muted">
          No open room has the code <strong className="font-display text-white">{code ?? raw.toUpperCase()}</strong>. Check the code with your host;
          rooms close when everyone leaves.
        </p>
        <div className="card p-6 sm:p-8">
          <JoinCodeForm />
        </div>
      </div>
    );
  }

  // Already in this room? Go straight back to it.
  if (user && (await getRoomView(user, code))) redirect(`/room/${code}`);

  const next = `/join/${code}`;
  return (
    <div className="grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
      <section className="space-y-7">
        <p className="eyebrow">
          <span className="pulse-dot" aria-hidden />
          You’re invited
        </p>
        <h1 className="text-4xl font-bold sm:text-5xl">
          <span className="text-lime">{preview.hostName}</span> invited you to play
        </h1>
        <RoomCode code={preview.code} size="lg" />
        <ul className="flex flex-wrap gap-2">
          {preview.playlistTitle ? (
            <li className="chip px-3 py-1.5 text-sm text-white">
              <ListMusic aria-hidden className="size-4 text-lime" /> {preview.playlistTitle}, {MODES[preview.settings.mode].name} mode,{' '}
              {preview.settings.rounds} rounds
            </li>
          ) : null}
          <li className="chip px-3 py-1.5 text-sm text-white">
            <Users aria-hidden className="size-4 text-lime" /> {preview.playerCount} {preview.playerCount === 1 ? 'player' : 'players'} in the room
          </li>
        </ul>
      </section>

      <section className="card p-6 sm:p-8">
        {preview.full ? (
          <p className="text-danger">This room is full. Ask the host to start another one.</p>
        ) : user ? (
          <JoinRoomForm code={preview.code} defaultName={user.username} />
        ) : (
          <div className="space-y-5">
            <h2 className="text-2xl font-bold">Ready to join?</h2>
            <StartButton next={next} />
            <p className="text-sm text-muted">No account needed. You’ll pick the name the others see on the next step.</p>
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
