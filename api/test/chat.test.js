import jwt from 'jsonwebtoken';
import request from 'supertest';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { screenMessage } from '../src/domain/moderation.js';
import { createRateLimiter } from '../src/realtime/rateLimiter.js';
import { createChatRouter } from '../src/routes/chat.js';
import { createHttpServer } from '../src/server.js';
import { createModerator } from '../src/services/moderationService.js';

const original = {
  matchFindUnique: prisma.match.findUnique,
  ballFindMany: prisma.ball.findMany,
  chatCreate: prisma.chatMessage.create,
  chatFindMany: prisma.chatMessage.findMany,
};

beforeEach(() => {
  prisma.match.findUnique = vi.fn().mockResolvedValue({ id: 'demo', cycle: 2 });
  prisma.ball.findMany = vi.fn().mockResolvedValue([]);
  prisma.chatMessage.create = vi.fn().mockImplementation(async ({ data }) => ({
    id: 1n, createdAt: new Date(), user: { name: 'Fan' }, ...data,
  }));
});

afterEach(() => {
  prisma.match.findUnique = original.matchFindUnique;
  prisma.ball.findMany = original.ballFindMany;
  prisma.chatMessage.create = original.chatCreate;
  prisma.chatMessage.findMany = original.chatFindMany;
});

const authorization = (userId) => `Bearer ${jwt.sign({ sub: userId }, config.JWT_SECRET)}`;
const send = (target, userId, text) => request(target)
  .post('/api/matches/demo/chat')
  .set('Authorization', authorization(userId))
  .send({ text });

describe('local moderation', () => {
  it('blocks abuse, evasions, links and floods', () => {
    const blocked = [
      'you bitch', 'sh1t umpire', 'f u c k this', 'fu\u200Bck', 'bhenchod', 'gaaaaaandu', 'go die',
      'laude', 'bsdk', 'teri maa ki', 'g@ndu', 'ch*tiya', 'l u n d', 'भोसड़ी के', 'चूतिया', 'गाँडू',
      'free tips at www.scam.example', 'a'.repeat(25), 'buy now '.repeat(10).replace(/buy /g, ''),
    ];
    expect(blocked.filter((text) => screenMessage(text).allowed)).toEqual([]);
  });

  it('lets cricket talk and cheering through', () => {
    const allowed = [
      'Pat Cummins is on fire', 'what a hooker shot', 'sexy cover drive', 'Dickie Bird would give that out',
      'third man for four', 'SIXXXXXX!!!!!!', 'go India go go go', 'that was a shocking drop',
      'kya chakka mara', 'match chhod do', 'gandi bowling', 'Gandhi stadium', 'BCCI', 'chutti le li',
      'sala kya shot tha', 'चक्का मारा', 'लंदन',
    ];
    expect(allowed.filter((text) => !screenMessage(text).allowed)).toEqual([]);
  });

  it('applies the LLM verdict and falls back to the local filter when the LLM fails', async () => {
    const llm = { completeJson: vi.fn().mockResolvedValue({ allowed: false }) };
    const moderate = createModerator({ llm, logger: { warn: vi.fn() } });

    await expect(moderate('subtle insult')).resolves.toEqual({ allowed: false, reason: 'Inappropriate language' });
    await expect(moderate('you bitch')).resolves.toMatchObject({ allowed: false });
    expect(llm.completeJson).toHaveBeenCalledTimes(1);

    llm.completeJson.mockRejectedValue(new Error('timeout'));
    await expect(moderate('great over')).resolves.toMatchObject({ allowed: true });
    llm.completeJson.mockResolvedValue({ verdict: 'unexpected shape' });
    await expect(moderate('great over')).resolves.toMatchObject({ allowed: true });

    llm.completeJson.mockClear();
    await expect(moderate('Subtle insult')).resolves.toMatchObject({ allowed: false });
    await expect(moderate('6!! 🔥')).resolves.toMatchObject({ allowed: true });
    expect(llm.completeJson).not.toHaveBeenCalled();
  });

  it('blocks Gemini scores at 0.7 and falls back to Groq after a Gemini error', async () => {
    const scorer = { score: vi.fn().mockResolvedValue(0.7) };
    const llm = { completeJson: vi.fn().mockResolvedValue({ allowed: true }) };
    const moderate = createModerator({ scorer, llm, logger: { warn: vi.fn() } });

    await expect(moderate('an unclear cricket message')).resolves.toEqual({
      allowed: false,
      reason: 'Inappropriate language',
    });
    expect(llm.completeJson).not.toHaveBeenCalled();

    scorer.score.mockRejectedValue(new Error('Gemini unavailable'));
    await expect(moderate('another unclear cricket message')).resolves.toMatchObject({ allowed: true });
    expect(llm.completeJson).toHaveBeenCalledTimes(1);
  });
});

describe('chat rate limiter', () => {
  it('slides the window and does not count rejected hits', async () => {
    let time = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, enabled: false, now: () => time });
    await limiter.consume('a');
    time = 400;
    await limiter.consume('a');
    time = 600;

    await expect(limiter.consume('a')).resolves.toEqual({ allowed: false, retryAfterMs: 400 });
    await expect(limiter.consume('b')).resolves.toMatchObject({ allowed: true });
    time = 1000;
    await expect(limiter.consume('a')).resolves.toMatchObject({ allowed: true });
    await expect(limiter.consume('a')).resolves.toMatchObject({ allowed: false });
  });
});

describe('chat API', () => {
  const testApp = () => createApp({
    chatRoutes: createChatRouter({
      limiter: createRateLimiter({ limit: 5, windowMs: 10_000, enabled: false }),
    }),
  });

  it('requires a session and a valid body', async () => {
    const app = testApp();
    await request(app).post('/api/matches/demo/chat').send({ text: 'hi' }).expect(401);
    await send(app, '7', 42).expect(400);
    await send(app, '7', 'x'.repeat(281)).expect(400);
    expect(prisma.chatMessage.create).not.toHaveBeenCalled();
  });

  it('returns 422 for abusive or blank messages without saving them', async () => {
    const app = testApp();
    expect((await send(app, '7', 'you bitch').expect(422)).body.error).toBe('Inappropriate language');
    await send(app, '7', '  \n ').expect(422);
    expect(prisma.chatMessage.create).not.toHaveBeenCalled();
  });

  it('returns 429 with Retry-After on the sixth message in the window', async () => {
    const app = testApp();
    for (let index = 0; index < 5; index += 1) await send(app, '7', `ball ${index}`).expect(201);

    const response = await send(app, '7', 'one more').expect(429);

    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(prisma.chatMessage.create).toHaveBeenCalledTimes(5);
    await send(app, '8', 'another fan').expect(201);
  });

  it('only returns chat from the current cycle', async () => {
    prisma.chatMessage.findMany = vi.fn().mockResolvedValue([
      { id: 2n, matchId: 'demo', cycle: 2, userId: 7n, text: 'New match', createdAt: new Date(), user: { name: 'Fan' } },
    ]);

    const response = await request(testApp()).get('/api/matches/demo/chat').expect(200);
    expect(prisma.chatMessage.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { matchId: 'demo', cycle: 2 } }));
    expect(response.body).toMatchObject({ cycle: 2, messages: [{ text: 'New match', cycle: 2 }] });
  });

  it('rejects messages queued for a previous cycle', async () => {
    const response = await request(testApp()).post('/api/matches/demo/chat')
      .set('Authorization', authorization('7'))
      .send({ text: 'A new over', cycle: 1 })
      .expect(409);
    expect(response.body.error).toMatch(/restarted/);
    expect(prisma.chatMessage.create).not.toHaveBeenCalled();
  });

  it('rejects messages if the match resets during moderation', async () => {
    let finishModerating;
    const moderate = vi.fn(() => new Promise((resolve) => { finishModerating = resolve; }));
    const app = createApp({ chatRoutes: createChatRouter({
      limiter: createRateLimiter({ limit: 5, windowMs: 10_000, enabled: false }),
      moderate,
    }) });
    const pending = send(app, '7', 'A new over').then((response) => response);
    await vi.waitFor(() => expect(moderate).toHaveBeenCalled());
    prisma.match.findUnique.mockResolvedValue({ id: 'demo', cycle: 3 });
    finishModerating({ allowed: true, reason: null });

    const response = await pending;
    expect(response.status).toBe(409);
    expect(prisma.chatMessage.create).not.toHaveBeenCalled();
  });

  it('pushes a stored message to WebSocket viewers', async () => {
    const server = createHttpServer();
    await new Promise((resolve) => server.listen(0, resolve));
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=demo`);
    const nextEvent = (type) => new Promise((resolve) => {
      socket.on('message', (data) => {
        const event = JSON.parse(data);
        if (event.type === type) resolve(event);
      });
    });
    try {
      await nextEvent('presence');
      const received = nextEvent('chat');

      await request(server).post('/api/matches/demo/chat').set('Authorization', authorization('9'))
        .send({ text: '  what a catch!  ', clientId: 'abc' }).expect(201);

      expect((await received).message)
        .toMatchObject({ id: '1', userId: '9', name: 'Fan', text: 'what a catch!', clientId: 'abc' });
      expect(prisma.chatMessage.create.mock.calls[0][0].data).not.toHaveProperty('clientId');
    } finally {
      socket.close();
      await server.realtimeHub.close();
      server.close();
    }
  });
});
