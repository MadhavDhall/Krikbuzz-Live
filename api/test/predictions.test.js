import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { nextOpenOver, overOutcome, rankLeaderboard, scorePrediction } from '../src/domain/predictions.js';
import { settlePredictions } from '../src/services/predictionService.js';

const original = {
  matchFindUnique: prisma.match.findUnique,
  ballFindFirst: prisma.ball.findFirst,
  ballFindMany: prisma.ball.findMany,
  predictionCreate: prisma.prediction.create,
  predictionFindMany: prisma.prediction.findMany,
  predictionGroupBy: prisma.prediction.groupBy,
  predictionUpdateMany: prisma.prediction.updateMany,
  userFindMany: prisma.user.findMany,
  transaction: prisma.$transaction,
};

afterEach(() => {
  prisma.match.findUnique = original.matchFindUnique;
  prisma.ball.findFirst = original.ballFindFirst;
  prisma.ball.findMany = original.ballFindMany;
  prisma.prediction.create = original.predictionCreate;
  prisma.prediction.findMany = original.predictionFindMany;
  prisma.prediction.groupBy = original.predictionGroupBy;
  prisma.prediction.updateMany = original.predictionUpdateMany;
  prisma.user.findMany = original.userFindMany;
  prisma.$transaction = original.transaction;
});

const match = { id: 'demo', status: 'live', cycle: 2, currentInnings: 1, formatOvers: 20 };
const ball = (over, runsOffBat, overrides = {}) => ({
  cycle: 2, innings: 1, over, runsOffBat, extras: 0, legalBall: true, ...overrides,
});

describe('prediction rules', () => {
  it('scores exact, adjacent and missed buckets at their boundaries', () => {
    expect([5, 6, 10, 11].map((runs) => scorePrediction('6-10', runs))).toEqual([3, 10, 10, 3]);
    expect(scorePrediction('0-5', 11)).toBe(0);
    expect(scorePrediction('11+', 5)).toBe(0);
  });

  it('settles on the sixth legal ball or innings end, and voids overs never bowled', () => {
    const fiveLegalAndAWide = [...Array(5).fill(ball(3, 1)), ball(3, 0, { extras: 1, legalBall: false })];
    const target = { cycle: 2, innings: 1 };

    expect(overOutcome(match, target, fiveLegalAndAWide)).toEqual({ settled: false, runs: null });
    expect(overOutcome(match, target, [...fiveLegalAndAWide, ball(3, 4)])).toEqual({ settled: true, runs: 10 });
    expect(overOutcome({ ...match, currentInnings: 2 }, target, fiveLegalAndAWide)).toEqual({ settled: true, runs: 6 });
    expect(overOutcome({ ...match, cycle: 3 }, target, [])).toEqual({ settled: true, runs: null });
  });

  it('opens the next unstarted over, rolling into the second innings', () => {
    expect(nextOpenOver(match, [])).toEqual({ innings: 1, over: 1 });
    expect(nextOpenOver(match, [ball(4, 0)])).toEqual({ innings: 1, over: 5 });
    expect(nextOpenOver(match, [ball(20, 0)])).toEqual({ innings: 2, over: 1 });
    expect(nextOpenOver({ ...match, status: 'completed' }, [])).toBeNull();
  });

  it('ranks by points then exact hits and shares a rank on a full tie', () => {
    const group = (userId, pointsAwarded, count) => ({ userId, pointsAwarded, _count: { _all: count } });
    const ranked = rankLeaderboard([group(1n, 3, 4), group(2n, 10, 1), group(2n, 0, 2), group(3n, 10, 1), group(4n, 3, 4)]);

    expect(ranked.map(({ userId, rank, points }) => [userId, rank, points])).toEqual([
      ['1', 1, 12], ['4', 1, 12], ['2', 3, 10], ['3', 3, 10],
    ]);
  });
});

describe('prediction API', () => {
  const authorization = `Bearer ${jwt.sign({ sub: '7' }, config.JWT_SECRET)}`;
  const submit = (body) => request(createApp())
    .post('/api/matches/demo/predictions')
    .set('Authorization', authorization)
    .send(body);
  const pick = { innings: 1, over: 4, bucket: '6-10' };

  it('requires a session and a valid body, then stores the pick for the current cycle', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue(match);
    prisma.ball.findFirst = vi.fn().mockResolvedValue(null);
    prisma.prediction.create = vi.fn().mockImplementation(async ({ data }) => ({
      id: 1n, actualRuns: null, pointsAwarded: null, scoredAt: null, ...data,
    }));

    await request(createApp()).post('/api/matches/demo/predictions').send(pick).expect(401);
    await submit({ ...pick, bucket: '7' }).expect(400);
    const response = await submit({ ...pick, userId: '99', cycle: 2 }).expect(201);

    expect(response.body.prediction).toMatchObject({ ...pick, cycle: 2, status: 'pending' });
    expect(prisma.prediction.create.mock.calls[0][0].data).toMatchObject({ userId: 7n, cycle: 2 });
  });

  it('returns 409 for started, past or duplicate overs', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue({ ...match, currentInnings: 2 });
    prisma.ball.findFirst = vi.fn().mockResolvedValue(null);
    prisma.prediction.create = vi.fn().mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));

    expect((await submit(pick).expect(409)).body.error).toMatch(/locked/);
    expect(prisma.prediction.create).not.toHaveBeenCalled();

    expect((await submit({ ...pick, innings: 2 }).expect(409)).body.error).toMatch(/already/);

    prisma.ball.findFirst = vi.fn().mockResolvedValue({ id: 1n });
    expect((await submit({ ...pick, innings: 2 }).expect(409)).body.error).toMatch(/locked/);
    expect(prisma.ball.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { matchId: 'demo', cycle: 2, innings: 2, over: { gte: 4 } },
    }));
  });

  it('rejects premature second-innings predictions before the first innings final over starts', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue(match);
    prisma.ball.findFirst = vi.fn().mockResolvedValue(null);
    prisma.prediction.create = vi.fn();

    expect((await submit({ innings: 2, over: 1, bucket: '6-10' }).expect(409)).body.error).toMatch(/locked/);
    expect(prisma.prediction.create).not.toHaveBeenCalled();

    prisma.ball.findFirst = vi.fn()
      .mockResolvedValueOnce({ id: 1n })
      .mockResolvedValueOnce(null);
    prisma.prediction.create = vi.fn().mockImplementation(async ({ data }) => ({
      id: 2n, actualRuns: null, pointsAwarded: null, scoredAt: null, ...data,
    }));
    await submit({ innings: 2, over: 1, bucket: '6-10' }).expect(201);
  });

  it('rejects a pick submitted for an earlier cycle', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue(match);
    prisma.ball.findFirst = vi.fn();
    expect((await submit({ ...pick, cycle: 1 }).expect(409)).body.error).toMatch(/restarted/);
    expect(prisma.ball.findFirst).not.toHaveBeenCalled();
  });

  it('scopes leaderboard and own picks to the current cycle', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue(match);
    prisma.prediction.groupBy = vi.fn().mockResolvedValue([]);
    prisma.prediction.findMany = vi.fn().mockResolvedValue([]);
    prisma.user.findMany = vi.fn().mockResolvedValue([]);

    const leaderboard = await request(createApp()).get('/api/matches/demo/leaderboard').expect(200);
    const mine = await request(createApp()).get('/api/matches/demo/predictions/me')
      .set('Authorization', authorization).expect(200);

    expect(leaderboard.body.leaderboard).toEqual([]);
    expect(mine.body).toEqual({ predictions: [], standing: null });
    expect(prisma.prediction.groupBy).toHaveBeenCalledTimes(2);
    expect(prisma.prediction.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { matchId: 'demo', cycle: 2, pointsAwarded: { not: null } },
    }));
    expect(prisma.prediction.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { matchId: 'demo', cycle: 2, userId: 7n },
    }));
  });

  it('settles only finished overs and never rescored rows', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue(match);
    prisma.prediction.findMany = vi.fn().mockResolvedValue([
      { id: 1n, cycle: 2, innings: 1, over: 3, bucket: '6-10' },
      { id: 2n, cycle: 2, innings: 1, over: 3, bucket: '11+' },
      { id: 3n, cycle: 2, innings: 1, over: 4, bucket: '0-5' },
    ]);
    prisma.ball.findMany = vi.fn().mockResolvedValue(Array(6).fill(ball(3, 1)));
    prisma.prediction.updateMany = vi.fn((args) => args);
    prisma.$transaction = vi.fn().mockResolvedValue([]);

    await expect(settlePredictions('demo')).resolves.toEqual([{ cycle: 2, innings: 1, over: 3, runs: 6 }]);

    expect(prisma.prediction.updateMany.mock.calls.map(([args]) => [args.where, args.data.pointsAwarded])).toEqual([
      [{ id: { in: [1n] }, scoredAt: null }, 10],
      [{ id: { in: [2n] }, scoredAt: null }, 3],
    ]);
  });
});
