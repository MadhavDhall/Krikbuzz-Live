import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth } from '../auth.js';
import { requireAdmin } from '../middleware/roles.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { buildScorecard } from '../domain/scorecard.js';
import { nextOpenOver } from '../domain/predictions.js';
import { recordDelivery } from '../services/ballService.js';
import { matchCache } from '../realtime/index.js';

export const matchesRouter = Router();
const deliverySchema = z.object({
  runsOffBat: z.number().int().min(0).max(6).optional(),
  extras: z.number().int().min(0).max(5).optional(),
  extraType: z.enum(['none', 'wide', 'no_ball', 'bye', 'leg_bye']).optional(),
  wicketType: z.enum(['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket']).nullable().optional(),
}).strict();
const jsonSafe = (value) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item));

matchesRouter.get('/', asyncHandler(async (request, response) => {
  const cursor = request.query.cursor;
  if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length < 1 || cursor.length > 100)) {
    return response.status(400).json({ error: 'Invalid match cursor' });
  }
  if (cursor && !await prisma.match.findUnique({ where: { id: cursor }, select: { id: true } })) {
    return response.status(400).json({ error: 'Invalid match cursor' });
  }
  const matches = await prisma.match.findMany({
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 26,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      teamA: true,
      teamB: true,
      battingTeam: true,
      bowlingTeam: true,
      winnerTeam: true,
      squads: { include: { team: true, player: true }, orderBy: { battingOrder: 'asc' } },
    },
  });
  const hasMore = matches.length > 25;
  if (hasMore) matches.pop();
  if (!matches.length) return response.json({ matches: [], nextCursor: null });

  const balls = await prisma.ball.findMany({
    where: {
      OR: matches.map((match) => ({
        matchId: match.id,
        cycle: match.cycle,
      })),
    },
    orderBy: { seq: 'asc' },
  });
  const responseMatches = matches.map((match) => {
    const innings = [1, 2].map((inningsNumber) => {
      const team = inningsNumber === 1 ? match.teamA : match.teamB;
      const inningsBalls = balls.filter((ball) => ball.matchId === match.id && ball.innings === inningsNumber);
      const battingOrder = match.squads.filter((squad) => squad.teamId === team.id);
      return {
        innings: inningsNumber,
        team,
        score: buildScorecard(inningsBalls, {
          targetRuns: inningsNumber === 2 ? match.targetRuns : null,
          formatOvers: match.formatOvers,
          battingOrder,
          playerDetails: match.squads,
          inningsComplete: match.status === 'completed' || inningsNumber < match.currentInnings,
        }),
      };
    });
    return {
      ...match,
      score: innings[match.currentInnings - 1].score,
      innings,
    };
  });

  response.json(jsonSafe({ matches: responseMatches, nextCursor: hasMore ? matches.at(-1).id : null }));
}));

matchesRouter.get('/:id/balls', asyncHandler(async (request, response) => {
  const sinceValue = request.query.since ?? '0';
  if (typeof sinceValue !== 'string' || !/^\d+$/.test(sinceValue)) {
    return response.status(400).json({ error: 'since must be a non-negative integer' });
  }
  const since = Number(sinceValue);
  if (!Number.isSafeInteger(since)) {
    return response.status(400).json({ error: 'since must be a non-negative integer' });
  }

  const match = await prisma.match.findUnique({ where: { id: request.params.id }, select: { id: true, cycle: true } });
  if (!match) return response.status(404).json({ error: 'Match not found' });
  const balls = await prisma.ball.findMany({
    where: { matchId: match.id, cycle: match.cycle, seq: { gt: since } },
    orderBy: { seq: 'asc' },
  });
  response.json(jsonSafe({ balls }));
}));

matchesRouter.get('/:id', asyncHandler(async (request, response) => {
  const cached = await matchCache.getMatch(request.params.id);
  if (cached) return response.json(cached);
  const match = await prisma.match.findUnique({
    where: { id: request.params.id },
    include: {
      teamA: true,
      teamB: true,
      battingTeam: true,
      bowlingTeam: true,
      winnerTeam: true,
      squads: { include: { player: true, team: true }, orderBy: { battingOrder: 'asc' } },
    },
  });
  if (!match) return response.status(404).json({ error: 'Match not found' });

  const balls = await prisma.ball.findMany({
    where: { matchId: match.id, cycle: match.cycle },
    orderBy: { seq: 'asc' },
  });
  const innings = [1, 2].map((inningsNumber) => {
    const inningsBalls = balls.filter((ball) => ball.innings === inningsNumber);
    const teamId = inningsNumber === 1 ? match.teamAId : match.teamBId;
    const battingOrder = match.squads.filter((squad) => squad.teamId === teamId);
    const team = inningsNumber === 1 ? match.teamA : match.teamB;
    return {
      innings: inningsNumber,
      team,
      score: buildScorecard(inningsBalls, {
        targetRuns: inningsNumber === 2 ? match.targetRuns : null,
        formatOvers: match.formatOvers,
        battingOrder,
        playerDetails: match.squads,
        inningsComplete: match.status === 'completed' || inningsNumber < match.currentInnings,
      }),
    };
  });
  const activeInnings = innings[match.currentInnings - 1];

  const payload = jsonSafe({
    match: {
      ...match,
      score: activeInnings.score,
      innings,
      players: match.squads,
      recentBalls: balls.slice(-12).reverse(),
      overBalls: balls,
      openOver: nextOpenOver(match, balls),
    },
  });
  await matchCache.setMatch(request.params.id, payload);
  response.json(payload);
}));

matchesRouter.post('/:id/simulate', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const parsed = deliverySchema.safeParse(request.body ?? {});
  if (!parsed.success) return response.status(400).json({ error: 'Invalid delivery override' });

  const result = await recordDelivery(request.params.id, parsed.data, { allowPaused: true });
  response.status(201).json(jsonSafe(result));
}));
