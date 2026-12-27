import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { Ball, type IBall } from '../models/Ball.js';
import type { Scoreboard } from '../services/scoreboard.js';

export interface SerializedBall {
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runs: number;
  extraRuns: number;
  totalRuns: number;
  extraType: string;
  isLegal: boolean;
  isWicket: boolean;
  wicketType?: string;
  commentary: string;
  createdAt: string;
}

export function serializeBall(ball: IBall | (Record<string, unknown> & { createdAt?: Date | string })): SerializedBall {
  const createdAt =
    ball.createdAt instanceof Date
      ? ball.createdAt.toISOString()
      : typeof ball.createdAt === 'string'
        ? ball.createdAt
        : new Date().toISOString();

  return {
    seq: ball.seq as number,
    matchId: ball.matchId as string,
    cycle: ball.cycle as number,
    innings: ball.innings as 1 | 2,
    over: ball.over as number,
    ballInOver: ball.ballInOver as number,
    batter: ball.batter as string,
    bowler: ball.bowler as string,
    runs: ball.runs as number,
    extraRuns: (ball.extraRuns as number) ?? 0,
    totalRuns: ball.totalRuns as number,
    extraType: (ball.extraType as string) ?? 'none',
    isLegal: ball.isLegal as boolean,
    isWicket: ball.isWicket as boolean,
    wicketType: ball.wicketType as string | undefined,
    commentary: (ball.commentary as string) ?? '',
    createdAt,
  };
}

interface BallEvent {
  type: 'ball';
  seq: number;
  ball: SerializedBall;
  scoreboard?: Scoreboard;
}

interface ClientState {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  lastSentSeq: number;
  buffer: BallEvent[];
  isAlive: boolean;
}

const rooms = new Map<string, Set<ClientState>>();
let wss: WebSocketServer | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;

function addClient(client: ClientState): void {
  let room = rooms.get(client.matchId);
  if (!room) {
    room = new Set();
    rooms.set(client.matchId, room);
  }
  room.add(client);
}

function removeClient(client: ClientState): void {
  const room = rooms.get(client.matchId);
  if (!room) return;
  room.delete(client);
  if (room.size === 0) {
    rooms.delete(client.matchId);
  }
}

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function replayMissedBalls(client: ClientState, since: number): Promise<void> {
  try {
    const missed = await Ball.find({
      matchId: client.matchId,
      seq: { $gt: since },
    })
      .sort({ seq: 1 })
      .lean();

    if (client.ws.readyState !== WebSocket.OPEN) {
      client.buffer = [];
      client.replaying = false;
      return;
    }

    for (const doc of missed) {
      const ball = serializeBall(doc as unknown as IBall);
      if (ball.seq > client.lastSentSeq) {
        safeSend(client.ws, { type: 'ball', seq: ball.seq, ball });
        client.lastSentSeq = ball.seq;
      }
    }

    // Drain live balls buffered during the DB query in strict ascending order, skipping duplicates
    client.buffer.sort((a, b) => a.seq - b.seq);
    for (const event of client.buffer) {
      if (event.seq > client.lastSentSeq) {
        safeSend(client.ws, event);
        client.lastSentSeq = event.seq;
      }
    }
  } catch (err) {
    console.error(`WS replay error for ${client.matchId}:`, err);
    safeSend(client.ws, { type: 'error', message: 'Failed to replay missed balls' });
  } finally {
    client.buffer = [];
    client.replaying = false;
  }
}

export function attachWebSocketHub(server: HttpServer): WebSocketServer {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const matchId = url.searchParams.get('matchId')?.trim() || 'demo';
    const sinceParam = url.searchParams.get('since');

    const hasSince = sinceParam !== null && sinceParam !== '';
    const since = hasSince ? Number(sinceParam) : -1;
    const validSince = hasSince && Number.isInteger(since) && since >= 0;

    const client: ClientState = {
      ws,
      matchId,
      replaying: validSince,
      lastSentSeq: validSince ? since : -1,
      buffer: [],
      isAlive: true,
    };

    // Register before starting replay so live balls emitted mid-query get buffered
    addClient(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      removeClient(client);
    });

    ws.on('error', () => {
      removeClient(client);
    });

    if (validSince) {
      void replayMissedBalls(client, since);
    }
  });

  heartbeatTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.ws.terminate();
          removeClient(client);
          continue;
        }
        client.isAlive = false;
        client.ws.ping();
      }
    }
  }, 30000);

  return wss;
}

export function closeWebSocketHub(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (wss) {
    wss.close();
    wss = null;
  }
  rooms.clear();
}

export function broadcastBall(matchId: string, ball: SerializedBall, scoreboard?: Scoreboard): void {
  const room = rooms.get(matchId);
  if (!room) return;

  const event: BallEvent = {
    type: 'ball',
    seq: ball.seq,
    ball,
    ...(scoreboard ? { scoreboard } : {}),
  };

  for (const client of room) {
    if (client.replaying) {
      client.buffer.push(event);
      continue;
    }
    if (event.seq > client.lastSentSeq) {
      safeSend(client.ws, event);
      client.lastSentSeq = event.seq;
    }
  }
}

export function broadcastToMatch(matchId: string, message: Record<string, unknown>): void {
  const room = rooms.get(matchId);
  if (!room) return;
  for (const client of room) {
    safeSend(client.ws, message);
  }
}
