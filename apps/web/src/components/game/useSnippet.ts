'use client';
import type { QuestionView } from '@gts/core';
import { useCallback, useEffect, useRef, useState } from 'react';

const VOLUME_KEY = 'gts-volume';

export type SnippetState = 'loading' | 'ready' | 'playing' | 'blocked' | 'done' | 'error';

/**
 * Plays a round's clip in sync with the server clock. The clip is buffered during the lead-in and
 * starts at `startsAt`. A player who arrives late, or whose audio was slow, hears it from the point
 * everyone else is at, so the answer timer is fair. Previews stream straight from the provider.
 */
export function useSnippet(question: QuestionView | null, serverNow: () => number, active: boolean) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<SnippetState>('loading');
  const [volume, setVolumeState] = useState(0.8);

  // One element for the whole game: phones only unlock audio on an element a person has touched.
  useEffect(() => {
    const el = new Audio();
    el.preload = 'auto';
    const saved = Number(window.localStorage.getItem(VOLUME_KEY));
    const initial = Number.isFinite(saved) && window.localStorage.getItem(VOLUME_KEY) !== null ? Math.min(1, Math.max(0, saved)) : 0.8;
    el.volume = initial;
    audio.current = el;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a saved preference once on mount
    setVolumeState(initial);
    return () => {
      el.pause();
      el.removeAttribute('src');
      el.load();
      audio.current = null;
    };
  }, []);

  const number = question?.number ?? 0;
  const url = question?.audio.url ?? null;
  const offsetSec = question?.audio.offsetSec ?? 0;
  const snippetSec = question?.audio.snippetSec ?? 0;
  const startsAt = question?.startsAt ?? 0;

  /** Where in the preview playback should be right now, or null once the snippet is over. */
  const position = useCallback(() => {
    const late = Math.max(0, serverNow() - startsAt) / 1000;
    return late >= snippetSec ? null : offsetSec + late;
  }, [serverNow, startsAt, offsetSec, snippetSec]);

  const tryPlay = useCallback(async () => {
    const el = audio.current;
    if (!el) return;
    const at = position();
    if (at === null) {
      setState('done');
      return;
    }
    try {
      if (Math.abs(el.currentTime - at) > 0.3) el.currentTime = at;
      await el.play();
      setState('playing');
    } catch (err) {
      setState((err as DOMException)?.name === 'NotAllowedError' ? 'blocked' : 'error');
    }
  }, [position]);

  // Load each round's clip as soon as it's known, and stop it when the round is no longer live.
  useEffect(() => {
    const el = audio.current;
    if (!el || !url || !active) {
      el?.pause();
      return;
    }
    let cancelled = false;
    setState('loading');
    if (el.src !== url) {
      el.src = url;
      el.load();
    }
    const onReady = () => {
      if (cancelled) return;
      if (el.paused && Math.abs(el.currentTime - offsetSec) > 0.3 && serverNow() < startsAt) el.currentTime = offsetSec;
      setState((s) => (s === 'loading' ? 'ready' : s));
    };
    const onError = () => !cancelled && setState('error');
    el.addEventListener('canplay', onReady);
    el.addEventListener('error', onError);
    if (el.readyState >= 3) onReady();

    const startTimer = setTimeout(() => void tryPlay(), Math.max(0, startsAt - serverNow()));
    const stopTimer = setTimeout(
      () => {
        el.pause();
        if (!cancelled) setState('done');
      },
      Math.max(0, startsAt + snippetSec * 1000 - serverNow()),
    );
    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      clearTimeout(stopTimer);
      el.removeEventListener('canplay', onReady);
      el.removeEventListener('error', onError);
      el.pause();
    };
    // `number` makes a repeat of the same preview URL in a later round start fresh.
  }, [number, url, active, offsetSec, snippetSec, startsAt, serverNow, tryPlay]);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    if (audio.current) audio.current.volume = clamped;
    window.localStorage.setItem(VOLUME_KEY, String(clamped));
    setVolumeState(clamped);
  }, []);

  return { state, volume, setVolume, resume: tryPlay };
}
