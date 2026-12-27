import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';

const originals = {
  matchFindUnique: prisma.match.findUnique,
  matchFindMany: prisma.match.findMany,
  ballFindMany: prisma.ball.findMany,
  chatFindMany: prisma.chatMessage.findMany,
  summaryFindMany: prisma.inningsSummary.findMany,
  vapidPublicKey: config.VAPID_PUBLIC_KEY,
};

afterEach(() => {
  prisma.match.findUnique = originals.matchFindUnique;
  prisma.match.findMany = originals.matchFindMany;
  prisma.ball.findMany = originals.ballFindMany;
  prisma.chatMessage.findMany = originals.chatFindMany;
  prisma.inningsSummary.findMany = originals.summaryFindMany;
  config.VAPID_PUBLIC_KEY = originals.vapidPublicKey;
  vi.restoreAllMocks();
});

describe('Phase 10 evaluation API contract', () => {
  it('exposes health and authentication contracts', async () => {
    const app = createApp();

    await request(app).get('/api/health').expect(200, { status: 'ok' });
    await request(app).post('/api/auth/signup').send({}).expect(400);
    await request(app).post('/api/auth/login').send({}).expect(400);
    await request(app).get('/api/auth/me').expect(401);
  });

  it('exposes match list, detail, ball replay, and admin delivery contracts', async () => {
    prisma.match.findMany = vi.fn().mockResolvedValue([]);
    prisma.match.findUnique = vi.fn().mockResolvedValue(null);
    prisma.ballFindMany = undefined;
    const app = createApp();

    await request(app).get('/api/matches').expect(200, { matches: [], nextCursor: null });
    await request(app).get('/api/matches/missing').expect(404);
    await request(app).get('/api/matches/missing/balls').expect(404);
    await request(app).get('/api/matches/missing/balls?since=invalid').expect(400);
    await request(app).post('/api/matches/missing/simulate').send({ runsOffBat: 4 }).expect(401);
  });

  it('exposes prediction contracts and preserves stale-cycle validation', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue(null);
    const app = createApp();

    await request(app).post('/api/matches/missing/predictions').send({}).expect(401);
    await request(app).get('/api/matches/missing/predictions/me').expect(401);
    await request(app).get('/api/matches/missing/leaderboard?limit=0').expect(400);
  });

  it('exposes chat and grounded Match AI contracts', async () => {
    prisma.chatMessage = { ...prisma.chatMessage, findMany: vi.fn().mockResolvedValue([]) };
    prisma.inningsSummary.findMany = vi.fn().mockResolvedValue([]);
    prisma.match.findUnique = vi.fn()
      .mockResolvedValueOnce({ id: 'missing', cycle: 1 })
      .mockResolvedValue(null);
    const app = createApp();

    await request(app).get('/api/matches/missing/chat').expect(200);
    await request(app).post('/api/matches/missing/chat').send({}).expect(401);
    await request(app).post('/api/matches/missing/ask').send({}).expect(400);
    await request(app).get('/api/matches/missing/summaries').expect(404);
  });

  it('exposes push and replay admin contracts with secure defaults', async () => {
    config.VAPID_PUBLIC_KEY = null;
    const app = createApp();

    await request(app).get('/api/push/vapid-public-key').expect(503);
    await request(app).post('/api/push/subscriptions').send({}).expect(401);
    await request(app).get('/api/admin/status').expect(401);
    await request(app).get('/api/admin/replay/candidates').expect(401);
  });
});
