import { ANSWER_FORMAT_INFO, MODES, ROOM_LIMITS, parseRoomCode } from '@gts/core';
import { Check, Crown, LogOut, UserX } from 'lucide-react';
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
      <div className="max-w-xl space-y-4">
        <h1 className="text-3xl font-extrabold">You’re not in this room</h1>
        <p className="text-haze">The room may have closed, or you left or were removed. You can try joining again with its code.</p>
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
      <div className="space-y-10">
        <LobbyLive roomId={room.id} />

        <section className="grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-start">
          <div className="space-y-6">
            <div className="space-y-3">
              <p className="text-haze">Room code</p>
              <RoomCode code={room.code} size="lg" />
            </div>
            <InviteLink code={room.code} />

            <dl className="panel grid grid-cols-2 gap-x-6 gap-y-4 p-5 sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-3">
                <dt className="text-sm text-dim">Playlist</dt>
                <dd className="font-semibold">
                  {room.playlist ? (
                    <>
                      {room.playlist.title} <span className="font-normal text-haze">({room.playlist.playableCount} playable songs)</span>
                    </>
                  ) : (
                    <span className="text-coral">The playlist was deleted. The host needs to pick another.</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-dim">Mode</dt>
                <dd className="font-semibold">{MODES[s.mode].name}</dd>
              </div>
              <div>
                <dt className="text-sm text-dim">Answers</dt>
                <dd className="font-semibold">{ANSWER_FORMAT_INFO[s.answerFormat].name}</dd>
              </div>
              <div>
                <dt className="text-sm text-dim">Rounds</dt>
                <dd className="font-semibold">{s.rounds}</dd>
              </div>
              <div>
                <dt className="text-sm text-dim">Clip</dt>
                <dd className="font-semibold">{s.snippetSec} seconds</dd>
              </div>
              <div>
                <dt className="text-sm text-dim">Time to answer</dt>
                <dd className="font-semibold">{s.roundSec} seconds</dd>
              </div>
              <div>
                <dt className="text-sm text-dim">Bonuses</dt>
                <dd className="font-semibold">{[s.speedBonus && 'Speed', s.streaks && 'Streaks'].filter(Boolean).join(' and ') || 'None'}</dd>
              </div>
            </dl>
          </div>

          <section aria-labelledby="players" className="panel p-5">
            <div className="mb-4 flex items-baseline justify-between">
              <h2 id="players" className="text-xl font-bold">
                Players
              </h2>
              <span className="text-sm text-haze">
                {room.players.length} of {ROOM_LIMITS.maxPlayers}, {readyCount} ready
              </span>
            </div>
            <ul className="space-y-1">
              {room.players.map((p, i) => (
                <li
                  key={p.id}
                  className="pop-in flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-white/[0.03]"
                  style={{ '--i': i } as CSSProperties}
                >
                  <Avatar name={p.displayName} color={p.avatarColor} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate font-semibold">
                      {p.displayName}
                      {p.isHost ? <Crown aria-label="Host" className="size-4 shrink-0 text-amber" /> : null}
                      {p.userId === user.id ? <span className="text-sm font-normal text-dim">(you)</span> : null}
                    </span>
                  </span>
                  {p.isReady ? (
                    <span className="chip bg-mint/10 text-mint">
                      <Check aria-hidden className="size-3.5" /> Ready
                    </span>
                  ) : (
                    <span className="chip">Not ready</span>
                  )}
                  {isHost && !p.isHost ? (
                    <form action={act}>
                      <input type="hidden" name="intent" value="kick" />
                      <input type="hidden" name="playerId" value={p.id} />
                      <button type="submit" className="btn btn-ghost btn-sm px-2" aria-label={`Remove ${p.displayName}`} title="Remove from room">
                        <UserX aria-hidden className="size-4" />
                      </button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>

            <div className="mt-5 space-y-3 border-t border-plum-line pt-5">
              {isHost ? (
                <StartGameButton waitingFor={waitingFor} />
              ) : (
                <form action={act}>
                  <input type="hidden" name="intent" value={room.you?.isReady ? 'unready' : 'ready'} />
                  <SubmitButton className={`btn w-full ${room.you?.isReady ? 'btn-secondary' : 'btn-primary'}`} pendingText="Saving…">
                    {room.you?.isReady ? 'I’m not ready' : 'I’m ready'}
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
            </div>
          </section>
        </section>

        {isHost && room.phase === 'lobby' ? (
          <details className="panel group p-5 sm:p-6">
            <summary className="cursor-pointer list-none text-xl font-bold marker:hidden">
              Change the game
              <span className="ml-2 text-sm font-normal text-haze group-open:hidden">Playlist, mode, rounds and timing</span>
            </summary>
            <div className="mt-6">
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
