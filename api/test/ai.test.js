import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGroqClient, createGroqPool } from '../src/ai/llmClient.js';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { buildCommentaryFacts, checkQuestionScope, buildMatchFactSheet, verifyNumericClaims } from '../src/domain/aiFacts.js';
import { matchCache, realtimeBus } from '../src/realtime/index.js';
import { createAIRouter } from '../src/routes/ai.js';
import { createAIService } from '../src/services/aiService.js';
import { config } from '../src/config.js';

afterEach(() => vi.restoreAllMocks());

describe('Groq JSON client', () => {
  it('closes an unused lazy Redis quota connection without connecting', async () => {
    const pool = createGroqPool({ apiKeys: [], model: 'test-model', redisUrl: 'redis://127.0.0.1:6379' });
    await expect(pool.close()).resolves.toBeUndefined();
  });

  it('explicitly requests JSON even when the caller does not mention it', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"commentary":"Four runs."}' } }] }),
    });
    const client = createGroqClient({ apiKey: 'test', model: 'test-model', fetchImpl });
    await expect(client.completeJson({ system: 'Describe the delivery.', user: '{}' }))
      .resolves.toEqual({ commentary: 'Four runs.' });
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toMatch(/json/i);
  });
});

describe('ball commentary', () => {
  it('persists and broadcasts generated commentary and invalidates the match cache', async () => {
    const match = {
      id: 'demo', cycle: 1, aiCommentaryEnabled: true, title: 'Demo', venue: 'Test', status: 'live',
      teamAId: 10n, teamBId: 20n, teamA: { name: 'Mumbai Mariners' }, teamB: { name: 'Delhi Dynamos' },
      formatOvers: 20, currentInnings: 1, targetRuns: null,
      squads: [
        { teamId: 10n, playerId: 1n, player: { name: 'Batter', role: 'batter' } },
        { teamId: 10n, playerId: 2n, player: { name: 'Partner', role: 'batter' } },
        { teamId: 20n, playerId: 3n, player: { name: 'Bowler', role: 'bowler' } },
      ],
    };
    const ball = { id: 1n, cycle: 1, seq: 1, innings: 1, over: 1, ballInOver: 1, strikerId: 1n,
      nonStrikerId: 2n, bowlerId: 3n, runsOffBat: 4, extras: 0, extraType: 'none',
      wicketType: null, legalBall: true };
    vi.spyOn(prisma.match, 'findUnique').mockResolvedValue(match);
    vi.spyOn(prisma.ball, 'findMany').mockResolvedValue([
      ball,
      { ...ball, id: 2n, seq: 2, ballInOver: 2, runsOffBat: 6 },
    ]);
    const update = vi.spyOn(prisma.ball, 'update').mockResolvedValue({});
    const invalidate = vi.spyOn(matchCache, 'invalidateMatch').mockResolvedValue();
    const publish = vi.spyOn(realtimeBus, 'publish').mockResolvedValue();
    const commentaryLlm = { completeJson: vi.fn().mockResolvedValue([{ idx: 1, line: 'Four runs for Batter.' }]) };

    await expect(createAIService({ commentaryLlm }).generateCommentary('demo', ball))
      .resolves.toBe('Four runs for Batter.');
    expect(commentaryLlm.completeJson).toHaveBeenCalledOnce();
    expect(JSON.parse(commentaryLlm.completeJson.mock.calls[0][0].user)).toMatchObject({
      batter: 'Batter', bowler: 'Bowler', teamScore: { runs: 4, wickets: 0, overs: '0.1' },
    });
    expect(update).toHaveBeenCalledWith({ where: { id: 1n }, data: { commentary: 'Four runs for Batter.' } });
    expect(invalidate).toHaveBeenCalledWith('demo');
    expect(publish).toHaveBeenCalledWith('match:demo', {
      type: 'commentary', matchId: 'demo', seq: 1, commentary: 'Four runs for Batter.',
    });
    commentaryLlm.completeJson.mockRejectedValue(new Error('rate limited'));
    const logger = { warn: vi.fn() };
    await expect(createAIService({ commentaryLlm, logger }).generateCommentary('demo', {
      ...ball, commentary: 'FOUR! Finds the boundary.',
    })).resolves.toBe('FOUR! Finds the boundary.');
    expect(logger.warn).toHaveBeenCalled();
    commentaryLlm.completeJson.mockResolvedValue([{ idx: 1, line: 'A record 999 runs.' }]);
    await expect(createAIService({ commentaryLlm, logger }).generateCommentary('demo', {
      ...ball, commentary: 'FOUR! Finds the boundary.',
    })).resolves.toBe('FOUR! Finds the boundary.');
    commentaryLlm.completeJson.mockClear();
    await expect(createAIService({ commentaryLlm }).generateCommentary('demo', {
      ...ball, cycle: 0, commentary: 'FOUR! Finds the boundary.',
    })).resolves.toBe('FOUR! Finds the boundary.');
    expect(commentaryLlm.completeJson).not.toHaveBeenCalled();
    vi.spyOn(prisma.match, 'findUnique').mockResolvedValue({ ...match, aiCommentaryEnabled: false });
    await createAIService({ commentaryLlm }).generateCommentary('demo', { ...ball, commentary: 'Four.' });
    expect(commentaryLlm.completeJson).not.toHaveBeenCalled();
  });

  it('does not call the provider for queued balls after commentary is disabled', async () => {
    let release;
    const firstCall = new Promise((resolve) => { release = resolve; });
    const match = { cycle: 1, aiCommentaryEnabled: true, teamAId: 1n, teamBId: 2n,
      teamA: { name: 'A' }, teamB: { name: 'B' }, currentInnings: 1, formatOvers: 20, squads: [] };
    const ball = { id: 1n, cycle: 1, seq: 1, innings: 1, over: 1, ballInOver: 1, runsOffBat: 0,
      extras: 0, extraType: 'none', legalBall: true, commentary: 'Dot ball.' };
    const findMatch = vi.spyOn(prisma.match, 'findUnique').mockResolvedValue(match);
    vi.spyOn(prisma.ball, 'findMany').mockResolvedValue([]);
    vi.spyOn(prisma.ball, 'update').mockResolvedValue({});
    vi.spyOn(matchCache, 'invalidateMatch').mockResolvedValue();
    vi.spyOn(realtimeBus, 'publish').mockResolvedValue();
    const commentaryLlm = { completeJson: vi.fn().mockReturnValue(firstCall) };
    const service = createAIService({ commentaryLlm, queueConcurrency: 1 });
    const first = service.generateCommentary('demo', ball);
    await vi.waitFor(() => expect(commentaryLlm.completeJson).toHaveBeenCalledOnce());
    const second = service.generateCommentary('demo', { ...ball, id: 2n, seq: 2 });
    findMatch.mockResolvedValue({ ...match, aiCommentaryEnabled: false });
    release([{ idx: 1, line: 'Dot ball.' }]);
    await Promise.all([first, second]);
    expect(commentaryLlm.completeJson).toHaveBeenCalledOnce();
  });

  it('uses a deterministic fallback when no provider is configured', async () => {
    const ball = { id: 2n, seq: 2, runsOffBat: 1, extras: 0, extraType: 'none' };
    const update = vi.spyOn(prisma.ball, 'update').mockResolvedValue({});
    vi.spyOn(matchCache, 'invalidateMatch').mockResolvedValue();
    vi.spyOn(realtimeBus, 'publish').mockResolvedValue();
    await expect(createAIService().generateCommentary('demo', ball)).resolves.toBe('1 run.');
    expect(update).toHaveBeenCalledWith({ where: { id: 2n }, data: { commentary: '1 run.' } });
  });
});

describe('grounded AI helpers', () => {
  it('refuses off-match questions and approves cricket questions', () => {
    expect(checkQuestionScope('what is the weather in Mumbai')).toMatchObject({ answerable: false });
    expect(checkQuestionScope('who won the 2011 World Cup')).toMatchObject({ answerable: false });
    expect(checkQuestionScope('who is the top scorer')).toMatchObject({ answerable: true });
  });

  it('catches hallucinated numbers outside the fact sheet', () => {
    const sheet = { allowedNumbers: ['4', '120', '10'] };
    expect(verifyNumericClaims('The player scored 120 runs.', sheet).valid).toBe(true);
    expect(verifyNumericClaims('Mumbai Mariners won by 2011 runs.', sheet)).toEqual({
      valid: false,
      ungrounded: ['2011'],
    });
  });

  it('builds exact top scorer and last-ball facts from persisted deliveries', () => {
    const match = {
      id: 'demo', cycle: 1, title: 'Demo', venue: 'Test', status: 'live',
      teamAId: 10n, teamBId: 20n, teamA: { name: 'Mumbai Mariners' }, teamB: { name: 'Delhi Dynamos' },
      formatOvers: 20, currentInnings: 1, targetRuns: null,
      squads: [
        { teamId: 10n, playerId: 1n, player: { name: 'Aarav Mehta', role: 'batter' } },
        { teamId: 10n, playerId: 2n, player: { name: 'Rohan Kulkarni', role: 'batter' } },
        { teamId: 20n, playerId: 3n, player: { name: 'Tushar Ahlawat', role: 'bowler' } },
      ],
    };
    const balls = [
      { innings: 1, over: 1, ballInOver: 1, seq: 1, strikerId: 1n, nonStrikerId: 2n, bowlerId: 3n,
        runsOffBat: 4, extras: 0, extraType: 'none', wicketType: null, legalBall: true },
      { innings: 1, over: 1, ballInOver: 2, seq: 2, strikerId: 1n, nonStrikerId: 2n, bowlerId: 3n,
        runsOffBat: 6, extras: 0, extraType: 'none', wicketType: null, legalBall: true },
    ];
    const facts = buildMatchFactSheet(match, balls);
    expect(facts.topScorer).toMatchObject({ name: 'Aarav Mehta', runs: 10 });
    expect(facts.lastSixBalls.at(-1)).toMatchObject({ seq: 2, runsOffBat: 6 });
  });

  it('does not count run-outs as bowler hat-trick wickets', () => {
    const match = {
      id: 'demo', cycle: 1, status: 'live', currentInnings: 1, formatOvers: 20,
      teamAId: 1n, teamBId: 2n, teamA: { name: 'A' }, teamB: { name: 'B' },
      squads: [
        { teamId: 1n, playerId: 1n, player: { name: 'Batter' } },
        { teamId: 1n, playerId: 2n, player: { name: 'Partner' } },
        { teamId: 2n, playerId: 3n, player: { name: 'Bowler' } },
      ],
    };
    const ball = {
      innings: 1, over: 1, ballInOver: 1, seq: 1, strikerId: 1n,
      nonStrikerId: 2n, bowlerId: 3n, runsOffBat: 0, extras: 0,
      extraType: 'none', legalBall: true, wicketType: 'bowled',
    };
    const prior = [ball, { ...ball, seq: 2, ballInOver: 2, wicketType: 'caught' }];
    const current = { ...ball, seq: 3, ballInOver: 3, wicketType: 'run_out' };
    expect(buildCommentaryFacts(match, prior, current).events).toMatchObject({
      hatTrickChance: true, hatTrickCompleted: false,
    });
  });
});

describe('innings summaries', () => {
  it('passes completed innings facts to the new prompt and stores its response', async () => {
    const match = {
      id: 'demo', cycle: 1, title: 'A vs B', status: 'live', currentInnings: 2,
      formatOvers: 20, teamAId: 1n, teamBId: 2n, targetRuns: 5,
      teamA: { name: 'A' }, teamB: { name: 'B' },
      squads: [
        { teamId: 1n, playerId: 1n, player: { name: 'Batter' } },
        { teamId: 1n, playerId: 2n, player: { name: 'Partner' } },
        { teamId: 2n, playerId: 3n, player: { name: 'Bowler' } },
      ],
    };
    const ball = {
      innings: 1, over: 1, ballInOver: 1, seq: 1, strikerId: 1n,
      nonStrikerId: 2n, bowlerId: 3n, runsOffBat: 4, extras: 0,
      extraType: 'none', legalBall: true, wicketType: null,
    };
    vi.spyOn(prisma.match, 'findUnique').mockResolvedValue(match);
    vi.spyOn(prisma.ball, 'findMany').mockResolvedValue([ball]);
    vi.spyOn(realtimeBus, 'publish').mockResolvedValue();
    const store = vi.spyOn(prisma.inningsSummary, 'upsert').mockImplementation(async ({ create }) => ({
      id: 1n, ...create, createdAt: new Date('2026-01-01T00:00:00Z'),
    }));
    const llm = { completeJson: vi.fn().mockResolvedValue({
      summary: 'A scored 4 runs. The innings has ended.',
      highlights: ['A boundary', 'No wickets', 'Innings complete'],
    }) };

    const result = await createAIService({ llm }).generateSummary('demo', 1);
    expect(result.summary).toBe('A scored 4 runs. The innings has ended.');
    expect(JSON.parse(llm.completeJson.mock.calls[0][0].user).innings.finalScorecard)
      .toMatchObject({ team: 'A', runs: 4, wickets: 0, target: null });
    expect(store).toHaveBeenCalledOnce();
  });

  it('allows bestPartnership runs and balls from storyFacts in generated summaries', async () => {
    const match = {
      id: 'demo', cycle: 1, title: 'A vs B', status: 'live', currentInnings: 2,
      formatOvers: 20, teamAId: 1n, teamBId: 2n, targetRuns: 11,
      teamA: { name: 'A' }, teamB: { name: 'B' },
      squads: [
        { teamId: 1n, playerId: 1n, player: { name: 'Batter' } },
        { teamId: 1n, playerId: 2n, player: { name: 'Partner' } },
        { teamId: 1n, playerId: 4n, player: { name: 'Finisher' } },
        { teamId: 2n, playerId: 3n, player: { name: 'Bowler' } },
      ],
    };
    const balls = [
      {
        innings: 1, over: 1, ballInOver: 1, seq: 1, strikerId: 1n,
        nonStrikerId: 2n, bowlerId: 3n, runsOffBat: 6, extras: 0,
        extraType: 'none', legalBall: true, wicketType: null,
      },
      {
        innings: 1, over: 1, ballInOver: 2, seq: 2, strikerId: 1n,
        nonStrikerId: 2n, bowlerId: 3n, runsOffBat: 0, extras: 0,
        extraType: 'none', legalBall: true, wicketType: 'bowled',
      },
      {
        innings: 1, over: 1, ballInOver: 3, seq: 3, strikerId: 4n,
        nonStrikerId: 2n, bowlerId: 3n, runsOffBat: 4, extras: 0,
        extraType: 'none', legalBall: true, wicketType: null,
      },
    ];
    vi.spyOn(prisma.match, 'findUnique').mockResolvedValue(match);
    vi.spyOn(prisma.ball, 'findMany').mockResolvedValue(balls);
    vi.spyOn(realtimeBus, 'publish').mockResolvedValue();
    vi.spyOn(prisma.inningsSummary, 'upsert').mockImplementation(async ({ create }) => ({
      id: 1n, ...create, createdAt: new Date('2026-01-01T00:00:00Z'),
    }));
    const llm = { completeJson: vi.fn().mockResolvedValue({
      summary: 'A posted 10/1 in 0.3 overs. Batter and Partner shared a 6-run stand in 2 balls.',
      highlights: ['6-run opening stand', '10 runs total', '1 wicket fell'],
    }) };

    const result = await createAIService({ llm }).generateSummary('demo', 1);
    expect(result.summary).toContain('6-run stand in 2 balls');
  });
});

describe('match AI API', () => {
  it('does not expose the removed live commentary setting', async () => {
    const app = createApp();
    const adminAuthorization = `Bearer ${jwt.sign({ sub: '8' }, config.JWT_SECRET)}`;
    await request(app).put('/api/matches/demo/commentary-settings').set('Authorization', adminAuthorization)
      .send({ enabled: true, cycle: 1 }).expect(404);
  });

  it('validates ask requests and returns grounded response contracts', async () => {
    const answer = vi.fn().mockResolvedValue({ answer: 'Aarav Mehta is the top scorer with 10 runs.', grounded: true, factsUsed: ['top_scorer'] });
    const app = createApp({ aiRoutes: createAIRouter({ answer, summaries: vi.fn().mockResolvedValue([]) }) });
    await request(app).post('/api/matches/demo/ask').send({}).expect(400);
    const response = await request(app).post('/api/matches/demo/ask').send({ question: 'who is the top scorer?' }).expect(200);
    expect(response.body).toMatchObject({ answer: expect.any(String), grounded: true, factsUsed: expect.any(Array) });
  });

  it('returns 404 for summaries of a missing match', async () => {
    const app = createApp({ aiRoutes: createAIRouter({ summaries: vi.fn().mockResolvedValue(null) }) });
    await request(app).get('/api/matches/missing/summaries').expect(404);
  });
});
