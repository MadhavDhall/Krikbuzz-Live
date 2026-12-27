import { WebSocketServer, WebSocket } from 'ws';
import { prisma } from '../db.js';

const jsonSafe = (value) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item));

/**
 * Attaches the realtime WebSocket hub to an HTTP server.
 * @param {{ server: import('node:http').Server, bus: object, heartbeatMs?: number }} options
 * @returns {{ close: () => Promise<void>, broadcast: (matchId: string, event: object) => void, presenceCount: (matchId: string) => number }}
 */
export function attachWebSocketHub({ server, bus, heartbeatMs = 30000 }) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const rooms = new Map();
  let heartbeat;

  const roomFor = (matchId) => {
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    return rooms.get(matchId);
  };

  function sendSocket(socket, payload) {
    if (socket.readyState !== WebSocket.OPEN) return false;
    if (socket.bufferedAmount > 1024 * 1024) {
      socket.close(1013, 'Slow consumer');
      return false;
    }
    socket.send(payload);
    return true;
  }

  function broadcastPresence(matchId) {
    const room = rooms.get(matchId);
    if (!room) return;
    const payload = JSON.stringify({ type: 'presence', matchId, viewers: room.size });
    for (const socket of room) sendSocket(socket, payload);
  }

  async function sendBall(socket, matchId, ball) {
    if (ball.seq <= socket.sentSeq) return true;
    if (socket.readyState !== WebSocket.OPEN) return false;
    const payload = JSON.stringify(jsonSafe({ type: 'ball', matchId, seq: ball.seq, ball }));
    await new Promise((resolve, reject) => {
      socket.send(payload, (error) => error ? reject(error) : resolve());
    });
    socket.sentSeq = ball.seq;
    return true;
  }

  function enqueueEvent(socket, event) {
    socket.deliveryQueue = socket.deliveryQueue.then(async () => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (event.type !== 'ball') {
        sendSocket(socket, JSON.stringify(event));
        return;
      }
      const seq = event.ball?.seq;
      if (!Number.isSafeInteger(seq)) throw new Error('Invalid ball sequence in realtime event');
      if (seq <= socket.sentSeq) return;
      if (seq > socket.sentSeq + 1) {
        const missed = await prisma.ball.findMany({
          where: { matchId: socket.matchId, seq: { gt: socket.sentSeq, lte: seq } },
          orderBy: { seq: 'asc' },
        });
        if (missed.at(-1)?.seq !== seq) throw new Error('Realtime ball was not found in storage');
        for (const ball of missed) {
          if (!await sendBall(socket, socket.matchId, ball)) return;
        }
        return;
      }
      await sendBall(socket, socket.matchId, event.ball);
    }).catch((error) => {
      console.error('WebSocket delivery failed', error);
      socket.close(1011, 'Realtime delivery failed');
    });
  }

  function broadcast(matchId, event) {
    const room = rooms.get(matchId);
    if (!room) return;
    const safeEvent = jsonSafe(event);
    for (const socket of room) {
      if (socket.realtimeState !== 'live') {
        socket.pendingEvents.push(safeEvent);
        continue;
      }
      enqueueEvent(socket, safeEvent);
    }
  }

  wss.on('connection', (socket, request) => {
    socket.isAlive = true;
    socket.pendingEvents = [];
    socket.realtimeState = 'buffering';
    socket.deliveryQueue = Promise.resolve();
    socket.on('pong', () => { socket.isAlive = true; });

    void (async () => {
      const url = new URL(request.url, 'http://localhost');
      const matchId = url.searchParams.get('matchId');
      const sinceValue = url.searchParams.get('since') ?? '0';
      if (!matchId || !/^\d+$/.test(sinceValue) || !Number.isSafeInteger(Number(sinceValue))) {
        socket.close(1008, 'matchId and a valid since cursor are required');
        return;
      }
      const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
      if (!match) {
        socket.close(1008, 'Match not found');
        return;
      }
      if (socket.readyState !== WebSocket.OPEN) return;

      const since = Number(sinceValue);
      const room = roomFor(matchId);
      socket.matchId = matchId;
      socket.sentSeq = since;
      room.add(socket);
      broadcastPresence(matchId);

      while (socket.readyState === WebSocket.OPEN) {
        const catchUp = await prisma.ball.findMany({
          where: { matchId, seq: { gt: socket.sentSeq } },
          orderBy: { seq: 'asc' },
          take: 250,
        });
        for (const ball of catchUp) {
          if (!await sendBall(socket, matchId, ball)) return;
        }
        if (catchUp.length < 250) break;
      }

      socket.realtimeState = 'live';
      const pending = socket.pendingEvents.splice(0);
      for (const event of pending) enqueueEvent(socket, event);
    })().catch((error) => {
      socket.close(1011, 'Realtime setup failed');
      console.error('WebSocket setup failed', error);
    });
  });

  wss.on('close', (socket) => {
    if (socket?.matchId) {
      const room = rooms.get(socket.matchId);
      room?.delete(socket);
      broadcastPresence(socket.matchId);
    }
  });
  wss.on('connection', (socket) => {
    socket.on('close', () => {
      if (!socket.matchId) return;
      const room = rooms.get(socket.matchId);
      room?.delete(socket);
      broadcastPresence(socket.matchId);
    });
  });

  heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, heartbeatMs);
  heartbeat.unref?.();

  void bus.subscribe((_channel, event) => {
    if (!event.matchId) return;
    broadcast(event.matchId, event);
  });

  return {
    broadcast,
    presenceCount(matchId) {
      return rooms.get(matchId)?.size ?? 0;
    },
    close() {
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.close(1001, 'Server shutting down');
      return new Promise((resolve) => wss.close(resolve));
    },
  };
}
