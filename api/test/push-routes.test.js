import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ upsert: vi.fn(), deleteMany: vi.fn() }));
vi.mock('../src/db.js', () => ({
  prisma: { pushSubscription: { upsert: mocks.upsert, deleteMany: mocks.deleteMany } },
}));
vi.mock('../src/config.js', () => ({
  config: { JWT_SECRET: 'test-secret', VAPID_PUBLIC_KEY: 'public', VAPID_PRIVATE_KEY: 'private' },
}));

import { pushRouter } from '../src/routes/push.js';

const app = express();
app.use(express.json());
app.use('/api/push', pushRouter);
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/device',
  keys: { p256dh: 'public', auth: 'auth' },
};

describe('push subscriptions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('stores the browser subscription for the signed-in user', async () => {
    mocks.upsert.mockResolvedValue({});
    const token = jwt.sign({ sub: '7' }, 'test-secret');
    const response = await request(app).post('/api/push/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send(subscription);

    expect(response.status).toBe(201);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ userId: 7n, endpoint: subscription.endpoint }),
    }));
  });

  it.each([
    'https://updates.push.services.mozilla.com/wpush/v2/device',
    'https://web.push.apple.com/device',
    'https://client.notify.windows.com/device',
  ])('accepts a supported browser push endpoint %s', async (endpoint) => {
    mocks.upsert.mockResolvedValue({});
    const token = jwt.sign({ sub: '7' }, 'test-secret');
    const response = await request(app).post('/api/push/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...subscription, endpoint });
    expect(response.status).toBe(201);
  });

  it('does not store an unauthenticated subscription', async () => {
    const response = await request(app).post('/api/push/subscriptions').send(subscription);
    expect(response.status).toBe(401);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/device',
    'https://fcm.googleapis.com.attacker.test/device',
    'https://127.0.0.1/device',
  ])('rejects unsafe push endpoint %s', async (endpoint) => {
    const token = jwt.sign({ sub: '7' }, 'test-secret');
    const response = await request(app).post('/api/push/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...subscription, endpoint });
    expect(response.status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
