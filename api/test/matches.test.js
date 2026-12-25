import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { restartCompletedMatch } from '../src/services/ballService.js';
import { aiService } from '../src/services/aiService.js';

const original = {
  userFindUnique: prisma.user.findUnique,
  matchFindUnique: prisma.match.findUnique,
  ballFindMany: prisma.ball.findMany,
  transaction: prisma.$transaction,
};

afterEach(() => {
  prisma.user.findUnique = original.userFindUnique;
  prisma.match.findUnique = original.matchFindUnique;
  prisma.ball.findMany = original.ballFindMany;
  prisma.$transaction = original.transaction;
  vi.restoreAllMocks();
});

function token(id) {
  return jwt.sign({ sub: String(id) }, config.JWT_SECRET, { expiresIn: '1h' });
}

describe('match API contract', () => {
  it('validates and replays the global ball sequence in ascending order', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue({ id: 'demo' });
    prisma.ball.findMany = vi.fn().mockResolvedValue([
      { id: 12n, matchId: 'demo', seq: 4, strikerId: 1n, nonStrikerId: 2n, bowlerId: 9n, dismissedPlayerId: null },
    ]);

    const invalid = await request(createApp()).get('/api/matches/demo/balls?since=1.5');
    expect(invalid.status).toBe(400);

    const response = await request(createApp()).get('/api/matches/demo/balls?since=3');
    expect(response.status).toBe(200);
    expect(response.body.balls).toMatchObject([{ seq: 4, strikerId: '1', nonStrikerId: '2', bowlerId: '9' }]);
    expect(prisma.ball.findMany.mock.calls[0][0]).toMatchObject({
      where: { matchId: 'demo', seq: { gt: 3 } },
      orderBy: { seq: 'asc' },
    });

    prisma.match.findUnique = vi.fn().mockResolvedValue(null);
    expect((await request(createApp()).get('/api/matches/missing/balls')).status).toBe(404);
  });

  it('requires an admin and persists a valid override with current batter and bowler IDs', async () => {
    const teamAId = 10n;
    const teamBId = 20n;
    const match = {
      id: 'demo',
      status: 'live',
      cycle: 1,
      currentInnings: 1,
      formatOvers: 20,
      lastSeq: 0,
      battingTeamId: teamAId,
      bowlingTeamId: teamBId,
      teamAId,
      teamBId,
      targetRuns: null,
    };
    const squads = (teamId, offset, role = 'batter') => Array.from({ length: 11 }, (_, index) => ({
      playerId: BigInt(offset + index + 1),
      teamId,
      battingOrder: index + 1,
      player: { name: `Player ${offset + index + 1}`, role },
    }));
    const battingSquad = squads(teamAId, 0);
    const bowlingSquad = squads(teamBId, 100, 'bowler');
    const tx = {
      match: {
        findUnique: vi.fn().mockResolvedValue(match),
        update: vi.fn().mockResolvedValue({ ...match, lastSeq: 1 }),
      },
      matchSquad: {
        findMany: vi.fn()
          .mockResolvedValueOnce(battingSquad)
          .mockResolvedValueOnce(bowlingSquad),
      },
      ball: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockImplementation(({ data }) => ({ id: 500n, ...data })),
      },
    };
    prisma.$transaction = vi.fn((callback) => callback(tx));
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: false });
    const generateCommentary = vi.spyOn(aiService, 'generateCommentary').mockResolvedValue('generated');

    const fanResponse = await request(createApp())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token(7)}`)
      .send({ runsOffBat: 4 });
    expect(fanResponse.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();

    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: true });
    const response = await request(createApp())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token(8)}`)
      .send({ runsOffBat: 4 });

    expect(response.status).toBe(201);
    expect(response.body.ball).toMatchObject({
      seq: 1,
      runsOffBat: 4,
      strikerId: '1',
      nonStrikerId: '2',
      bowlerId: '101',
      commentary: 'FOUR! Finds the boundary.',
    });
    expect(tx.ball.create.mock.calls[0][0].data).toMatchObject({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      legalBall: true,
      ballInOver: 1,
    });
    expect(generateCommentary).not.toHaveBeenCalled();

    tx.match.update.mockResolvedValue({ ...match, lastSeq: 2, aiCommentaryEnabled: true });
    tx.matchSquad.findMany.mockResolvedValueOnce(battingSquad).mockResolvedValueOnce(bowlingSquad);
    await request(createApp())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token(8)}`)
      .send({ runsOffBat: 4 })
      .expect(201);
    expect(generateCommentary).toHaveBeenCalledOnce();
  });

  it('starts a new demo cycle without resetting the match-wide sequence', async () => {
    const completedMatch = {
      id: 'demo',
      status: 'completed',
      cycle: 3,
      lastSeq: 480,
      currentInnings: 2,
      teamAId: 10n,
      teamBId: 20n,
      battingTeamId: 20n,
      bowlingTeamId: 10n,
      winnerTeamId: 10n,
      targetRuns: 150,
      resultText: '12 runs',
    };
    const tx = {
      match: {
        findUnique: vi.fn().mockResolvedValue(completedMatch),
        update: vi.fn().mockImplementation(({ data }) => ({ ...completedMatch, ...data, cycle: 4 })),
      },
    };
    prisma.$transaction = vi.fn((callback) => callback(tx));

    await restartCompletedMatch('demo');

    expect(tx.match.update.mock.calls[0][0].data).toMatchObject({
      status: 'live',
      cycle: { increment: 1 },
      aiCommentaryEnabled: false,
      currentInnings: 1,
      battingTeamId: 10n,
      bowlingTeamId: 20n,
      winnerTeamId: null,
      targetRuns: null,
      resultText: null,
    });
    expect(tx.match.update.mock.calls[0][0].data).not.toHaveProperty('lastSeq');
  });
});
