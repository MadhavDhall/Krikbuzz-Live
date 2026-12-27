import jwt from 'jsonwebtoken';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';

const original = {
  create: prisma.user.create,
  findUnique: prisma.user.findUnique,
};

afterEach(() => {
  prisma.user.create = original.create;
  prisma.user.findUnique = original.findUnique;
  vi.restoreAllMocks();
});

const fan = { id: 7n, email: 'fan@example.com', name: 'Fan', joinedAt: new Date('2026-01-01'), isAdmin: false, passwordHash: '$2a$12$hash' };
const admin = { ...fan, id: 8n, email: 'admin@example.com', isAdmin: true };

describe('auth integration contract', () => {
  it('signs up a fan and ignores attempted role elevation', async () => {
    vi.spyOn(bcrypt, 'hash').mockResolvedValue('hashed-password');
    prisma.user.create = vi.fn().mockResolvedValue(fan);
    const response = await request(createApp()).post('/api/auth/signup').send({
      email: fan.email, password: 'password123', name: fan.name, role: 'admin', isAdmin: true,
    });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({ id: '7', role: 'fan', isAdmin: false });
    expect(response.headers['set-cookie'][0]).toContain('krikbuzz_session=');
    expect(jwt.verify(response.body.token, config.JWT_SECRET).sub).toBe('7');
    expect(response.headers['set-cookie'][0]).toContain(`krikbuzz_session=${response.body.token}`);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(prisma.user.create.mock.calls[0][0].data).not.toHaveProperty('isAdmin');
  });

  it('returns 409 for duplicate email', async () => {
    prisma.user.create = vi.fn().mockRejectedValue({ code: 'P2002' });
    const response = await request(createApp()).post('/api/auth/signup').send({ email: fan.email, password: 'password123', name: fan.name });
    expect(response.status).toBe(409);
  });

  it('logs in with valid credentials, allows short legacy passwords, and gives clear errors', async () => {
    vi.spyOn(bcrypt, 'compare')
      .mockImplementation(async (password) => password !== 'wrong-password');
    prisma.user.findUnique = vi.fn().mockResolvedValue(fan);
    const valid = await request(createApp()).post('/api/auth/login').send({ email: fan.email, password: 'password123' });
    expect(valid.status).toBe(200);
    expect(valid.body.user.role).toBe('fan');
    expect(jwt.verify(valid.body.token, config.JWT_SECRET).sub).toBe('7');
    expect(valid.headers['set-cookie'][0]).toContain(`krikbuzz_session=${valid.body.token}`);
    expect(valid.headers['set-cookie'][0]).toContain('krikbuzz_session=');

    const invalid = await request(createApp()).post('/api/auth/login').send({ email: fan.email, password: 'wrong-password' });
    expect(invalid.status).toBe(401);
    expect(invalid.body).toEqual({ error: 'Invalid email or password' });

    const shortPassword = await request(createApp()).post('/api/auth/login').send({ email: fan.email, password: 'x' });
    expect(shortPassword.status).toBe(200);

    prisma.user.findUnique = vi.fn().mockResolvedValue(null);
    const missingUser = await request(createApp()).post('/api/auth/login').send({ email: 'missing@example.com', password: 'password123' });
    expect(missingUser.status).toBe(401);
    expect(missingUser.body).toEqual({ error: 'Invalid email or password' });
    expect(bcrypt.compare).toBeDefined();
  });

  it('validates /me and rejects missing, invalid, and expired tokens', async () => {
    const app = createApp();
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer nope')).status).toBe(401);
    const expired = jwt.sign({ sub: '7' }, config.JWT_SECRET, { expiresIn: -1 });
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`)).status).toBe(401);

    prisma.user.findUnique = vi.fn().mockResolvedValue(fan);
    const token = jwt.sign({ sub: '7' }, config.JWT_SECRET, { expiresIn: '1h' });
    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('fan');

    const cookieResponse = await request(app).get('/api/auth/me').set('Cookie', `krikbuzz_session=${token}`);
    expect(cookieResponse.status).toBe(200);
    expect(cookieResponse.body.user.email).toBe(fan.email);
  });

  it('allows an admin through the database-backed admin gate', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue(admin);
    const token = jwt.sign({ sub: '8' }, config.JWT_SECRET, { expiresIn: '1h' });
    const router = (await import('express')).Router();
    const { requireAuth } = await import('../src/auth.js');
    const { requireAdmin } = await import('../src/middleware/roles.js');
    router.get('/admin', requireAuth, requireAdmin, (_request, response) => response.json({ ok: true }));
    const response = await request(createApp({ authRoutes: router })).get('/api/auth/admin').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
  });
});
