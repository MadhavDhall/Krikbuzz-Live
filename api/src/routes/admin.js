import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { requireAuth } from '../auth.js';
import { requireAdmin } from '../middleware/roles.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { pauseMatch, startMatch } from '../services/matchControl.js';
import { cancelReplayJob, listReplayJobsWithProgress, persistReplayJob } from '../simulator/replayCommentary.js';
import { activateReplayCandidate, listReplayCandidates, pruneReplayObjects } from '../simulator/replay.js';

export const adminRouter = Router();
const jsonSafe = (value) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item));

adminRouter.use(requireAuth, requireAdmin);

const replayJobSchema = z.object({
  slotIds: z.array(z.number().int().min(1).max(5)).min(1).max(5),
  mode: z.enum(['one-time', 'daily', 'weekly']),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
  timeZone: z.literal('Asia/Kolkata').optional(),
}).strict();

adminRouter.get('/replay/jobs', asyncHandler(async (_request, response) => {
  const jobs = await listReplayJobsWithProgress(config.REPLAY_DIR, config.REPLAY_INPUT_PATH);
  response.json({ jobs });
}));

adminRouter.post('/replay/jobs', asyncHandler(async (request, response) => {
  const parsed = replayJobSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ error: 'Select valid replay slots and schedule; replay jobs use IST.' });
  const slotIds = [...new Set(parsed.data.slotIds)].sort();
  const scheduledAt = parsed.data.scheduledAt ?? null;
  if (!scheduledAt) return response.status(400).json({ error: 'Replay jobs require an IST start time.' });
  if (scheduledAt && !Number.isFinite(new Date(scheduledAt).getTime())) {
    return response.status(400).json({ error: 'Choose a valid scheduled time.' });
  }
  const job = await persistReplayJob(config.REPLAY_DIR, {
    id: randomUUID(),
    slotIds,
    mode: parsed.data.mode,
    scheduledAt,
    timeZone: 'Asia/Kolkata',
    status: 'pending',
    createdAt: new Date().toISOString(),
  });
  response.status(201).json({ job });
}));

adminRouter.post('/replay/jobs/:id/cancel', asyncHandler(async (request, response) => {
  const job = await cancelReplayJob(config.REPLAY_DIR, request.params.id);
  if (!job) return response.status(404).json({ error: 'Replay job was not found or is already inactive.' });
  response.json({ job });
}));

adminRouter.get('/replay/candidates', asyncHandler(async (_request, response) => {
  const candidates = await listReplayCandidates(config.REPLAY_DIR);
  response.json({ candidates: candidates.map(({ path, slotId }) => ({ path, slotId })) });
}));

const activateReplaySchema = z.object({
  candidatePath: z.string().trim().min(1).max(500),
  slotId: z.number().int().min(1).max(5),
}).strict();

adminRouter.post('/replay/candidates/activate', asyncHandler(async (request, response) => {
  const parsed = activateReplaySchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ error: 'Select a valid replay candidate and slot.' });
  const liveMatches = await prisma.match.count({ where: { status: 'live' } });
  if (liveMatches > 0) {
    return response.status(409).json({ error: 'Replay slots cannot change while a match is live.' });
  }
  try {
    const result = await activateReplayCandidate({
      directory: config.REPLAY_DIR,
      candidatePath: parsed.data.candidatePath,
      slot: parsed.data.slotId,
    });
    const matchReferences = await prisma.match.findMany({
      where: { replaySource: { not: null } },
      select: { replaySource: true },
    });
    const pruning = await pruneReplayObjects({
      directory: config.REPLAY_DIR,
      protectedDigests: matchReferences.map((match) => match.replaySource),
    });
    response.status(201).json({ activation: result, pruning });
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }
}));

adminRouter.get('/status', (_request, response) => {
  response.json({
    simulator: {
      enabled: config.RUN_SIMULATOR,
      intervalMs: config.SIMULATOR_INTERVAL_MS,
    },
    replayWorker: {
      enabled: config.REPLAY_WORKER_ENABLED,
      allowLiveGroq: config.REPLAY_ALLOW_LIVE_GROQ,
    },
  });
});

adminRouter.get('/teams', asyncHandler(async (_request, response) => {
  const teams = await prisma.team.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true, shortName: true, _count: { select: { players: true } } },
  });
  response.json(jsonSafe({ teams }));
}));

const createMatchSchema = z.object({
  teamAId: z.string().regex(/^[1-9]\d{0,17}$/),
  teamBId: z.string().regex(/^[1-9]\d{0,17}$/),
  venue: z.string().trim().min(1).max(120),
  scheduledAt: z.string().datetime({ offset: true }),
}).strict().refine((value) => value.teamAId !== value.teamBId);

adminRouter.post('/matches', asyncHandler(async (request, response) => {
  const parsed = createMatchSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ error: 'Select two different teams, a venue, and a valid start time.' });
  const { teamAId, teamBId, venue, scheduledAt } = parsed.data;
  const start = new Date(scheduledAt);
  if (!Number.isFinite(start.getTime()) || start.getTime() <= Date.now()) {
    return response.status(400).json({ error: 'The scheduled start must be a valid future time.' });
  }

  const result = await prisma.$transaction(async (tx) => {
    const teams = await tx.team.findMany({
      where: { id: { in: [BigInt(teamAId), BigInt(teamBId)] } },
      include: { players: { orderBy: { id: 'asc' } } },
    });
    const teamA = teams.find((team) => String(team.id) === teamAId);
    const teamB = teams.find((team) => String(team.id) === teamBId);
    if (!teamA || !teamB || teamA.players.length < 11 || teamB.players.length < 11) {
      return null;
    }
    return tx.match.create({
      data: {
        id: randomUUID(),
        title: `${teamA.name} vs ${teamB.name} · T20 League`,
        venue,
        scheduledAt: start,
        teamAId: teamA.id,
        teamBId: teamB.id,
        battingTeamId: teamA.id,
        bowlingTeamId: teamB.id,
        squads: {
          create: [teamA, teamB].flatMap((team) => team.players.slice(0, 11).map((player, index) => ({
            teamId: team.id,
            playerId: player.id,
            battingOrder: index + 1,
            isCaptain: index === 0,
            isKeeper: player.role === 'wicket_keeper',
          }))),
        },
      },
    });
  });
  if (!result) return response.status(400).json({ error: 'Both teams must exist and have at least 11 players.' });
  response.status(201).json(jsonSafe({ match: result }));
}));

adminRouter.post('/matches/:id/start', asyncHandler(async (request, response) => {
  const result = await startMatch(request.params.id);
  response.json(jsonSafe(result));
}));

adminRouter.post('/matches/:id/pause', asyncHandler(async (request, response) => {
  const result = await pauseMatch(request.params.id);
  response.json(jsonSafe(result));
}));
