'use client';
import { type ClientMessage, type GameView, PROTOCOL_VERSION, type ServerErrorCode, type ServerMessage } from '@gts/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GAME_SERVER_URL } from '@/lib/env';
import { createClient } from '@/lib/supabase/client';

export type ConnectionStatus =
  | 'connecting'
  /** Taking a while: the free game server is probably waking up. */
  | 'waking'
  | 'live'
  | 'reconnecting'
  /** Stopped for good (signed out, not a member, room closed). */
  | 'failed';

export interface GameError {
  code: ServerErrorCode;
  message: string;
  /** Lets the UI show the same message twice in a row. */
  id: number;
}

const WAKING_AFTER_MS = 2_500;
const FATAL: ServerErrorCode[] = ['unauthorized', 'not_member', 'room_closed'];

/**
 * One WebSocket to the game server for this room. Sends the Supabase access token in the first
 * message (never in the URL), keeps an estimate of the server clock, and reconnects with backoff.
 */
export function useGameConnection(code: string) {
  const [view, setView] = useState<GameView | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [error, setError] = useState<GameError | null>(null);
  const [gone, setGone] = useState<'room_closed' | 'removed' | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const offset = useRef(0); // server clock minus local clock
  const bestRtt = useRef(Number.POSITIVE_INFINITY);

  useEffect(() => {
    const supabase = createClient();
    let stopped = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let errorId = 0;

    const syncClock = (serverTime: number, sentAt: number) => {
      const now = Date.now();
      const rtt = now - sentAt;
      if (sentAt <= 0 || rtt < 0 || rtt > 10_000) return;
      // Trust the fastest round trip: its midpoint is the best guess of when the server spoke.
      if (rtt <= bestRtt.current * 1.5) {
        bestRtt.current = Math.min(bestRtt.current, rtt);
        offset.current = serverTime - (sentAt + rtt / 2);
      }
    };

    async function open() {
      if (stopped) return;
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setStatus('failed');
        setError({ code: 'unauthorized', message: 'Your session ended. Reload the page to play.', id: ++errorId });
        return;
      }
      const ws = new WebSocket(`${GAME_SERVER_URL}/ws`);
      socket.current = ws;
      const wakeTimer = setTimeout(() => setStatus((s) => (s === 'connecting' || s === 'reconnecting' ? 'waking' : s)), WAKING_AFTER_MS);
      let fatal = false;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, code, token, clientTime: Date.now() } satisfies ClientMessage));
      };
      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        switch (msg.type) {
          case 'welcome':
            clearTimeout(wakeTimer);
            attempt = 0;
            syncClock(msg.serverTime, msg.clientTime);
            setStatus('live');
            clearInterval(pingTimer);
            pingTimer = setInterval(() => {
              if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', clientTime: Date.now() } satisfies ClientMessage));
            }, 15_000);
            ws.send(JSON.stringify({ type: 'ping', clientTime: Date.now() } satisfies ClientMessage));
            break;
          case 'pong':
            syncClock(msg.serverTime, msg.clientTime);
            break;
          case 'state':
            setView(msg.view);
            break;
          case 'error':
            if (FATAL.includes(msg.code) && ws.readyState !== WebSocket.CLOSED) fatal = true;
            setError({ code: msg.code, message: msg.message, id: ++errorId });
            break;
          case 'gone':
            fatal = true;
            setGone(msg.reason);
            break;
        }
      };
      ws.onclose = () => {
        clearTimeout(wakeTimer);
        clearInterval(pingTimer);
        if (socket.current === ws) socket.current = null;
        if (stopped) return;
        if (fatal) {
          setStatus('failed');
          return;
        }
        attempt += 1;
        setStatus('reconnecting');
        retryTimer = setTimeout(open, Math.min(10_000, 500 * 2 ** attempt));
      };
    }

    void open();
    const onVisible = () => {
      // Phones suspend sockets in the background: come back quickly when the tab returns.
      if (document.visibilityState === 'visible' && !socket.current && !stopped) {
        clearTimeout(retryTimer);
        attempt = 0;
        void open();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      document.removeEventListener('visibilitychange', onVisible);
      socket.current?.close(1000, 'leaving');
    };
  }, [code]);

  const send = useCallback((msg: ClientMessage): boolean => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  const serverNow = useCallback(() => Date.now() + offset.current, []);

  return { view, status, error, gone, send, serverNow };
}

export type GameConnection = ReturnType<typeof useGameConnection>;
