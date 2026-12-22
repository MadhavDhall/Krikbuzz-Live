import { Router } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { requireAuth } from '../src/auth.js';
import { prisma } from '../src/db.js';
import { requireAdmin } from '../src/middleware/roles.js';
import { asyncHandler } from '../src/middleware/asyncHandler.js';

const originalFindUnique = prisma.user.findUnique;

afterEach(() => {
  prisma.user.findUnique = originalFindUnique;
  vi.restoreAllMocks();
});

describe('API hardening', () => {
  it('returns JSON 400 for malformed JSON', async () => {
    const response = await request(createApp()).post('/api/auth/login').set('Content-Type', 'application/json').send('{');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Malformed JSON body' });
  });

  it('returns JSON 401 when a bearer token is missing', async () => {
    const router = Router();
    router.get('/protected', requireAuth, (_request, response) => response.json({ ok: true }));

    const response = await request(createApp({ authRoutes: router })).get('/api/auth/protected');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Authentication is required' });
  });

  it('returns JSON 403 when the database says the user is not an admin', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: false });
    const router = Router();
    router.get('/admin', (request, _response, next) => {
      request.userId = '42';
      next();
    }, requireAdmin, (_request, response) => response.json({ ok: true }));

    const response = await request(createApp({ authRoutes: router })).get('/api/auth/admin');

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'Admin access is required' });
  });

  it('returns JSON 500 for an unexpected async error', async () => {
    const router = Router();
    router.get('/boom', asyncHandler(async () => {
      throw new Error('sensitive internal detail');
    }));

    const response = await request(createApp({ authRoutes: router })).get('/api/auth/boom');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'Internal server error' });
  });
});
