'use client';
import { Loader2, Play } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, createContext, use, useEffect, useRef, useState } from 'react';
import { Equalizer } from '../ui/Equalizer';
import { GameStage } from './GameStage';
import { type GameConnection, useGameConnection } from './useGameConnection';

const GameContext = createContext<GameConnection | null>(null);

export function useGame(): GameConnection {
  const ctx = use(GameContext);
  if (!ctx) throw new Error('useGame must be used inside <GameRoom>.');
  return ctx;
}

/**
 * Holds the room's game-server connection. Shows the lobby (server-rendered `children`) until a
 * game is running, then the live game. The same instance stays mounted across lobby refreshes,
 * so the connection survives them.
 */
export function GameRoom({
  code,
  initialPhase,
  userId,
  leaveAction,
  children,
}: {
  code: string;
  initialPhase: 'lobby' | 'playing' | 'finished';
  userId: string;
  leaveAction: () => Promise<void>;
  children: ReactNode;
}) {
  const game = useGameConnection(code);
  const router = useRouter();
  const phase = game.view?.phase;
  const previous = useRef(phase);

  // Back in the lobby (host chose "Play again"), removed, or room closed: re-render from the server.
  useEffect(() => {
    if (previous.current && previous.current !== 'lobby' && phase === 'lobby') router.refresh();
    previous.current = phase;
  }, [phase, router]);
  useEffect(() => {
    if (game.gone) router.refresh();
  }, [game.gone, router]);

  let content: ReactNode = children;
  if (game.view && game.view.phase !== 'lobby') {
    content = <GameStage userId={userId} leaveAction={leaveAction} />;
  } else if (!game.view && initialPhase !== 'lobby') {
    content = <Joining status={game.status} message={game.error?.message} />;
  }
  return <GameContext value={game}>{content}</GameContext>;
}

function Joining({ status, message }: { status: GameConnection['status']; message?: string }) {
  return (
    <div className="grid min-h-[50vh] place-items-center text-center" role="status">
      <div className="flex max-w-sm flex-col items-center gap-4">
        {status === 'failed' ? (
          <Equalizer mode="off" bars={7} height="3rem" barWidth="0.4rem" bottom color="var(--color-danger)" />
        ) : (
          <Equalizer mode="idle" bars={7} height="3rem" barWidth="0.4rem" />
        )}
        <p className="font-display text-xl font-bold">{status === 'failed' ? (message ?? 'Couldn’t join the game.') : 'Joining the game…'}</p>
        {status === 'waking' ? <WakingNote /> : null}
      </div>
    </div>
  );
}

function WakingNote() {
  return <p className="text-sm text-muted">Waking up the game server. On the free plan this can take up to a minute after a quiet spell.</p>;
}

/** Shown on the host's lobby. Disabled until the game server is connected and everyone is ready. */
export function StartGameButton({ waitingFor }: { waitingFor: string[] }) {
  const { status, send, error, view } = useGame();
  const [pendingSince, setPendingSince] = useState<number | null>(null);
  const [shownError, setShownError] = useState<number | null>(null);

  // A reply (an error, or the game starting) ends the pending state.
  const lastError = error?.id ?? null;
  if (pendingSince !== null && lastError !== null && lastError !== shownError) {
    setPendingSince(null);
    setShownError(lastError);
  }
  const pending = pendingSince !== null && view?.phase === 'lobby';

  const waiting =
    waitingFor.length === 0
      ? null
      : `Waiting for ${waitingFor.length > 2 ? `${waitingFor.slice(0, 2).join(', ')} and ${waitingFor.length - 2} more` : waitingFor.join(' and ')} to get ready.`;
  const disabled = status !== 'live' || pending || waitingFor.length > 0;

  return (
    <div className="space-y-2">
      <button
        type="button"
        className="btn btn-primary btn-lg w-full"
        disabled={disabled}
        aria-describedby="start-note"
        onClick={() => {
          if (send({ type: 'start' })) {
            setPendingSince(Date.now());
            setShownError(lastError);
          }
        }}
      >
        {pending ? <Loader2 aria-hidden className="size-5 animate-spin" /> : <Play aria-hidden className="size-5 fill-current" />}
        {pending ? 'Starting…' : 'Start game'}
      </button>
      <div id="start-note" className="text-sm" aria-live="polite">
        {error && error.id === shownError && pendingSince === null ? (
          <p className="text-danger">{error.message}</p>
        ) : status === 'waking' ? (
          <WakingNote />
        ) : status === 'connecting' || status === 'reconnecting' ? (
          <p className="text-muted">Connecting to the game server…</p>
        ) : status === 'failed' ? (
          <p className="text-danger">{error?.message ?? 'Couldn’t reach the game server. Reload the page.'}</p>
        ) : waiting ? (
          <p className="text-muted">{waiting}</p>
        ) : (
          <p className="font-semibold text-lime">Everyone’s ready.</p>
        )}
      </div>
    </div>
  );
}
