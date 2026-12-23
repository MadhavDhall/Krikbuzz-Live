import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';

const original = {
  userFindUnique: prisma.user.findUnique,
  transaction: prisma.$transaction,
};

afterEach(() => {
  prisma.user.findUnique = original.userFindUnique;
  prisma.$transaction = original.transaction;
  vi.restoreAllMocks();
});

function token(id) {
  return jwt.sign({ sub: String(id) }, config.JWT_SECRET, { expiresIn: '1h' });
}

describe('admin match controls', () => {
  it('lets admins inspect simulator state and start/pause matches', async () => {
    let status = 'scheduled';
    const tx = {
      match: {
        findUnique: vi.fn().mockImplementation(async () => ({ id: 'demo', status })),
        update: vi.fn().mockImplementation(async ({ data }) => {
          status = data.status;
          return { id: 'demo', status };
        }),
      },
    };
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: true });
    prisma.$transaction = vi.fn((callback) => callback(tx));
    const headers = { Authorization: `Bearer ${token(8)}` };

    const runtime = await request(createApp()).get('/api/admin/status').set(headers).expect(200);
    expect(runtime.body.simulator).toMatchObject({
      enabled: config.RUN_SIMULATOR,
      intervalMs: config.SIMULATOR_INTERVAL_MS,
    });

    const started = await request(createApp()).post('/api/admin/matches/demo/start').set(headers).expect(200);
    expect(started.body).toMatchObject({ changed: true, match: { status: 'live' } });

    const paused = await request(createApp()).post('/api/admin/matches/demo/pause').set(headers).expect(200);
    expect(paused.body).toMatchObject({ changed: true, match: { status: 'paused' } });
  });

  it('blocks fans from admin match controls', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: false });
    prisma.$transaction = vi.fn();

    const response = await request(createApp())
      .post('/api/admin/matches/demo/start')
      .set('Authorization', `Bearer ${token(7)}`)
      .expect(403);

    expect(response.body.error).toBe('Admin access is required');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
