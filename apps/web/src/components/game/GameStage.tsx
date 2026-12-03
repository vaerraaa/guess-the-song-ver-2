'use client';
import { type GameView, type PlayerView, type QuestionView, REVEAL_MS, ROUND_LEAD_IN_MS } from '@gts/core';
import { Check, Crown, Headphones, LogOut, Play, Volume1, Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import Link from 'next/link';
import { type CSSProperties, type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { useGame } from './GameRoom';
import { type SnippetState, useSnippet } from './useSnippet';

const LETTERS = ['A', 'B', 'C', 'D'];
type Snippet = ReturnType<typeof useSnippet>;

/** Re-renders every `ms` with the current server time. */
function useServerClock(serverNow: () => number, ms = 200) {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(id);
  }, [serverNow, ms]);
  return now;
}

const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function GameStage({ userId, leaveAction }: { userId: string; leaveAction: () => Promise<void> }) {
  const { view, status, serverNow } = useGame();
  const now = useServerClock(serverNow);
  // The audio lives here, above the round and final screens, so the last song can fade out
  // gently when the results appear instead of cutting off.
  const answered = Boolean(view?.you.answer) || !view?.you.playerId;
  // During the reveal the song winds down so it's silent as the next clip starts (the reveal's end
  // plus the short lead-in), or, after the last round, as the final scores appear.
  const fadeOutBy =
    view?.phase === 'reveal' && view.phaseEndsAt !== null ? view.phaseEndsAt + (view.round >= view.totalRounds ? 0 : ROUND_LEAD_IN_MS) : null;
  const snippet = useSnippet(view?.question ?? null, serverNow, { unlimited: view?.phase !== 'question' || answered, fadeOutBy });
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
          <RoundPanel view={view} now={now} snippet={snippet} answered={answered} />
          <Scoreboard view={view} userId={userId} leaveAction={leaveAction} />
        </div>
      )}
    </div>
  );
}

// ---- a round ---------------------------------------------------------------------------------

/**
 * A bar that empties from `from` to `to` (server time). The browser animates it, so it moves
 * smoothly; the offset is worked out once, when it appears, from the server clock.
 */
function DrainBar({ from, to, className }: { from: number; to: number; className: string }) {
  const { serverNow } = useGame();
  const [style] = useState(() => ({ '--dur': `${Math.max(1, to - from)}ms`, '--delay': `${from - serverNow()}ms` }) as CSSProperties);
  return <div className={`drain-bar ${className}`} style={style} />;
}

function RoundPanel({ view, now, snippet, answered }: { view: GameView; now: number; snippet: Snippet; answered: boolean }) {
  const q = view.question;
  if (!q) return null;
  const revealing = view.phase === 'reveal';
  const beforeStart = now < q.startsAt;
  const left = Math.max(0, q.endsAt - Math.max(now, q.startsAt));
  const revealEnds = view.phaseEndsAt ?? now;

  return (
    <section aria-labelledby="round-title" className="panel overflow-hidden">
      <div className="h-1.5 overflow-hidden bg-plum-line/60" aria-hidden>
        {revealing ? (
          <DrainBar key={`reveal-${q.number}`} from={revealEnds - REVEAL_MS} to={revealEnds} className="bg-violet/70" />
        ) : (
          <DrainBar key={`round-${q.number}`} from={q.startsAt} to={q.endsAt} className="drain-round bg-amber" />
        )}
      </div>

      <div className="space-y-6 p-5 sm:p-7">
        <header className="flex items-baseline justify-between gap-4">
          <div key={q.number} className="rise">
            <h1 id="round-title" className="text-2xl font-extrabold sm:text-3xl">
              Round {q.number} <span className="text-haze">of {view.totalRounds}</span>
            </h1>
            {view.playlistTitle ? <p className="text-sm text-dim">{view.playlistTitle}</p> : null}
          </div>
          <p
            className={`font-display text-3xl font-extrabold tabular-nums transition-colors duration-300 ${left < (q.endsAt - q.startsAt) / 4 ? 'text-coral' : ''}`}
            aria-label={revealing || beforeStart ? undefined : `${Math.ceil(left / 1000)} seconds left`}
          >
            {revealing || beforeStart ? '' : Math.ceil(left / 1000)}
          </p>
        </header>

        {revealing && view.reveal ? (
          <>
            <RevealCard key={q.number} view={view} />
            <NowPlaying snippet={snippet} />
          </>
        ) : (
          <Listening
            first={q.number === 1}
            beforeStart={beforeStart}
            answered={answered}
            snippet={snippet}
            clipOver={!answered && now >= q.startsAt + q.audio.snippetSec * 1000}
          />
        )}

        <AnswerArea view={view} q={q} locked={beforeStart || revealing} />
      </div>
    </section>
  );
}

function Listening({
  first,
  beforeStart,
  answered,
  snippet,
  clipOver,
}: {
  first: boolean;
  beforeStart: boolean;
  answered: boolean;
  snippet: Snippet;
  clipOver: boolean;
}) {
  // The moment between rounds: no countdown, the bars just breathe while the next clip loads.
  if (beforeStart) {
    return (
      <div className="flex flex-col items-center gap-4 py-4" role="status" aria-live="polite">
        <Equalizer mode="idle" />
        <p className="text-haze">{first ? 'Here comes the first song…' : 'Next song…'}</p>
      </div>
    );
  }
  const message = clipOver
    ? 'Clip over. Last chance to answer.'
    : answered && snippet.state === 'playing'
      ? 'Locked in. Enjoy the rest of the song.'
      : snippetMessage(snippet.state);
  return (
    <div className="flex flex-col items-center gap-4 py-4">
      <Equalizer mode={snippet.state === 'playing' && !clipOver ? 'on' : 'off'} />
      <p className="text-haze" role="status" aria-live="polite">
        {message}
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

/** Under the reveal: the song keeps going until the next round starts. */
function NowPlaying({ snippet }: { snippet: Snippet }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 sm:justify-start">
      <span className="flex items-center gap-2 text-sm text-haze">
        <Equalizer mode={snippet.state === 'playing' ? 'on' : 'off'} small />
        {snippet.state === 'playing' ? 'Still playing' : snippet.state === 'blocked' ? 'Sound paused' : ''}
      </span>
      {snippet.state === 'blocked' ? (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void snippet.resume()}>
          <Play aria-hidden className="size-4" /> Play the song
        </button>
      ) : null}
      <VolumeControl volume={snippet.volume} onChange={snippet.setVolume} />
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

function Equalizer({ mode, small = false }: { mode: 'on' | 'off' | 'idle'; small?: boolean }) {
  const bars = small ? 4 : 7;
  return (
    <div className={`eq ${small ? 'eq-sm' : ''} ${mode === 'on' ? 'eq-on' : mode === 'idle' ? 'eq-idle' : ''}`} aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} style={{ animationDelay: mode === 'on' ? `${(i * 137) % 600}ms` : undefined, '--i': i } as CSSProperties} />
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
  return q.format === 'choice' && q.options ? <ChoiceAnswers view={view} q={q} locked={locked} /> : <TypedAnswer view={view} q={q} locked={locked} />;
}

/** The faces of everyone who picked an option, popping in one after another. */
function PickedBy({ players }: { players: PlayerView[] }) {
  const shown = players.slice(0, 4);
  const names = players.map((p) => p.name);
  const label = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return (
    <span className="flex shrink-0 items-center" title={names.join(', ')}>
      <span className="sr-only">Picked by {label}.</span>
      <span className="flex -space-x-2" aria-hidden>
        {shown.map((p, i) => (
          <span key={p.id} className="pop-in rounded-full ring-2 ring-plum-raised" style={{ '--i': i + 3 } as CSSProperties}>
            <Avatar name={p.name} color={p.avatarColor} size={24} />
          </span>
        ))}
      </span>
      {players.length > shown.length ? (
        <span className="pop-in ml-1.5 text-xs font-semibold text-haze" style={{ '--i': 7 } as CSSProperties} aria-hidden>
          +{players.length - shown.length}
        </span>
      ) : null}
    </span>
  );
}

/** What a player answered, for the scoreboard during the reveal: bold and bright, so it stands out. */
function PickLabel({ pick }: { pick: PlayerView['pick'] }) {
  if (!pick) return <>No answer</>;
  return (
    <span className="font-bold text-paper">{pick.choice !== undefined ? `Picked ${LETTERS[pick.choice] ?? '?'}` : `“${pick.guess ?? ''}”`}</span>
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
          // Once the answer is out, who went for this option (the server only says during the reveal).
          const pickers = correct !== undefined ? view.players.filter((p) => p.pick?.choice === i) : [];
          const tone =
            correct !== undefined
              ? isCorrect
                ? 'answer-right'
                : isMine
                  ? 'answer-wrong'
                  : pickers.length
                    ? 'opacity-70'
                    : 'opacity-40'
              : isMine
                ? 'answer-picked'
                : '';
          return (
            // Keyed by round, so each round's answers are dealt in afresh.
            <li key={`${q.number}-${i}`} className="deal-in" style={{ '--i': i } as CSSProperties}>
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
                {pickers.length ? <PickedBy players={pickers} /> : null}
                {correct !== undefined && isCorrect ? <Check aria-label="Right answer" className="pop-in size-5 shrink-0 text-mint" /> : null}
                {correct !== undefined && isMine && !isCorrect ? <X aria-label="Your answer" className="pop-in size-5 shrink-0 text-coral" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="min-h-5 text-sm text-dim" aria-live="polite">
        {correct === undefined && chosen !== undefined
          ? 'Locked in. Waiting for the others…'
          : !locked && chosen === undefined
            ? 'Press 1 to 4, or tap an answer.'
            : ''}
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
      <p className="pop-in rounded-xl bg-white/[0.04] px-4 py-3" aria-live="polite">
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
    <form key={q.number} onSubmit={submit} className="rise flex gap-2">
      <label htmlFor="guess" className="sr-only">
        Song title
      </label>
      <input
        id="guess"
        className="input flex-1 text-lg"
        placeholder="Type the song title"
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

function RevealCard({ view }: { view: GameView }) {
  const r = view.reveal!;
  const result = view.you.result;
  const last = view.round >= view.totalRounds;
  return (
    <div className="flex flex-col items-center gap-5 py-2 text-center sm:flex-row sm:text-left" role="status" aria-live="polite">
      {r.artworkUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- artwork from the preview provider's CDN
        <img src={r.artworkUrl} alt="" width={112} height={112} className="reveal-art size-28 shrink-0 rounded-2xl object-cover shadow-lg" />
      ) : (
        <span className="reveal-art grid size-28 shrink-0 place-items-center rounded-2xl bg-plum-raised">
          <Headphones aria-hidden className="size-10 text-dim" />
        </span>
      )}
      <div className="rise min-w-0 flex-1 space-y-1" style={{ '--delay': '90ms' } as CSSProperties}>
        <p className="text-sm text-haze">It was</p>
        <p className="font-display text-2xl leading-tight font-extrabold sm:text-3xl">{r.title}</p>
        <p className="text-haze">by {r.artist}</p>
      </div>
      <div className="shrink-0 space-y-1 sm:text-right">
        {result ? (
          <p className={`points-pop font-display text-3xl font-extrabold ${result.correct ? 'text-mint' : 'text-coral'}`}>
            {result.correct ? `+${result.points}` : 'Missed'}
          </p>
        ) : null}
        <p className="text-sm text-dim">{last ? 'Final scores coming up' : 'Next round coming up'}</p>
      </div>
    </div>
  );
}

// ---- scoreboard ------------------------------------------------------------------------------

/**
 * Rows glide to their new places when the order changes (FLIP: measure, then animate from the
 * old position). Keyed on the order, so it only runs when someone overtakes someone.
 */
function useFlip<T extends HTMLElement>(order: string) {
  const ref = useRef<T>(null);
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const animate = !prefersReducedMotion();
    const next = new Map<string, number>();
    for (const child of Array.from(list.children) as HTMLElement[]) {
      const id = child.dataset.flip;
      if (!id) continue;
      const top = child.offsetTop;
      next.set(id, top);
      const before = tops.current.get(id);
      if (animate && before !== undefined && before !== top) {
        child.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], {
          duration: 560,
          easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
        });
      }
    }
    tops.current = next;
  }, [order]);
  return ref;
}

/** A number that counts up (or down) to its new value instead of jumping. */
function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);
  useEffect(() => {
    const start = shownRef.current;
    if (start === value) return;
    const duration = prefersReducedMotion() ? 0 : 700;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(t) {
      const p = duration ? Math.min(1, (t - t0) / duration) : 1;
      const n = Math.round(start + (value - start) * (1 - (1 - p) ** 3));
      shownRef.current = n;
      setShown(n);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={className}>{shown}</span>;
}

function Scoreboard({ view, userId, leaveAction }: { view: GameView; userId: string; leaveAction: () => Promise<void> }) {
  const revealing = view.phase === 'reveal';
  const answered = view.players.filter((p) => p.answered && p.active).length;
  const playing = view.players.filter((p) => p.active).length;
  const list = useFlip<HTMLOListElement>(view.players.map((p) => p.id).join());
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
      <ol ref={list} className="space-y-1">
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
    <li
      data-flip={p.id}
      className={`flex items-center gap-3 rounded-xl px-2 py-2 transition-colors duration-300 ${you ? 'bg-white/[0.05]' : ''} ${p.active ? '' : 'opacity-50'}`}
    >
      <span className="w-5 text-right text-sm text-dim tabular-nums">{place}</span>
      <Avatar name={p.name} color={p.avatarColor} size={32} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate font-semibold">
          {p.name}
          {host ? <Crown aria-label="Host" className="size-3.5 shrink-0 text-amber" /> : null}
          {you ? <span className="text-sm font-normal text-dim">(you)</span> : null}
        </span>
        <span className="block truncate text-xs text-dim">
          {!p.active ? (
            'Left the game'
          ) : !p.connected ? (
            'Reconnecting…'
          ) : revealing && p.pick !== undefined ? (
            <PickLabel pick={p.pick} />
          ) : p.streak >= 2 ? (
            `${p.streak} in a row`
          ) : (
            ' '
          )}
        </span>
      </span>
      {revealing && p.lastRound ? (
        <span className={`pop-in text-sm font-semibold tabular-nums ${p.lastRound.correct ? 'text-mint' : 'text-dim'}`}>
          {p.lastRound.correct ? `+${p.lastRound.points}` : '+0'}
        </span>
      ) : !revealing && p.answered ? (
        <Check aria-label="Answered" className="pop-in size-4 text-mint" />
      ) : null}
      <AnimatedNumber value={p.score} className="w-14 text-right font-display font-bold tabular-nums" />
    </li>
  );
}

// ---- results ---------------------------------------------------------------------------------

const CONFETTI_COLOURS = ['var(--color-amber)', 'var(--color-violet)', 'var(--color-mint)', 'var(--color-coral)', 'var(--color-paper)'];
/** Fixed, pseudo-random pieces (the same on every render, so nothing shifts). */
const CONFETTI = Array.from({ length: 40 }, (_, i) => {
  const r = (n: number) => (Math.sin(i * 127.1 + n * 311.7) * 43758.5453) % 1;
  const rand = (n: number) => Math.abs(r(n));
  return {
    '--left': `${(rand(1) * 100).toFixed(1)}%`,
    '--x': `${((rand(2) - 0.5) * 30).toFixed(1)}vw`,
    '--r': `${Math.round((rand(3) - 0.5) * 1440)}deg`,
    '--t': `${(1.8 + rand(4) * 1.6).toFixed(2)}s`,
    '--d': `${Math.round(rand(5) * 500)}ms`,
    '--c': CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
  } as CSSProperties;
});

function Confetti() {
  return (
    <div className="confetti" aria-hidden>
      {CONFETTI.map((style, i) => (
        <span key={i} style={style} />
      ))}
    </div>
  );
}

function FinalScreen({ view, isHost, leaveAction }: { view: GameView; isHost: boolean; leaveAction: () => Promise<void> }) {
  const { send, error } = useGame();
  const [restarting, setRestarting] = useState(false);
  const standings = view.standings ?? [];
  const winners = standings.filter((s) => s.won);
  const mine = standings.find((s) => s.playerId === view.you.playerId);

  return (
    <section aria-labelledby="final-title" className="mx-auto max-w-3xl space-y-8">
      {winners.length ? <Confetti /> : null}
      <div className="space-y-4 text-center">
        <p className="rise text-haze">{view.playlistTitle ? `${view.playlistTitle}, ${view.totalRounds} rounds` : `${view.totalRounds} rounds`}</p>
        <h1 id="final-title" className="points-pop text-4xl font-extrabold sm:text-5xl">
          {winners.length === 0
            ? 'Nobody scored this time'
            : winners.length === 1
              ? winners[0]!.playerId === view.you.playerId
                ? 'You won!'
                : `${winners[0]!.name} wins!`
              : `It’s a tie: ${winners.map((w) => w.name).join(' and ')}`}
        </h1>
        {mine ? (
          <p className="rise text-lg text-haze" style={{ '--delay': '250ms' } as CSSProperties}>
            You finished {ordinal(mine.rank)} with {mine.score} points, {mine.correct} of {view.totalRounds} right.
          </p>
        ) : null}
      </div>

      <ol className="panel divide-y divide-plum-line/70">
        {standings.map((s, i) => (
          <li
            key={s.playerId}
            className={`pop-in flex items-center gap-4 px-5 py-4 ${s.playerId === view.you.playerId ? 'bg-white/[0.04]' : ''}`}
            style={{ '--i': i + 4 } as CSSProperties}
          >
            <span className={`key answer-key ${s.rank === 1 && s.won ? 'key-drop' : 'key-empty'}`} aria-label={`${ordinal(s.rank)} place`}>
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

      <div className="rise flex flex-col items-center gap-3 sm:flex-row sm:justify-center" style={{ '--delay': '400ms' } as CSSProperties}>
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
