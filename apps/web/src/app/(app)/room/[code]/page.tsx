import { ANSWER_FORMAT_INFO, MODES, ROOM_LIMITS, parseRoomCode } from '@gts/core';
import { Check, ChevronDown, Crown, ListMusic, LogOut, Users, UserX } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { type CSSProperties, Suspense } from 'react';
import { leaveRoomAction, lobbyAction, updateRoomAction } from '@/app/actions/rooms';
import { Avatar } from '@/components/Avatar';
import { GameSettingsForm } from '@/components/GameSettingsForm';
import { GameRoom, StartGameButton } from '@/components/game/GameRoom';
import { InviteLink, LobbyLive } from '@/components/LobbyClient';
import { PageSkeleton } from '@/components/PageHeader';
import { RoomCode } from '@/components/RoomCode';
import { SetupNotice } from '@/components/SetupNotice';
import { SubmitButton } from '@/components/SubmitButton';
import { Equalizer } from '@/components/ui/Equalizer';
import { requireUser } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { playlistOptions } from '@/lib/playlistOptions';
import { getRoomView } from '@/lib/rooms';

export const metadata: Metadata = { title: 'Lobby' };

async function Lobby({ params }: { params: PageProps<'/room/[code]'>['params'] }) {
  const { code: raw } = await params;
  const code = parseRoomCode(raw) ?? raw.toUpperCase();
  const user = await requireUser(`/join/${code}`);
  const room = await getRoomView(user, code);

  if (!room) {
    return (
      <div className="mx-auto max-w-xl space-y-5">
        <Equalizer mode="off" bars={10} height="2rem" barWidth="0.3rem" bottom />
        <h1 className="text-4xl font-bold sm:text-5xl">You’re not in this room</h1>
        <p className="text-muted">The room may have closed, or you left or were removed. You can try joining again with its code.</p>
        <Link href={`/join/${code}`} className="btn btn-primary">
          Join {code}
        </Link>
      </div>
    );
  }

  const isHost = room.you?.userId === room.hostUserId;
  const act = lobbyAction.bind(null, room.code);
  const s = room.settings;
  const readyCount = room.players.filter((p) => p.isReady).length;
  const waitingFor = room.players.filter((p) => !p.isReady).map((p) => p.displayName);
  const options = isHost && room.phase === 'lobby' ? await playlistOptions(user) : [];

  return (
    <GameRoom
      code={room.code}
      initialPhase={room.phase === 'closed' ? 'lobby' : room.phase}
      userId={user.id}
      leaveAction={leaveRoomAction.bind(null, room.code)}
    >
      <div className="space-y-8">
        <LobbyLive roomId={room.id} />

        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[1.45fr_1fr] lg:items-start">
          <section aria-label="Room code" className="card space-y-6 p-6 sm:p-8 lg:col-start-1 lg:row-start-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="eyebrow">
                <span className="pulse-dot" aria-hidden />
                Lobby open
              </p>
              <span className="chip">
                <Users aria-hidden className="size-3.5" />
                {room.players.length} of {ROOM_LIMITS.maxPlayers} players
              </span>
            </div>
            <div className="space-y-3">
              <h1 className="text-2xl font-bold sm:text-3xl">Share this code</h1>
              <RoomCode code={room.code} size="lg" />
            </div>
            <InviteLink code={room.code} />
          </section>

          <section aria-label="Start" className="card space-y-4 p-6 lg:col-start-2 lg:row-start-1">
            <div className="space-y-1">
              <h2 className="text-xl font-bold">{isHost ? 'You’re the host' : 'Get ready'}</h2>
              <p className="text-sm text-muted">
                {isHost ? 'Start when everyone has marked themselves ready.' : 'The host starts the game once everyone is ready.'}
              </p>
            </div>
            {isHost ? (
              <StartGameButton waitingFor={waitingFor} />
            ) : (
              <form action={act}>
                <input type="hidden" name="intent" value={room.you?.isReady ? 'unready' : 'ready'} />
                <SubmitButton className={`btn btn-lg w-full ${room.you?.isReady ? 'btn-secondary' : 'btn-primary'}`} pendingText="Saving…">
                  {room.you?.isReady ? (
                    'I’m not ready'
                  ) : (
                    <>
                      <Check aria-hidden className="size-5" />
                      I’m ready
                    </>
                  )}
                </SubmitButton>
              </form>
            )}
            <form action={act}>
              <input type="hidden" name="intent" value="leave" />
              <SubmitButton className="btn btn-ghost w-full" pendingText="Leaving…">
                <LogOut aria-hidden className="size-4" />
                Leave room
              </SubmitButton>
            </form>
          </section>

          <section aria-labelledby="players" className="space-y-4 lg:col-start-1 lg:row-start-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="players" className="text-2xl font-bold">
                Players
              </h2>
              <span className="text-sm text-muted">
                {room.players.length} of {ROOM_LIMITS.maxPlayers}, {readyCount} ready
              </span>
            </div>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {room.players.map((p, i) => (
                <li
                  key={p.id}
                  className={`pop-in relative flex flex-col items-center gap-3 rounded-[var(--radius-card)] p-4 pt-5 text-center transition-colors ${
                    p.isReady ? 'bg-surface ring-1 ring-lime/40' : 'bg-surface ring-1 ring-white/5'
                  }`}
                  style={{ '--i': i } as CSSProperties}
                >
                  <span className="relative">
                    <Avatar
                      name={p.displayName}
                      color={p.avatarColor}
                      size={56}
                      className={p.userId === user.id ? 'ring-2 ring-lilac ring-offset-2 ring-offset-surface' : ''}
                    />
                    {p.isHost ? (
                      <span className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full bg-lilac text-ink" title="Host">
                        <Crown aria-label="Host" className="size-3.5" />
                      </span>
                    ) : null}
                  </span>
                  <span className="w-full min-w-0">
                    <span className="block truncate font-display font-bold">{p.displayName}</span>
                    <span className="block text-xs text-muted">
                      {p.isHost ? 'Host' : 'Player'}
                      {p.userId === user.id ? ' · you' : ''}
                    </span>
                  </span>
                  {p.isReady ? (
                    <span className="chip bg-lime/12 text-lime">
                      <Check aria-hidden className="size-3.5" /> Ready
                    </span>
                  ) : (
                    <span className="chip">
                      Not ready
                      <span className="dots" aria-hidden>
                        <span>.</span>
                        <span>.</span>
                        <span>.</span>
                      </span>
                    </span>
                  )}
                  {isHost && !p.isHost ? (
                    <form action={act} className="absolute top-2 right-2">
                      <input type="hidden" name="intent" value="kick" />
                      <input type="hidden" name="playerId" value={p.id} />
                      <button
                        type="submit"
                        className="btn btn-ghost btn-sm btn-icon size-8 min-h-8 hover:text-danger"
                        aria-label={`Remove ${p.displayName}`}
                        title="Remove from room"
                      >
                        <UserX aria-hidden className="size-4" />
                      </button>
                    </form>
                  ) : null}
                </li>
              ))}
              {room.players.length < ROOM_LIMITS.maxPlayers ? (
                <li className="card card-dashed flex flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted">
                  <Equalizer mode="idle" bars={5} height="1.75rem" barWidth="0.28rem" gap="0.22rem" />
                  Waiting for friends to join
                </li>
              ) : null}
            </ul>
          </section>

          <section aria-labelledby="game-settings" className="card space-y-4 p-6 lg:col-start-2 lg:row-start-2">
            <h2 id="game-settings" className="eyebrow">
              The game
            </h2>
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface-2 text-lime">
                <ListMusic aria-hidden className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm text-muted">Playlist</p>
                <p className="font-display font-bold">
                  {room.playlist ? (
                    <>
                      {room.playlist.title} <span className="font-sans font-normal text-muted">({room.playlist.playableCount} playable songs)</span>
                    </>
                  ) : (
                    <span className="text-danger">The playlist was deleted. The host needs to pick another.</span>
                  )}
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-2">
              {(
                [
                  ['Mode', MODES[s.mode].name],
                  ['Answers', ANSWER_FORMAT_INFO[s.answerFormat].name],
                  ['Rounds', String(s.rounds)],
                  ['Clip', `${s.snippetSec} seconds`],
                  ['Time to answer', `${s.roundSec} seconds`],
                  ['Bonuses', [s.speedBonus && 'Speed', s.streaks && 'Streaks'].filter(Boolean).join(' and ') || 'None'],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded-xl bg-ink-2 px-3 py-2.5">
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {isHost && room.phase === 'lobby' ? (
          <details className="card group p-5 sm:p-7">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 marker:hidden [&::-webkit-details-marker]:hidden">
              <span>
                <span className="block font-display text-xl font-bold">Change the game</span>
                <span className="text-sm text-muted">Playlist, mode, rounds and timing</span>
              </span>
              <ChevronDown aria-hidden className="size-5 text-muted transition-transform duration-300 group-open:rotate-180" />
            </summary>
            <div className="mt-6 border-t border-line pt-6">
              <GameSettingsForm
                action={updateRoomAction.bind(null, room.code)}
                playlists={options}
                initial={s}
                initialPlaylistId={room.playlist?.id}
                submitLabel="Save changes"
                pendingLabel="Saving…"
              />
            </div>
          </details>
        ) : null}
      </div>
    </GameRoom>
  );
}

export default function RoomPage(props: PageProps<'/room/[code]'>) {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  return (
    <Suspense fallback={<PageSkeleton blocks={2} />}>
      <Lobby params={props.params} />
    </Suspense>
  );
}
