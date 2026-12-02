'use client';
import type { GameView, PlayerView, QuestionView } from '@gts/core';
import { Check, Crown, Headphones, LogOut, Play, Volume1, Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { useGame } from './GameRoom';
import { type SnippetState, useSnippet } from './useSnippet';

const LETTERS = ['A', 'B', 'C', 'D'];

/** Re-renders every `ms` with the current server time. */
function useServerClock(serverNow: () => number, ms = 200) {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(id);
  }, [serverNow, ms]);
  return now;
}

export function GameStage({ userId, leaveAction }: { userId: string; leaveAction: () => Promise<void> }) {
  const { view, status, serverNow } = useGame();
  const now = useServerClock(serverNow);
  if (!view) return null;
  const isHost = view.hostUserId === userId;

  return (
    <div className="space-y-6">
      {status !== 'live' ? (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-coral/10 px-4 py-2.5 text-sm text-coral">
          <WifiOff aria-hidden className="size-4" />
          Reconnecting to the game… Your answers and score are safe on the server.
        </p>
      ) : null}

      {view.phase === 'final' ? (
        <FinalScreen view={view} isHost={isHost} leaveAction={leaveAction} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
          <RoundPanel view={view} now={now} />
          <Scoreboard view={view} userId={userId} leaveAction={leaveAction} />
        </div>
      )}
    </div>
  );
}

// ---- a round ---------------------------------------------------------------------------------

function RoundPanel({ view, now }: { view: GameView; now: number }) {
  const { serverNow } = useGame();
  const q = view.question;
  const revealing = view.phase === 'reveal';
  const snippet = useSnippet(q, serverNow, view.phase === 'question');
  if (!q) return null;

  const beforeStart = now < q.startsAt;
  const total = q.endsAt - q.startsAt;
  const left = Math.max(0, q.endsAt - Math.max(now, q.startsAt));
  const nextIn = Math.max(0, Math.ceil(((view.phaseEndsAt ?? now) - now) / 1000));

  return (
    <section aria-labelledby="round-title" className="panel overflow-hidden">
      <div className="h-1.5 bg-plum-line/60" aria-hidden>
        <div
          className={`h-full transition-[width] duration-200 ease-linear ${revealing ? 'bg-plum-line' : left / total < 0.25 ? 'bg-coral' : 'bg-amber'}`}
          style={{ width: `${revealing ? 0 : beforeStart ? 100 : (left / total) * 100}%` }}
        />
      </div>

      <div className="space-y-6 p-5 sm:p-7">
        <header className="flex items-baseline justify-between gap-4">
          <div>
            <h1 id="round-title" className="text-2xl font-extrabold sm:text-3xl">
              Round {q.number} <span className="text-haze">of {view.totalRounds}</span>
            </h1>
            {view.playlistTitle ? <p className="text-sm text-dim">{view.playlistTitle}</p> : null}
          </div>
          <p className="font-display text-3xl font-extrabold tabular-nums" aria-label={revealing ? undefined : `${Math.ceil(left / 1000)} seconds left`}>
            {revealing ? '' : beforeStart ? '' : Math.ceil(left / 1000)}
          </p>
        </header>

        {revealing && view.reveal ? (
          <RevealCard view={view} nextIn={nextIn} />
        ) : (
          <Listening beforeStart={beforeStart} countdown={Math.ceil((q.startsAt - now) / 1000)} snippet={snippet} clipOver={now >= q.startsAt + q.audio.snippetSec * 1000} />
        )}

        <AnswerArea view={view} q={q} locked={beforeStart || revealing} />
      </div>
    </section>
  );
}

function Listening({
  beforeStart,
  countdown,
  snippet,
  clipOver,
}: {
  beforeStart: boolean;
  countdown: number;
  snippet: ReturnType<typeof useSnippet>;
  clipOver: boolean;
}) {
  if (beforeStart) {
    return (
      <div className="flex flex-col items-center gap-4 py-6" role="status" aria-live="polite">
        <span className="key key-lg" aria-hidden>
          {Math.max(1, countdown)}
        </span>
        <p className="text-haze">Get ready. The clip starts in {Math.max(1, countdown)}.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-4 py-4">
      <Equalizer playing={snippet.state === 'playing' && !clipOver} />
      <p className="text-haze" role="status" aria-live="polite">
        {clipOver ? 'Clip over. Last chance to answer.' : snippetMessage(snippet.state)}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {snippet.state === 'blocked' && !clipOver ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void snippet.resume()}>
            <Play aria-hidden className="size-4" /> Play the clip
          </button>
        ) : null}
        <VolumeControl volume={snippet.volume} onChange={snippet.setVolume} />
      </div>
    </div>
  );
}

function snippetMessage(state: SnippetState): string {
  switch (state) {
    case 'playing':
      return 'Listen…';
    case 'blocked':
      return 'Your browser paused the sound. Tap to hear the clip.';
    case 'error':
      return 'This clip wouldn’t load. You can still guess.';
    case 'done':
      return 'Clip over. Last chance to answer.';
    default:
      return 'Loading the clip…';
  }
}

function Equalizer({ playing }: { playing: boolean }) {
  return (
    <div className={`eq ${playing ? 'eq-on' : ''}`} aria-hidden>
      {Array.from({ length: 7 }, (_, i) => (
        <span key={i} style={{ animationDelay: `${(i * 137) % 600}ms` }} />
      ))}
    </div>
  );
}

function VolumeControl({ volume, onChange }: { volume: number; onChange: (v: number) => void }) {
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return (
    <label className="flex items-center gap-2 text-sm text-haze">
      <Icon aria-hidden className="size-4" />
      <span className="sr-only">Volume</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        className="w-28 accent-amber"
      />
    </label>
  );
}

function AnswerArea({ view, q, locked }: { view: GameView; q: QuestionView; locked: boolean }) {
  return q.format === 'choice' && q.options ? (
    <ChoiceAnswers view={view} q={q} locked={locked} />
  ) : (
    <TypedAnswer view={view} q={q} locked={locked} />
  );
}

function ChoiceAnswers({ view, q, locked }: { view: GameView; q: QuestionView; locked: boolean }) {
  const { send } = useGame();
  const mine = view.you.answer?.choice;
  const [sent, setSent] = useState<{ round: number; choice: number } | null>(null);
  const chosen = mine ?? (sent?.round === q.number ? sent.choice : undefined);
  const correct = view.reveal?.correctIndex;
  const canAnswer = !locked && chosen === undefined && Boolean(view.you.playerId);

  const pick = (choice: number) => {
    if (!canAnswer) return;
    if (send({ type: 'answer', round: q.number, choice })) setSent({ round: q.number, choice });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = '1234'.indexOf(e.key) >= 0 ? '1234'.indexOf(e.key) : 'abcd'.indexOf(e.key.toLowerCase());
      if (i >= 0 && i < (q.options?.length ?? 0)) pick(i);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="space-y-3">
      <ul className="grid gap-3 sm:grid-cols-2">
        {q.options!.map((o, i) => {
          const isCorrect = correct === i;
          const isMine = chosen === i;
          const tone =
            correct !== undefined
              ? isCorrect
                ? 'answer-right'
                : isMine
                  ? 'answer-wrong'
                  : 'opacity-50'
              : isMine
                ? 'answer-picked'
                : '';
          return (
            <li key={i}>
              <button
                type="button"
                className={`answer ${tone}`}
                disabled={!canAnswer}
                aria-pressed={isMine}
                aria-keyshortcuts={String(i + 1)}
                onClick={() => pick(i)}
              >
                <span className="key answer-key" aria-hidden>
                  {LETTERS[i]}
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate font-semibold">{o.title}</span>
                  <span className="block truncate text-sm text-haze">{o.artist}</span>
                </span>
                {correct !== undefined && isCorrect ? <Check aria-label="Right answer" className="size-5 shrink-0 text-mint" /> : null}
                {correct !== undefined && isMine && !isCorrect ? <X aria-label="Your answer" className="size-5 shrink-0 text-coral" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="min-h-5 text-sm text-dim" aria-live="polite">
        {correct === undefined && chosen !== undefined ? 'Locked in. Waiting for the others…' : !locked && chosen === undefined ? 'Press 1 to 4, or tap an answer.' : ''}
      </p>
    </div>
  );
}

function TypedAnswer({ view, q, locked }: { view: GameView; q: QuestionView; locked: boolean }) {
  const { send } = useGame();
  const [text, setText] = useState('');
  const [sent, setSent] = useState<{ round: number; guess: string } | null>(null);
  const guess = view.you.answer?.guess ?? (sent?.round === q.number ? sent.guess : undefined);
  const revealed = view.phase === 'reveal';
  const canAnswer = !locked && guess === undefined && Boolean(view.you.playerId);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!canAnswer || !value) return;
    if (send({ type: 'answer', round: q.number, guess: value })) {
      setSent({ round: q.number, guess: value });
      setText('');
    }
  };

  if (guess !== undefined) {
    const result = view.you.result;
    return (
      <p className="rounded-xl bg-white/[0.04] px-4 py-3" aria-live="polite">
        You said <strong className="font-semibold">“{guess}”</strong>
        {revealed && result ? (
          <span className={result.correct ? 'text-mint' : 'text-coral'}>{result.correct ? '. Close enough!' : '. Not this time.'}</span>
        ) : (
          <span className="text-dim">. Locked in. Waiting for the others…</span>
        )}
      </p>
    );
  }
  if (revealed) return <p className="text-sm text-dim">You didn’t answer this round.</p>;

  return (
    <form onSubmit={submit} className="flex gap-2">
      <label htmlFor="guess" className="sr-only">
        Song title
      </label>
      <input
        id="guess"
        className="input flex-1 text-lg"
        placeholder={locked ? 'Get ready…' : 'Type the song title'}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={120}
        value={text}
        disabled={!canAnswer}
        onChange={(e) => setText(e.currentTarget.value)}
        ref={(el) => {
          if (el && !locked) el.focus();
        }}
      />
      <button type="submit" className="btn btn-primary" disabled={!canAnswer || !text.trim()}>
        Lock in
      </button>
    </form>
  );
}

function RevealCard({ view, nextIn }: { view: GameView; nextIn: number }) {
  const r = view.reveal!;
  const result = view.you.result;
  const last = view.round >= view.totalRounds;
  return (
    <div className="flex flex-col items-center gap-5 py-2 text-center sm:flex-row sm:text-left" role="status" aria-live="polite">
      {r.artworkUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- artwork from the preview provider's CDN
        <img src={r.artworkUrl} alt="" width={112} height={112} className="size-28 shrink-0 rounded-2xl object-cover shadow-lg" />
      ) : (
        <span className="grid size-28 shrink-0 place-items-center rounded-2xl bg-plum-raised">
          <Headphones aria-hidden className="size-10 text-dim" />
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm text-haze">It was</p>
        <p className="font-display text-2xl leading-tight font-extrabold sm:text-3xl">{r.title}</p>
        <p className="text-haze">by {r.artist}</p>
      </div>
      <div className="shrink-0 space-y-1 sm:text-right">
        {result ? (
          <p className={`font-display text-3xl font-extrabold ${result.correct ? 'text-mint' : 'text-coral'}`}>
            {result.correct ? `+${result.points}` : 'Missed'}
          </p>
        ) : null}
        <p className="text-sm text-dim">{last ? `Final scores in ${nextIn}` : `Next round in ${nextIn}`}</p>
      </div>
    </div>
  );
}

// ---- scoreboard ------------------------------------------------------------------------------

function Scoreboard({ view, userId, leaveAction }: { view: GameView; userId: string; leaveAction: () => Promise<void> }) {
  const revealing = view.phase === 'reveal';
  const answered = view.players.filter((p) => p.answered && p.active).length;
  const playing = view.players.filter((p) => p.active).length;
  return (
    <aside aria-labelledby="scores" className="panel p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="scores" className="text-xl font-bold">
          Scores
        </h2>
        {!revealing ? (
          <span className="text-sm text-haze">
            {answered} of {playing} answered
          </span>
        ) : null}
      </div>
      <ol className="space-y-1">
        {view.players.map((p, i) => (
          <ScoreRow key={p.id} p={p} place={i + 1} you={p.userId === userId} host={p.userId === view.hostUserId} revealing={revealing} />
        ))}
      </ol>
      <form action={leaveAction} className="mt-4 border-t border-plum-line pt-3">
        <button
          type="submit"
          className="btn btn-ghost btn-sm w-full"
          onClick={(e) => {
            if (!window.confirm('Leave this game? Your points so far stay on the scoreboard.')) e.preventDefault();
          }}
        >
          <LogOut aria-hidden className="size-4" /> Leave game
        </button>
      </form>
    </aside>
  );
}

function ScoreRow({ p, place, you, host, revealing }: { p: PlayerView; place: number; you: boolean; host: boolean; revealing: boolean }) {
  return (
    <li className={`flex items-center gap-3 rounded-xl px-2 py-2 ${you ? 'bg-white/[0.05]' : ''} ${p.active ? '' : 'opacity-50'}`}>
      <span className="w-5 text-right text-sm text-dim tabular-nums">{place}</span>
      <Avatar name={p.name} color={p.avatarColor} size={32} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate font-semibold">
          {p.name}
          {host ? <Crown aria-label="Host" className="size-3.5 shrink-0 text-amber" /> : null}
          {you ? <span className="text-sm font-normal text-dim">(you)</span> : null}
        </span>
        <span className="block text-xs text-dim">
          {!p.active ? 'Left the game' : !p.connected ? 'Reconnecting…' : p.streak >= 2 ? `${p.streak} in a row` : ' '}
        </span>
      </span>
      {revealing && p.lastRound ? (
        <span className={`text-sm font-semibold tabular-nums ${p.lastRound.correct ? 'text-mint' : 'text-dim'}`}>
          {p.lastRound.correct ? `+${p.lastRound.points}` : '+0'}
        </span>
      ) : !revealing && p.answered ? (
        <Check aria-label="Answered" className="size-4 text-mint" />
      ) : null}
      <span className="w-14 text-right font-display font-bold tabular-nums">{p.score}</span>
    </li>
  );
}

// ---- results ---------------------------------------------------------------------------------

function FinalScreen({ view, isHost, leaveAction }: { view: GameView; isHost: boolean; leaveAction: () => Promise<void> }) {
  const { send, error } = useGame();
  const [restarting, setRestarting] = useState(false);
  const standings = view.standings ?? [];
  const winners = standings.filter((s) => s.won);
  const mine = standings.find((s) => s.playerId === view.you.playerId);

  return (
    <section aria-labelledby="final-title" className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-4 text-center">
        <p className="text-haze">{view.playlistTitle ? `${view.playlistTitle}, ${view.totalRounds} rounds` : `${view.totalRounds} rounds`}</p>
        <h1 id="final-title" className="text-4xl font-extrabold sm:text-5xl">
          {winners.length === 0
            ? 'Nobody scored this time'
            : winners.length === 1
              ? winners[0]!.playerId === view.you.playerId
                ? 'You won!'
                : `${winners[0]!.name} wins!`
              : `It’s a tie: ${winners.map((w) => w.name).join(' and ')}`}
        </h1>
        {mine ? (
          <p className="text-lg text-haze">
            You finished {ordinal(mine.rank)} with {mine.score} points, {mine.correct} of {view.totalRounds} right.
          </p>
        ) : null}
      </div>

      <ol className="panel divide-y divide-plum-line/70">
        {standings.map((s) => (
          <li key={s.playerId} className={`flex items-center gap-4 px-5 py-4 ${s.playerId === view.you.playerId ? 'bg-white/[0.04]' : ''}`}>
            <span className={`key answer-key ${s.rank === 1 && s.won ? '' : 'key-empty'}`} aria-label={`${ordinal(s.rank)} place`}>
              {s.rank}
            </span>
            <Avatar name={s.name} color={s.avatarColor} size={40} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">
                {s.name}
                {s.playerId === view.you.playerId ? <span className="font-normal text-dim"> (you)</span> : null}
              </span>
              <span className="block text-sm text-dim">
                {s.correct} right{s.bestStreak >= 2 ? `, best streak ${s.bestStreak}` : ''}
              </span>
            </span>
            <span className="font-display text-2xl font-extrabold tabular-nums">{s.score}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
        {isHost ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={restarting}
            onClick={() => {
              if (send({ type: 'playAgain' })) setRestarting(true);
            }}
          >
            <Play aria-hidden className="size-4" />
            {restarting ? 'Opening the lobby…' : 'Play again'}
          </button>
        ) : (
          <p className="text-sm text-haze">The host can start another game from here.</p>
        )}
        <form action={leaveAction}>
          <button type="submit" className="btn btn-ghost">
            <LogOut aria-hidden className="size-4" /> Leave room
          </button>
        </form>
        <Link href="/dashboard" className="btn btn-ghost">
          Back to home
        </Link>
      </div>
      {error && restarting ? <p className="text-center text-sm text-coral">{error.message}</p> : null}
    </section>
  );
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}
