import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { restartCompletedMatch } from '../src/services/ballService.js';
import { aiService } from '../src/services/aiService.js';

const original = {
  replayDir: config.REPLAY_DIR,
  userFindUnique: prisma.user.findUnique,
  matchFindUnique: prisma.match.findUnique,
  matchFindMany: prisma.match.findMany,
  ballFindMany: prisma.ball.findMany,
  transaction: prisma.$transaction,
};

afterEach(() => {
  config.REPLAY_DIR = original.replayDir;
  prisma.user.findUnique = original.userFindUnique;
  prisma.match.findUnique = original.matchFindUnique;
  prisma.match.findMany = original.matchFindMany;
  prisma.ball.findMany = original.ballFindMany;
  prisma.$transaction = original.transaction;
  vi.restoreAllMocks();
});

function token(id) {
  return jwt.sign({ sub: String(id) }, config.JWT_SECRET, { expiresIn: '1h' });
}

describe('match API contract', () => {
  it('paginates match history without discarding older fixtures', async () => {
    const matches = Array.from({ length: 26 }, (_, index) => ({
      id: `match-${index}`, cycle: 1, currentInnings: 1, formatOvers: 20,
      battingTeamId: 1n, status: 'completed', squads: [],
    }));
    prisma.match.findMany = vi.fn().mockResolvedValue(matches);
    prisma.ball.findMany = vi.fn().mockResolvedValue([]);
    const response = await request(createApp()).get('/api/matches').expect(200);
    expect(response.body.matches).toHaveLength(25);
    expect(response.body.nextCursor).toBe('match-24');
    expect(prisma.match.findMany.mock.calls[0][0]).toMatchObject({ take: 26 });
    prisma.match.findUnique = vi.fn().mockResolvedValue(null);
    await request(createApp()).get('/api/matches?cursor=unknown').expect(400);
  });

  it('validates and replays the global ball sequence in ascending order', async () => {
    prisma.match.findUnique = vi.fn().mockResolvedValue({ id: 'demo', cycle: 3 });
    prisma.ball.findMany = vi.fn().mockResolvedValue([
      { id: 12n, matchId: 'demo', cycle: 2, seq: 4, strikerId: 1n, nonStrikerId: 2n, bowlerId: 9n, dismissedPlayerId: null },
      { id: 13n, matchId: 'demo', cycle: 3, seq: 5, strikerId: 1n, nonStrikerId: 2n, bowlerId: 9n, dismissedPlayerId: null },
    ]);

    const invalid = await request(createApp()).get('/api/matches/demo/balls?since=1.5');
    expect(invalid.status).toBe(400);

    const response = await request(createApp()).get('/api/matches/demo/balls?since=3');
    expect(response.status).toBe(200);
    expect(response.body.balls).toMatchObject([
      { cycle: 2, seq: 4, strikerId: '1', nonStrikerId: '2', bowlerId: '9' },
      { cycle: 3, seq: 5 },
    ]);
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
    config.REPLAY_DIR = '/nonexistent-replay-dir';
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
    expect(generateCommentary).not.toHaveBeenCalled();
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
      team: {
        findMany: vi.fn().mockResolvedValue(Array.from({ length: 6 }, (_, index) => ({
          id: BigInt((index + 1) * 10), name: `Team ${index + 1}`,
          players: Array.from({ length: 11 }, (_, player) => ({ id: BigInt(index * 11 + player + 1), role: 'batter' })),
        }))),
      },
      matchSquad: { deleteMany: vi.fn(), createMany: vi.fn() },
    };
    prisma.$transaction = vi.fn((callback) => callback(tx));

    await restartCompletedMatch('demo');

    expect(tx.match.update.mock.calls[0][0].data).toMatchObject({
      status: 'live',
      cycle: { increment: 1 },
      aiCommentaryEnabled: false,
      currentInnings: 1,
      battingTeamId: 10n,
      bowlingTeamId: 50n,
      winnerTeamId: null,
      targetRuns: null,
      resultText: null,
    });
    expect(tx.match.update.mock.calls[0][0].data).not.toHaveProperty('lastSeq');
    expect(tx.matchSquad.createMany.mock.calls[0][0].data).toHaveLength(22);
  });

  it('retains balls while pruning old cycle-scoped data and preserving unscoped chat', async () => {
    const completedMatch = {
      id: 'demo',
      status: 'completed',
      cycle: 7,
      lastSeq: 1120,
      teamAId: 10n,
      teamBId: 20n,
      title: 'Old matchup',
    };
    const tx = {
      match: {
        findUnique: vi.fn().mockResolvedValue(completedMatch),
        update: vi.fn().mockImplementation(({ data }) => ({ ...completedMatch, ...data, cycle: 8 })),
      },
      team: {
        findMany: vi.fn().mockResolvedValue(Array.from({ length: 6 }, (_, index) => ({
          id: BigInt((index + 1) * 10),
          name: `Team ${index + 1}`,
          shortName: `T${index + 1}`,
          players: Array.from({ length: 11 }, (_, player) => ({
            id: BigInt(index * 11 + player + 1),
            role: 'batter',
          })),
        }))),
      },
      matchSquad: { deleteMany: vi.fn(), createMany: vi.fn() },
      ball: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      prediction: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      chatMessage: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      inningsSummary: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };
    prisma.$transaction = vi.fn((callback) => callback(tx));

    await restartCompletedMatch('demo');

    expect(tx.ball.deleteMany).not.toHaveBeenCalled();
    expect(tx.prediction.deleteMany).toHaveBeenCalledWith({
      where: { matchId: 'demo', cycle: { lt: 4 } },
    });
    expect(tx.chatMessage.deleteMany).toHaveBeenCalledWith({
      where: { matchId: 'demo', cycle: { not: null, lt: 4 } },
    });
    expect(tx.inningsSummary.deleteMany).toHaveBeenCalledWith({
      where: { matchId: 'demo', cycle: { lt: 4 } },
    });
  });

  it('rotates through all 30 ordered pairings without changing match IDs', async () => {
    let cycle = 0;
    const teams = Array.from({ length: 6 }, (_, index) => ({
      id: BigInt(index + 1), name: `Team ${index + 1}`,
      players: Array.from({ length: 11 }, (_, player) => ({ id: BigInt(index * 11 + player + 1), role: 'batter' })),
    }));
    const tx = {
      match: {
        findUnique: vi.fn().mockImplementation(() => ({ id: 'demo', status: 'completed', cycle, teamAId: 1n, teamBId: 2n })),
        update: vi.fn().mockImplementation(({ data }) => ({ ...data, id: 'demo', status: 'live', cycle: ++cycle, lastSeq: 0 })),
      },
      team: { findMany: vi.fn().mockResolvedValue(teams) },
      matchSquad: { deleteMany: vi.fn(), createMany: vi.fn() },
      ball: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      prediction: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      chatMessage: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      inningsSummary: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };
    prisma.$transaction = vi.fn((callback) => callback(tx));
    const pairs = new Set();
    for (let index = 0; index < 30; index += 1) {
      const match = await restartCompletedMatch('demo');
      expect(match.id).toBe('demo');
      pairs.add(`${match.teamAId}:${match.teamBId}`);
    }
    expect(pairs.size).toBe(30);
  });
});
