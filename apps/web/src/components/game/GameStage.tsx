'use client';
import { type GameView, type PlayerView, type QuestionView, REVEAL_MS, ROUND_LEAD_IN_MS, type StandingView } from '@gts/core';
import { ArrowDown, ArrowUp, Check, Crown, Headphones, LogOut, Play, Volume1, Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import Link from 'next/link';
import { type CSSProperties, type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Equalizer } from '@/components/ui/Equalizer';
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
    <div className="space-y-5">
      {status !== 'live' ? (
        <p role="status" className="flex items-center gap-2.5 rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <WifiOff aria-hidden className="size-4 shrink-0" />
          Reconnecting to the game… Your answers and score are safe on the server.
        </p>
      ) : null}

      {view.phase === 'final' ? (
        <FinalScreen view={view} isHost={isHost} leaveAction={leaveAction} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_22rem] lg:items-start">
          <RoundPanel view={view} now={now} snippet={snippet} answered={answered} />
          <Scoreboard view={view} userId={userId} leaveAction={leaveAction} />
        </div>
      )}
    </div>
  );
}

// ---- a round ---------------------------------------------------------------------------------

/** The CSS timing for something that runs from `from` to `to` (server time), worked out once. */
function useDrainStyle(from: number, to: number, extra?: Record<string, string>) {
  const { serverNow } = useGame();
  const [style] = useState(() => ({ '--dur': `${Math.max(1, to - from)}ms`, '--delay': `${from - serverNow()}ms`, ...extra }) as CSSProperties);
  return style;
}

/**
 * A bar that empties from `from` to `to` (server time). The browser animates it, so it moves
 * smoothly; the offset is worked out once, when it appears, from the server clock.
 */
function DrainBar({ from, to, className }: { from: number; to: number; className: string }) {
  const style = useDrainStyle(from, to);
  return <div className={`drain-bar ${className}`} style={style} />;
}

const RING_R = 27;
const RING_LEN = 2 * Math.PI * RING_R;

/** Seconds left inside a ring that empties on the same clock as the drain bar. */
function Countdown({ q, left, show }: { q: QuestionView; left: number; show: boolean }) {
  const style = useDrainStyle(q.startsAt, q.endsAt, { '--len': `${RING_LEN}` });
  const seconds = Math.ceil(left / 1000);
  const urgent = left < (q.endsAt - q.startsAt) / 4;
  return (
    <div className="relative grid size-16 shrink-0 place-items-center sm:size-[4.5rem]">
      <svg aria-hidden viewBox="0 0 64 64" className="absolute inset-0 size-full -rotate-90">
        <circle cx="32" cy="32" r={RING_R} fill="none" stroke="var(--color-surface-3)" strokeWidth="5" />
        <circle cx="32" cy="32" r={RING_R} fill="none" strokeWidth="5" strokeLinecap="round" className="ring-drain" style={style} />
      </svg>
      <p
        // A fresh key each second in the last stretch gives the number a little kick.
        key={urgent ? seconds : 'calm'}
        className={`font-display text-2xl font-bold tabular-nums transition-colors duration-300 sm:text-[1.75rem] ${urgent ? 'tick text-danger' : ''}`}
        aria-label={show ? `${seconds} seconds left` : undefined}
      >
        {show ? seconds : <Headphones aria-hidden className="size-6 text-muted" />}
      </p>
    </div>
  );
}

/** One segment per round: done, now, and still to come. */
function RoundProgress({ current, total, revealing }: { current: number; total: number; revealing: boolean }) {
  return (
    <div aria-hidden className="flex max-w-md gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${
            i < current - 1 || (i === current - 1 && revealing) ? 'bg-lime' : i === current - 1 ? 'animate-pulse bg-white' : 'bg-surface-3'
          }`}
        />
      ))}
    </div>
  );
}

function RoundPanel({ view, now, snippet, answered }: { view: GameView; now: number; snippet: Snippet; answered: boolean }) {
  const q = view.question;
  if (!q) return null;
  const revealing = view.phase === 'reveal';
  const beforeStart = now < q.startsAt;
  const left = Math.max(0, q.endsAt - Math.max(now, q.startsAt));
  const revealEnds = view.phaseEndsAt ?? now;

  return (
    <section aria-labelledby="round-title" className="card overflow-hidden">
      <div className="h-1.5 overflow-hidden bg-surface-3" aria-hidden>
        {revealing ? (
          <DrainBar key={`reveal-${q.number}`} from={revealEnds - REVEAL_MS} to={revealEnds} className="bg-lilac" />
        ) : (
          <DrainBar key={`round-${q.number}`} from={q.startsAt} to={q.endsAt} className="drain-round bg-lime" />
        )}
      </div>

      <div className="space-y-6 p-5 sm:p-7">
        <header className="flex items-center justify-between gap-4">
          <div key={q.number} className="round-in min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              {view.playlistTitle ? <p className="eyebrow truncate">{view.playlistTitle}</p> : null}
              <h1 id="round-title" className="text-3xl font-bold sm:text-4xl">
                Round {q.number} <span className="text-muted">of {view.totalRounds}</span>
              </h1>
            </div>
            <RoundProgress current={q.number} total={view.totalRounds} revealing={revealing} />
          </div>
          {revealing ? (
            <span className="chip shrink-0 bg-lilac/15 px-3 py-1.5 text-lilac-soft">{view.round >= view.totalRounds ? 'Last round' : 'Answer'}</span>
          ) : (
            <Countdown key={q.number} q={q} left={left} show={!beforeStart} />
          )}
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
      <div className="flex flex-col items-center gap-4 rounded-2xl bg-ink-2 px-4 py-7" role="status" aria-live="polite">
        <Equalizer mode="idle" bars={28} height="6rem" barWidth="0.45rem" gap="0.3rem" className="max-w-full overflow-hidden" />
        <p className="font-display text-lg font-bold">{first ? 'Here comes the first song…' : 'Next song…'}</p>
      </div>
    );
  }
  const message = clipOver
    ? 'Clip over. Last chance to answer.'
    : answered && snippet.state === 'playing'
      ? 'Locked in. Enjoy the rest of the song.'
      : snippetMessage(snippet.state);
  const playing = snippet.state === 'playing' && !clipOver;
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl bg-ink-2 px-4 py-7">
      <Equalizer mode={playing ? 'on' : 'off'} bars={28} height="6rem" barWidth="0.45rem" gap="0.3rem" className="max-w-full overflow-hidden" />
      <p className={`text-center font-display text-lg font-bold ${playing ? 'text-white' : 'text-muted'}`} role="status" aria-live="polite">
        {message}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {snippet.state === 'blocked' && !clipOver ? (
          <button type="button" className="btn btn-primary" onClick={() => void snippet.resume()}>
            <Play aria-hidden className="size-4 fill-current" /> Play the clip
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
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-2xl bg-ink-2 px-4 py-3 sm:justify-between">
      <span className="flex items-center gap-2.5 text-sm font-semibold text-muted">
        <Equalizer mode={snippet.state === 'playing' ? 'on' : 'off'} bars={5} height="1.25rem" barWidth="0.25rem" gap="0.18rem" bottom />
        {snippet.state === 'playing' ? 'Still playing' : snippet.state === 'blocked' ? 'Sound paused' : ''}
      </span>
      {snippet.state === 'blocked' ? (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void snippet.resume()}>
          <Play aria-hidden className="size-4 fill-current" /> Play the song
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

function VolumeControl({ volume, onChange }: { volume: number; onChange: (v: number) => void }) {
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return (
    <label className="flex items-center gap-2.5 text-sm text-muted">
      <Icon aria-hidden className="size-4" />
      <span className="sr-only">Volume</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        className="range w-28"
        style={{ '--fill': `${Math.round(volume * 100)}%` } as CSSProperties}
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
          <span key={p.id} className="pop-in rounded-full ring-2 ring-surface-2" style={{ '--i': i + 3 } as CSSProperties}>
            <Avatar name={p.name} color={p.avatarColor} size={26} />
          </span>
        ))}
      </span>
      {players.length > shown.length ? (
        <span className="pop-in ml-1.5 text-xs font-semibold text-muted" style={{ '--i': 7 } as CSSProperties} aria-hidden>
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
    <span className="font-bold text-white">{pick.choice !== undefined ? `Picked ${LETTERS[pick.choice] ?? '?'}` : `“${pick.guess ?? ''}”`}</span>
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
                <span className="answer-key" aria-hidden>
                  {LETTERS[i]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-display text-[1.05rem] font-bold">{o.title}</span>
                  <span className="block truncate text-sm text-muted">{o.artist}</span>
                </span>
                {correct === undefined && isMine ? (
                  <span className="pop-in shrink-0 text-xs font-bold tracking-wide text-lilac-soft uppercase" aria-hidden>
                    Locked
                  </span>
                ) : null}
                {pickers.length ? <PickedBy players={pickers} /> : null}
                {correct !== undefined && isCorrect ? <Check aria-label="Right answer" className="pop-in size-6 shrink-0 text-lime" /> : null}
                {correct !== undefined && isMine && !isCorrect ? <X aria-label="Your answer" className="pop-in size-6 shrink-0 text-danger" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="min-h-5 text-center text-sm text-muted sm:text-left" aria-live="polite">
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
    const tone = revealed && result ? (result.correct ? 'bg-lime/10 ring-lime' : 'bg-danger/10 ring-danger') : 'bg-lilac/10 ring-lilac/60';
    return (
      <p className={`pop-in rounded-2xl px-4 py-3.5 ring-2 ${tone}`} aria-live="polite">
        You said <strong className="font-semibold">“{guess}”</strong>
        {revealed && result ? (
          <span className={`font-semibold ${result.correct ? 'text-lime' : 'text-danger'}`}>
            {result.correct ? '. Close enough!' : '. Not this time.'}
          </span>
        ) : (
          <span className="text-muted">. Locked in. Waiting for the others…</span>
        )}
      </p>
    );
  }
  if (revealed) return <p className="text-sm text-muted">You didn’t answer this round.</p>;

  return (
    <form key={q.number} onSubmit={submit} className="rise flex flex-col gap-2 sm:flex-row">
      <label htmlFor="guess" className="sr-only">
        Song title
      </label>
      <input
        id="guess"
        className="input min-h-14 flex-1 text-lg"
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
      <button type="submit" className="btn btn-primary btn-lg" disabled={!canAnswer || !text.trim()}>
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
    <div className="flex flex-col items-center gap-6 py-1 text-center sm:flex-row sm:text-left" role="status" aria-live="polite">
      {/* The record slides out of its sleeve: artwork in front, a spinning disc behind. */}
      <div className="relative shrink-0 pr-12">
        <span aria-hidden className="vinyl vinyl-spin absolute top-2 right-0 size-28" />
        {r.artworkUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- artwork from the preview provider's CDN
          <img
            src={r.artworkUrl}
            alt=""
            width={128}
            height={128}
            className="reveal-art relative size-32 rounded-2xl object-cover shadow-[0_12px_30px_-10px_rgb(0_0_0/0.8)]"
          />
        ) : (
          <span className="reveal-art relative grid size-32 place-items-center rounded-2xl bg-surface-3">
            <Headphones aria-hidden className="size-10 text-muted" />
          </span>
        )}
      </div>
      <div className="rise min-w-0 flex-1 space-y-1" style={{ '--delay': '90ms' } as CSSProperties}>
        <p className="eyebrow">It was</p>
        <p className="font-display text-3xl leading-tight font-bold tracking-tight sm:text-4xl">{r.title}</p>
        <p className="text-lg text-muted">by {r.artist}</p>
      </div>
      <div className="shrink-0 space-y-1 sm:text-right">
        {result ? (
          <p className={`points-pop font-display text-4xl font-bold tabular-nums ${result.correct ? 'text-lime' : 'text-danger'}`}>
            {result.correct ? `+${result.points}` : 'Missed'}
          </p>
        ) : null}
        <p className="text-sm text-muted">{last ? 'Final scores coming up' : 'Next round coming up'}</p>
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

/**
 * Each player's place while the round was open, so the reveal can show who moved up or down.
 * Updated during render when a new round opens (scores only change at the reveal).
 */
function usePlacesBefore(view: GameView): Record<string, number> {
  const [baseline, setBaseline] = useState<{ round: number; places: Record<string, number> }>({ round: -1, places: {} });
  if (view.phase === 'question' && baseline.round !== view.round) {
    setBaseline({ round: view.round, places: Object.fromEntries(view.players.map((p, i) => [p.id, i + 1])) });
  }
  return baseline.round === view.round ? baseline.places : {};
}

function Scoreboard({ view, userId, leaveAction }: { view: GameView; userId: string; leaveAction: () => Promise<void> }) {
  const revealing = view.phase === 'reveal';
  const answered = view.players.filter((p) => p.answered && p.active).length;
  const playing = view.players.filter((p) => p.active).length;
  const list = useFlip<HTMLOListElement>(view.players.map((p) => p.id).join());
  const before = usePlacesBefore(view);
  const leaderScore = view.players[0]?.score ?? 0;
  return (
    <aside aria-labelledby="scores" className="card p-4 sm:p-5">
      <div className="mb-3 flex items-baseline justify-between px-1">
        <h2 id="scores" className="text-xl font-bold">
          Scores
        </h2>
        {!revealing ? (
          <span className="text-sm text-muted tabular-nums">
            {answered} of {playing} answered
          </span>
        ) : null}
      </div>
      <ol ref={list} className="space-y-1.5">
        {view.players.map((p, i) => (
          <ScoreRow
            key={p.id}
            p={p}
            place={i + 1}
            moved={revealing && before[p.id] !== undefined ? before[p.id]! - (i + 1) : 0}
            leader={i === 0 && leaderScore > 0}
            you={p.userId === userId}
            host={p.userId === view.hostUserId}
            revealing={revealing}
          />
        ))}
      </ol>
      <div className="mt-4 border-t border-line pt-3">
        <ConfirmDialog
          triggerClassName="btn btn-ghost btn-sm w-full"
          trigger={
            <>
              <LogOut aria-hidden className="size-4" /> Leave game
            </>
          }
          title="Leave this game?"
          confirmLabel="Leave game"
          pendingText="Leaving…"
          cancelLabel="Keep playing"
          action={leaveAction}
          danger
        >
          Your points so far stay on the scoreboard.
        </ConfirmDialog>
      </div>
    </aside>
  );
}

function ScoreRow({
  p,
  place,
  moved,
  leader,
  you,
  host,
  revealing,
}: {
  p: PlayerView;
  place: number;
  /** Places gained (positive) or lost (negative) this round. */
  moved: number;
  leader: boolean;
  you: boolean;
  host: boolean;
  revealing: boolean;
}) {
  return (
    <li
      data-flip={p.id}
      className={`flex items-center gap-3 rounded-2xl px-2.5 py-2 transition-colors duration-500 ${
        leader ? 'bg-lime/[0.08] ring-1 ring-lime/30' : you ? 'bg-white/[0.04]' : ''
      } ${p.active ? '' : 'opacity-50'}`}
    >
      <span
        className={`grid size-6 shrink-0 place-items-center rounded-full font-display text-xs font-bold tabular-nums ${
          leader ? 'bg-lime text-ink' : 'text-muted'
        }`}
      >
        {place}
      </span>
      <span className="relative shrink-0">
        <Avatar name={p.name} color={p.avatarColor} size={34} className={you ? 'ring-2 ring-lilac ring-offset-2 ring-offset-surface' : ''} />
        {!revealing && p.answered ? (
          <span className="pop-in absolute -right-1 -bottom-1 grid size-[1.125rem] place-items-center rounded-full bg-lime text-ink ring-2 ring-surface">
            <Check aria-label="Answered" className="size-3" strokeWidth={3.5} />
          </span>
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5 font-semibold">
          <span className="truncate">{p.name}</span>
          {host ? <Crown aria-label="Host" className="size-3.5 shrink-0 text-lilac" /> : null}
          {you ? <span className="shrink-0 text-xs font-normal text-muted">(you)</span> : null}
        </span>
        <span className="flex items-center gap-1.5 truncate text-xs text-muted">
          {moved > 0 ? (
            <span className="pop-in inline-flex items-center font-bold text-lime" aria-label={`Up ${moved}`}>
              <ArrowUp aria-hidden className="size-3" />
              {moved}
            </span>
          ) : moved < 0 ? (
            <span className="pop-in inline-flex items-center font-bold text-danger" aria-label={`Down ${-moved}`}>
              <ArrowDown aria-hidden className="size-3" />
              {-moved}
            </span>
          ) : null}
          <span className="truncate">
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
      </span>
      <span className="flex shrink-0 flex-col items-end leading-tight">
        <AnimatedNumber value={p.score} className="font-display text-lg font-bold tabular-nums" />
        {revealing && p.lastRound ? (
          <span className={`pop-in text-xs font-bold tabular-nums ${p.lastRound.correct ? 'text-lime' : 'text-muted'}`}>
            {p.lastRound.correct ? `+${p.lastRound.points}` : '+0'}
          </span>
        ) : null}
      </span>
    </li>
  );
}

// ---- results ---------------------------------------------------------------------------------

const CONFETTI_COLOURS = ['var(--color-lime)', 'var(--color-lilac)', 'var(--color-white)', 'var(--color-warn)', 'var(--color-lime-deep)'];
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

const PODIUM_STEP = ['h-28 sm:h-36 bg-lime text-ink', 'h-20 sm:h-28 bg-surface-3 text-white', 'h-14 sm:h-20 bg-surface-2 text-white'];

/** The top three on steps: second, first, third. */
function Podium({ standings, you }: { standings: StandingView[]; you: string | null }) {
  const top = standings.slice(0, 3);
  const order = [top[1], top[0], top[2]].map((s) => (s ? { s, index: standings.indexOf(s) } : null)).filter((x) => x !== null);
  return (
    <div aria-hidden className="flex items-end justify-center gap-2 sm:gap-4">
      {order.map(({ s, index }) => (
        <div key={s.playerId} className="flex w-24 flex-col items-center gap-2 sm:w-36">
          <div className="pop-in flex flex-col items-center gap-1.5 text-center" style={{ '--i': 6 + (2 - index) * 3 } as CSSProperties}>
            <span className="relative">
              {index === 0 ? <Crown className="absolute -top-5 left-1/2 size-5 -translate-x-1/2 text-lime" /> : null}
              <Avatar
                name={s.name}
                color={s.avatarColor}
                size={index === 0 ? 64 : 52}
                className={s.playerId === you ? 'ring-2 ring-lilac ring-offset-2 ring-offset-ink' : ''}
              />
            </span>
            <span className="w-full truncate font-display text-sm font-bold sm:text-base">{s.name}</span>
            <span className="font-display text-lg font-bold text-lime tabular-nums">{s.score}</span>
          </div>
          <div
            className={`podium-rise grid w-full place-items-start justify-center rounded-t-2xl pt-2 font-display text-3xl font-bold ${PODIUM_STEP[index]}`}
            style={{ '--delay': `${(2 - index) * 180}ms` } as CSSProperties}
          >
            {s.rank}
          </div>
        </div>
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
    <section aria-labelledby="final-title" className="mx-auto max-w-3xl space-y-10">
      {winners.length ? <Confetti /> : null}
      <div className="space-y-4 text-center">
        <p className="rise eyebrow justify-center">
          {view.playlistTitle ? `${view.playlistTitle}, ${view.totalRounds} rounds` : `${view.totalRounds} rounds`}
        </p>
        <h1 id="final-title" className="points-pop text-5xl font-bold sm:text-6xl">
          {winners.length === 0
            ? 'Nobody scored this time'
            : winners.length === 1
              ? winners[0]!.playerId === view.you.playerId
                ? 'You won!'
                : `${winners[0]!.name} wins!`
              : `It’s a tie: ${winners.map((w) => w.name).join(' and ')}`}
        </h1>
        {mine ? (
          <p className="rise text-lg text-muted" style={{ '--delay': '250ms' } as CSSProperties}>
            You finished <strong className="text-white">{ordinal(mine.rank)}</strong> with <strong className="text-lime">{mine.score} points</strong>,{' '}
            {mine.correct} of {view.totalRounds} right.
          </p>
        ) : null}
      </div>

      {winners.length ? <Podium standings={standings} you={view.you.playerId} /> : null}

      <ol className="card divide-y divide-line overflow-hidden">
        {standings.map((s, i) => (
          <li
            key={s.playerId}
            className={`pop-in flex items-center gap-4 px-4 py-3.5 sm:px-5 ${s.playerId === view.you.playerId ? 'bg-white/[0.04]' : ''}`}
            style={{ '--i': i + 8 } as CSSProperties}
          >
            <span
              className={`grid size-9 shrink-0 place-items-center rounded-xl font-display text-lg font-bold ${
                s.rank === 1 && s.won ? 'bg-lime text-ink' : 'bg-surface-2 text-muted'
              }`}
              aria-label={`${ordinal(s.rank)} place`}
            >
              {s.rank}
            </span>
            <Avatar name={s.name} color={s.avatarColor} size={40} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">
                {s.name}
                {s.playerId === view.you.playerId ? <span className="font-normal text-muted"> (you)</span> : null}
              </span>
              <span className="block text-sm text-muted">
                {s.correct} right{s.bestStreak >= 2 ? `, best streak ${s.bestStreak}` : ''}
              </span>
            </span>
            <span className="font-display text-2xl font-bold tabular-nums">{s.score}</span>
          </li>
        ))}
      </ol>

      <div className="rise flex flex-col items-center gap-3 sm:flex-row sm:justify-center" style={{ '--delay': '400ms' } as CSSProperties}>
        {isHost ? (
          <button
            type="button"
            className="btn btn-primary btn-lg w-full sm:w-auto"
            disabled={restarting}
            onClick={() => {
              if (send({ type: 'playAgain' })) setRestarting(true);
            }}
          >
            <Play aria-hidden className="size-5 fill-current" />
            {restarting ? 'Opening the lobby…' : 'Play again'}
          </button>
        ) : (
          <p className="text-sm text-muted">The host can start another game from here.</p>
        )}
        <form action={leaveAction} className="w-full sm:w-auto">
          <button type="submit" className="btn btn-secondary w-full sm:w-auto">
            <LogOut aria-hidden className="size-4" /> Leave room
          </button>
        </form>
        <Link href="/dashboard" className="btn btn-ghost">
          Back to home
        </Link>
      </div>
      {error && restarting ? <p className="text-center text-sm text-danger">{error.message}</p> : null}
    </section>
  );
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}
