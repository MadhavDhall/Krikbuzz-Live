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

  function broadcast(matchId, event) {
    const room = rooms.get(matchId);
    if (!room) return;
    const payload = JSON.stringify(jsonSafe(event));
    for (const socket of room) {
      if (socket.realtimeState !== 'live') {
        socket.pendingEvents ??= [];
        socket.pendingEvents.push(payload);
        continue;
      }
      sendSocket(socket, payload);
    }
  }

  wss.on('connection', (socket, request) => {
    socket.isAlive = true;
    socket.pendingEvents = [];
    socket.realtimeState = 'buffering';
    socket.on('pong', () => { socket.isAlive = true; });

    void (async () => {
      const url = new URL(request.url, 'http://localhost');
      const matchId = url.searchParams.get('matchId');
      const sinceValue = url.searchParams.get('since') ?? '0';
      if (!matchId || !/^\d+$/.test(sinceValue) || !Number.isSafeInteger(Number(sinceValue))) {
        socket.close(1008, 'matchId and a valid since cursor are required');
        return;
      }
      const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true, cycle: true } });
      if (!match) {
        socket.close(1008, 'Match not found');
        return;
      }

      const since = Number(sinceValue);
      const room = roomFor(matchId);
      socket.matchId = matchId;
      socket.sentSeq = since;
      socket.seenEvents = new Set();
      room.add(socket);
      broadcastPresence(matchId);

      const catchUp = await prisma.ball.findMany({
        where: { matchId, cycle: match.cycle, seq: { gt: since } },
        orderBy: { seq: 'asc' },
      });
      const catchUpPayloads = catchUp.map((ball) => {
        socket.sentSeq = Math.max(socket.sentSeq, ball.seq);
        socket.seenEvents.add(`ball:${ball.seq}`);
        return JSON.stringify(jsonSafe({ type: 'ball', matchId, ball }));
      });
      for (const payload of catchUpPayloads) sendSocket(socket, payload);

      socket.realtimeState = 'live';
      const pending = socket.pendingEvents.splice(0);
      for (const payload of pending) {
        const event = JSON.parse(payload);
        if (event.type === 'ball') {
          if (event.ball?.seq <= socket.sentSeq) continue;
          if (socket.seenEvents.has(`ball:${event.ball.seq}`)) continue;
          socket.sentSeq = event.ball.seq;
          socket.seenEvents.add(`ball:${event.ball.seq}`);
        }
        sendSocket(socket, payload);
      }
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
