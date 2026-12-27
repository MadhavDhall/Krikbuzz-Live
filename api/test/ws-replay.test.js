import { createServer } from 'node:http';
import WebSocket from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db.js';
import { attachWebSocketHub } from '../src/ws/hub.js';

const originalMatchFindUnique = prisma.match.findUnique;
const originalBallFindMany = prisma.ball.findMany;

afterEach(() => {
  prisma.match.findUnique = originalMatchFindUnique;
  prisma.ball.findMany = originalBallFindMany;
});

describe('WebSocket ball replay', () => {
  it('replays across cycles and recovers out-of-order live events without duplicates', async () => {
    const balls = [
      { matchId: 'demo', cycle: 1, seq: 1 },
      { matchId: 'demo', cycle: 1, seq: 2 },
      { matchId: 'demo', cycle: 2, seq: 3 },
    ];
    prisma.match.findUnique = vi.fn().mockResolvedValue({ id: 'demo' });
    prisma.ball.findMany = vi.fn(async ({ where }) => balls.filter(
      (ball) => ball.seq > where.seq.gt && (where.seq.lte === undefined || ball.seq <= where.seq.lte),
    ));
    const server = createServer();
    const hub = attachWebSocketHub({ server, bus: { subscribe: async () => {} } });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=1`);
    const events = [];
    socket.on('message', (data) => events.push(JSON.parse(data)));

    try {
      await vi.waitFor(() => expect(events.filter((event) => event.type === 'ball')).toHaveLength(2));
      expect(events.filter((event) => event.type === 'ball')).toMatchObject([
        { seq: 2, ball: { seq: 2, cycle: 1 } },
        { seq: 3, ball: { seq: 3, cycle: 2 } },
      ]);
      expect(prisma.ball.findMany.mock.calls[0][0].where).toEqual({ matchId: 'demo', seq: { gt: 1 } });

      balls.push({ matchId: 'demo', cycle: 2, seq: 4 }, { matchId: 'demo', cycle: 2, seq: 5 });
      hub.broadcast('demo', { type: 'ball', matchId: 'demo', ball: balls[4] });
      hub.broadcast('demo', { type: 'ball', matchId: 'demo', ball: balls[3] });
      await vi.waitFor(() => expect(events.filter((event) => event.type === 'ball')).toHaveLength(4));
      expect(events.filter((event) => event.type === 'ball').map((event) => event.seq)).toEqual([2, 3, 4, 5]);
    } finally {
      socket.terminate();
      await hub.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('deduplicates a ball broadcast while catch-up is in progress', async () => {
    let finishCatchUp;
    prisma.match.findUnique = vi.fn().mockResolvedValue({ id: 'demo' });
    prisma.ball.findMany = vi.fn(() => new Promise((resolve) => { finishCatchUp = resolve; }));
    const server = createServer();
    const hub = attachWebSocketHub({ server, bus: { subscribe: async () => {} } });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=1`);
    const events = [];
    socket.on('message', (data) => events.push(JSON.parse(data)));

    try {
      await vi.waitFor(() => expect(finishCatchUp).toBeTypeOf('function'));
      const ball = { matchId: 'demo', cycle: 2, seq: 2 };
      hub.broadcast('demo', { type: 'ball', matchId: 'demo', ball });
      finishCatchUp([ball]);
      await vi.waitFor(() => expect(events.filter((event) => event.type === 'ball')).toHaveLength(1));
      expect(events.filter((event) => event.type === 'ball')[0]).toMatchObject({ seq: 2, ball });
    } finally {
      socket.terminate();
      await hub.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('streams a replay larger than one database batch in sequence', async () => {
    const balls = Array.from({ length: 270 }, (_, index) => ({
      matchId: 'demo', cycle: index < 130 ? 1 : 2, seq: index + 1,
    }));
    prisma.match.findUnique = vi.fn().mockResolvedValue({ id: 'demo' });
    prisma.ball.findMany = vi.fn(async ({ where, take }) => (
      balls.filter((ball) => ball.seq > where.seq.gt).slice(0, take)
    ));
    const server = createServer();
    const hub = attachWebSocketHub({ server, bus: { subscribe: async () => {} } });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=0`);
    const received = [];
    socket.on('message', (data) => {
      const event = JSON.parse(data);
      if (event.type === 'ball') received.push(event.seq);
    });

    try {
      await vi.waitFor(() => expect(received).toHaveLength(270));
      expect(received).toEqual(balls.map((ball) => ball.seq));
      expect(prisma.ball.findMany).toHaveBeenCalledTimes(2);
    } finally {
      socket.terminate();
      await hub.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
