'use client';
import type { QuestionView } from '@gts/core';
import { useCallback, useEffect, useRef, useState } from 'react';

const VOLUME_KEY = 'gts-volume';
/** A quick fade, used when a song has to make way at once (a new clip starting, the game ending). */
const FADE_MS = 450;
/** The gentle fade at the end of a round: the outgoing song winds down over this long. */
const OUTRO_MS = 3_000;
/** A valid, empty WAV: lets a tap "unlock" an element on phones before it has a real clip. */
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

function setVolumes(list: HTMLAudioElement[], volume: number) {
  for (const el of list) el.volume = volume;
}

export type SnippetState = 'loading' | 'ready' | 'playing' | 'blocked' | 'done' | 'error';

export interface SnippetOptions {
  /**
   * May this player hear past the room's clip length? False while they're still guessing, so
   * nobody hears more than the rules allow; true once they've answered or the answer is out.
   * Then the song keeps playing until the next round's clip takes over.
   */
  unlimited: boolean;
  /**
   * Server time by which the song now playing should have faded to silence: when the next clip
   * starts (or the final scores appear). It winds down over the last OUTRO_MS before that, so the
   * next clip comes in on its own at full volume. Null while there's nothing to wind down.
   */
  fadeOutBy: number | null;
}

/**
 * Plays each round's clip in sync with the server clock. Rounds alternate between two audio
 * elements: the next clip buffers on one while the current song carries on on the other. The
 * outgoing song fades out just before the new round starts. A player who arrives late, or whose audio was slow,
 * hears the song from where everyone else is, so the answer timer stays fair. Previews stream
 * straight from the provider; nothing is downloaded or stored.
 */
export function useSnippet(question: QuestionView | null, serverNow: () => number, { unlimited, fadeOutBy }: SnippetOptions) {
  const els = useRef<HTMLAudioElement[]>([]);
  const volumeRef = useRef(0.8);
  const unlimitedRef = useRef(unlimited);
  const fades = useRef(new Map<HTMLAudioElement, ReturnType<typeof setInterval>>());
  const [state, setState] = useState<SnippetState>('loading');
  const [volume, setVolumeState] = useState(0.8);

  useEffect(() => {
    unlimitedRef.current = unlimited;
  }, [unlimited]);

  const stopFade = useCallback((el: HTMLAudioElement) => {
    const handle = fades.current.get(el);
    if (handle) clearInterval(handle);
    fades.current.delete(el);
  }, []);

  /** Fade an element out, then pause it and put its volume back for next time. */
  const fadeOut = useCallback(
    (el: HTMLAudioElement | undefined, ms = FADE_MS) => {
      if (!el || el.paused) return;
      stopFade(el);
      const from = el.volume;
      const started = performance.now();
      const handle = setInterval(() => {
        const t = Math.min(1, (performance.now() - started) / ms);
        // Squared, not straight: ears hear loudness on a log scale, so a straight ramp seems to
        // hold and then drop away at the end. This one sounds like an even wind-down.
        el.volume = from * (1 - t) ** 2;
        if (t >= 1) {
          stopFade(el);
          el.pause();
          el.volume = volumeRef.current;
        }
      }, 30);
      fades.current.set(el, handle);
    },
    [stopFade],
  );

  // Two elements for the whole game: phones only play sound on an element a person has touched.
  useEffect(() => {
    const saved = window.localStorage.getItem(VOLUME_KEY);
    const initial = saved !== null && Number.isFinite(Number(saved)) ? Math.min(1, Math.max(0, Number(saved))) : 0.8;
    volumeRef.current = initial;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a saved preference once on mount
    setVolumeState(initial);
    const pair = [new Audio(), new Audio()];
    for (const el of pair) {
      el.preload = 'auto';
      el.volume = initial;
    }
    els.current = pair;

    // The first tap or key press unlocks both elements, so a later round can start by itself.
    const unlock = () => {
      for (const el of pair) {
        if (el.dataset.unlocked || !el.paused) continue;
        el.dataset.unlocked = '1';
        if (!el.src) el.src = SILENCE;
        // Calling play() inside the gesture is what unlocks it. A real clip waiting for its round
        // is paused again at once, so it doesn't start early.
        const playing = el.play();
        if (el.src !== SILENCE) el.pause();
        playing.then(
          () => {
            if (el.src === SILENCE) el.pause();
          },
          () => undefined,
        );
      }
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    const fadeHandles = fades.current;

    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      for (const handle of fadeHandles.values()) clearInterval(handle);
      fadeHandles.clear();
      for (const el of pair) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      els.current = [];
    };
  }, []);

  const number = question?.number ?? 0;
  const url = question?.audio.url ?? null;
  const offsetSec = question?.audio.offsetSec ?? 0;
  const snippetSec = question?.audio.snippetSec ?? 0;
  const startsAt = question?.startsAt ?? 0;
  const current = useCallback(() => els.current[number % 2], [number]);

  /** Where in the preview playback should be now, or null if this player shouldn't hear any more. */
  const position = useCallback(
    (el: HTMLAudioElement) => {
      const late = Math.max(0, serverNow() - startsAt) / 1000;
      if (!unlimitedRef.current && late >= snippetSec) return null;
      const at = offsetSec + late;
      if (!Number.isFinite(el.duration) || at < el.duration - 0.25) return at;
      // Previews are only 30 seconds long. Once you may hear past the clip, the song loops
      // (see below), so everyone is at the same point of the same loop.
      return unlimitedRef.current ? at % el.duration : null;
    },
    [serverNow, startsAt, offsetSec, snippetSec],
  );

  const tryPlay = useCallback(async () => {
    const el = current();
    if (!el || !url) return;
    const at = position(el);
    if (at === null) {
      setState('done');
      return;
    }
    stopFade(el);
    el.volume = volumeRef.current;
    try {
      if (Math.abs(el.currentTime - at) > 0.3) el.currentTime = at;
      await el.play();
      setState('playing');
    } catch (err) {
      setState((err as DOMException)?.name === 'NotAllowedError' ? 'blocked' : 'error');
    }
  }, [current, url, position, stopFade]);

  // Each round: buffer its clip, then start it on time. The song isn't stopped when the round
  // ends; it winds down before the next round (below). If it's somehow still going when the new
  // clip starts, it makes way with a quick fade.
  useEffect(() => {
    const el = current();
    const other = els.current[(number + 1) % 2];
    if (!el) return;
    if (!url) {
      // No round (the game is over, or it hasn't started): let whatever is playing fade away.
      fadeOut(el);
      fadeOut(other);
      return;
    }
    let cancelled = false;
    if (el.dataset.round !== String(number)) {
      stopFade(el);
      el.pause();
      el.dataset.round = String(number);
      el.loop = false;
      el.src = url;
      el.load();
      setState('loading');
    }
    const onReady = () => {
      if (cancelled) return;
      if (el.paused && serverNow() < startsAt && Math.abs(el.currentTime - offsetSec) > 0.3) el.currentTime = offsetSec;
      setState((s) => (s === 'loading' ? 'ready' : s));
    };
    const onError = () => !cancelled && el.src !== SILENCE && setState('error');
    const onEnded = () => !cancelled && setState('done');
    el.addEventListener('canplay', onReady);
    el.addEventListener('error', onError);
    el.addEventListener('ended', onEnded);
    if (el.readyState >= 3) onReady();

    const start = setTimeout(
      () => {
        fadeOut(other);
        void tryPlay();
      },
      Math.max(0, startsAt - serverNow()),
    );
    return () => {
      cancelled = true;
      clearTimeout(start);
      el.removeEventListener('canplay', onReady);
      el.removeEventListener('error', onError);
      el.removeEventListener('ended', onEnded);
    };
    // `number` makes a repeat of the same preview in a later round start fresh.
  }, [number, url, offsetSec, startsAt, serverNow, current, tryPlay, fadeOut, stopFade]);

  // The clip length applies only while this player is still guessing. Once they've answered (or
  // the answer is out), a clip that stopped carries on from where everyone else is.
  useEffect(() => {
    const el = current();
    if (!el || !url) return;
    // While you may hear more, a short preview starts over instead of falling silent before
    // the next round.
    el.loop = unlimited && el.dataset.round === String(number);
    if (unlimited) {
      if (el.paused && serverNow() >= startsAt && el.dataset.round === String(number)) void tryPlay();
      return;
    }
    const stop = setTimeout(
      () => {
        if (unlimitedRef.current) return;
        fadeOut(el, 250);
        setState('done');
      },
      Math.max(0, startsAt + snippetSec * 1000 - serverNow()),
    );
    return () => clearTimeout(stop);
  }, [unlimited, number, url, startsAt, snippetSec, serverNow, current, tryPlay, fadeOut]);

  // The end of a round: the song fades out over OUTRO_MS so it's silent just as the next clip
  // starts. It begins during the reveal, so it carries on after the next round's view arrives.
  useEffect(() => {
    if (fadeOutBy === null) return;
    const el = current();
    if (!el || el.dataset.round !== String(number)) return;
    const timer = setTimeout(
      () => {
        const left = fadeOutBy - serverNow();
        if (left > 50) fadeOut(el, left);
      },
      Math.max(0, fadeOutBy - OUTRO_MS - serverNow()),
    );
    return () => clearTimeout(timer);
  }, [fadeOutBy, number, current, serverNow, fadeOut]);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    volumeRef.current = clamped;
    // A song fading out keeps fading; it picks the new volume up when it's next used.
    setVolumes(
      els.current.filter((el) => !fades.current.has(el)),
      clamped,
    );
    window.localStorage.setItem(VOLUME_KEY, String(clamped));
    setVolumeState(clamped);
  }, []);

  return { state, volume, setVolume, resume: tryPlay };
}
