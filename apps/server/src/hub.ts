// Connections ↔ rooms. Verifies each player's Supabase session, attaches them to the room's
// engine, relays their intentions and pushes each of them their own view after every change.

import { type ClientMessage, PROTOCOL_VERSION, type ServerMessage, parseRoomCode } from '@gts/core';
import type { WebSocket } from 'ws';
import { type Clock, type EngineHooks, RoomEngine, systemClock } from './engine.ts';
import { GameError, type GameStore } from './types.ts';

export type VerifyToken = (token: string) => Promise<string | null>;

interface Conn {
  ws: WebSocket;
  userId: string | null;
  engine: RoomEngine | null;
  tokens: number;
  lastRefill: number;
}

/** Messages allowed per second per connection (bursts up to the same number). */
const RATE = 8;
const HELLO_TIMEOUT_MS = 10_000;
/** Rooms nobody is connected to leave memory after this, unless a game is running. */
const IDLE_MS = 15 * 60_000;

export class Hub {
  private readonly engines = new Map<string, Promise<RoomEngine>>();
  private readonly conns = new Set<Conn>();
  private readonly store: GameStore;
  private readonly verify: VerifyToken;
  private readonly clock: Clock;
  private readonly hooks: EngineHooks;

  constructor(store: GameStore, verify: VerifyToken, clock: Clock = systemClock) {
    this.store = store;
    this.verify = verify;
    this.clock = clock;
    this.hooks = {
      onChange: (engine) => this.broadcast(engine),
      onGone: (engine, reason, userIds) => this.gone(engine, reason, userIds),
    };
  }

  get stats() {
    return { rooms: this.engines.size, connections: this.conns.size };
  }

  /** Reload every room that was mid-game when the server stopped. */
  async restore(): Promise<number> {
    const states = await this.store.listSnapshots();
    for (const state of states) {
      if (this.engines.has(state.code)) continue;
      this.engines.set(state.code, Promise.resolve(RoomEngine.restore(state, { store: this.store, clock: this.clock, hooks: this.hooks })));
    }
    return states.length;
  }

  private engineFor(code: string): Promise<RoomEngine> {
    const existing = this.engines.get(code);
    if (existing) return existing;
    const created = (async () => {
      const room = await this.store.loadRoom(code);
      if (!room) throw new GameError('room_closed', 'No open room has that code.');
      const deps = { store: this.store, clock: this.clock, hooks: this.hooks };
      const snapshot = await this.store.loadSnapshot(room.id);
      if (snapshot && snapshot.code === room.code) return RoomEngine.restore(snapshot, deps);
      if (room.phase !== 'lobby') await this.store.resetRoom(room.id, room.hostUserId); // lost its game state: back to the lobby
      return RoomEngine.forRoom({ ...room, phase: 'lobby' }, deps);
    })();
    this.engines.set(code, created);
    created.catch(() => this.engines.delete(code));
    return created;
  }

  accept(ws: WebSocket): void {
    const conn: Conn = { ws, userId: null, engine: null, tokens: RATE, lastRefill: this.clock.now() };
    this.conns.add(conn);
    const helloTimer = setTimeout(() => {
      if (!conn.userId) ws.close(4001, 'hello expected');
    }, HELLO_TIMEOUT_MS);

    ws.on('message', (raw, isBinary) => {
      if (isBinary || !this.take(conn)) {
        if (!isBinary) this.send(conn, { type: 'error', code: 'rate_limited', message: 'Slow down a little.' });
        return;
      }
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return this.send(conn, { type: 'error', code: 'bad_request', message: 'Couldn’t read that message.' });
      }
      void this.handle(conn, msg, this.clock.now()).catch((error) => this.fail(conn, error));
    });

    ws.on('close', () => {
      clearTimeout(helloTimer);
      this.conns.delete(conn);
      if (conn.engine && conn.userId) conn.engine.leave(conn.userId);
    });
    ws.on('error', () => ws.terminate());
  }

  private take(conn: Conn): boolean {
    const now = this.clock.now();
    conn.tokens = Math.min(RATE, conn.tokens + ((now - conn.lastRefill) / 1000) * RATE);
    conn.lastRefill = now;
    if (conn.tokens < 1) return false;
    conn.tokens -= 1;
    return true;
  }

  private async handle(conn: Conn, msg: ClientMessage, receivedAt: number): Promise<void> {
    if (!msg || typeof msg !== 'object') throw new GameError('bad_request', 'Couldn’t read that message.');
    if (msg.type === 'ping') {
      return this.send(conn, { type: 'pong', serverTime: this.clock.now(), clientTime: Number(msg.clientTime) || 0 });
    }
    if (msg.type === 'hello') {
      if (conn.userId) throw new GameError('bad_request', 'Already connected.');
      if (msg.v !== PROTOCOL_VERSION) throw new GameError('bad_request', 'The game was updated. Reload the page.');
      const code = parseRoomCode(String(msg.code ?? ''));
      if (!code || typeof msg.token !== 'string') throw new GameError('bad_request', 'Room code and sign-in are required.');
      const userId = await this.verify(msg.token);
      if (!userId) throw new GameError('unauthorized', 'Your sign-in expired. Reload the page.');
      const engine = await this.engineFor(code);
      await engine.join(userId);
      if (conn.ws.readyState !== conn.ws.OPEN) return engine.leave(userId);
      conn.userId = userId;
      conn.engine = engine;
      this.send(conn, { type: 'welcome', v: PROTOCOL_VERSION, serverTime: this.clock.now(), clientTime: Number(msg.clientTime) || 0 });
      return this.sendState(conn);
    }

    if (!conn.userId || !conn.engine) throw new GameError('unauthorized', 'Say hello first.');
    switch (msg.type) {
      case 'start':
        return conn.engine.start(conn.userId);
      case 'playAgain':
        return conn.engine.playAgain(conn.userId);
      case 'answer':
        return conn.engine.answer(conn.userId, msg, receivedAt);
      default:
        throw new GameError('bad_request', 'Unknown message.');
    }
  }

  private fail(conn: Conn, error: unknown): void {
    if (error instanceof GameError) {
      this.send(conn, { type: 'error', code: error.code, message: error.message });
      if (!conn.userId && (error.code === 'unauthorized' || error.code === 'not_member' || error.code === 'room_closed')) {
        conn.ws.close(4003, error.code);
      }
      return;
    }
    console.error('unexpected error', error);
    this.send(conn, { type: 'error', code: 'server_error', message: 'Something went wrong on the game server. Try again.' });
  }

  private send(conn: Conn, msg: ServerMessage): void {
    if (conn.ws.readyState === conn.ws.OPEN) conn.ws.send(JSON.stringify(msg));
  }

  private sendState(conn: Conn): void {
    if (!conn.engine || !conn.userId) return;
    this.send(conn, { type: 'state', serverTime: this.clock.now(), view: conn.engine.viewFor(conn.userId) });
  }

  private broadcast(engine: RoomEngine): void {
    for (const conn of this.conns) if (conn.engine === engine) this.sendState(conn);
  }

  private gone(engine: RoomEngine, reason: 'room_closed' | 'removed', userIds: string[] | null): void {
    for (const conn of this.conns) {
      if (conn.engine !== engine || !conn.userId) continue;
      if (userIds && !userIds.includes(conn.userId)) continue;
      this.send(conn, { type: 'gone', reason });
      conn.engine = null; // don't count them as connected any more
      conn.ws.close(4000, reason);
    }
    if (reason === 'room_closed') this.engines.delete(engine.code);
  }

  /** Drop idle rooms from memory (their state stays in the database). */
  async sweep(): Promise<void> {
    const now = this.clock.now();
    for (const [code, pending] of this.engines) {
      const engine = await pending.catch(() => null);
      if (!engine) continue;
      const running = engine.state.phase === 'question' || engine.state.phase === 'reveal';
      if (engine.isClosed || (!running && engine.connectionCount === 0 && now - engine.lastActivity > IDLE_MS)) {
        this.engines.delete(code);
      }
    }
  }

  /** Close every connection (shutdown). Clients reconnect to the next server process. */
  closeAll(): void {
    for (const conn of this.conns) conn.ws.close(1012, 'restarting');
  }
}
