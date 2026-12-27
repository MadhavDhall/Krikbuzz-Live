import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { startScheduledMatch } from '../src/services/matchControl.js';
import * as replayCommentary from '../src/simulator/replayCommentary.js';
import * as replay from '../src/simulator/replay.js';

const original = {
  userFindUnique: prisma.user.findUnique,
  transaction: prisma.$transaction,
};

afterEach(() => {
  prisma.user.findUnique = original.userFindUnique;
  prisma.$transaction = original.transaction;
  vi.restoreAllMocks();
});

function token(id) {
  return jwt.sign({ sub: String(id) }, config.JWT_SECRET, { expiresIn: '1h' });
}

describe('admin match controls', () => {
  it('activates candidates only while no match is live', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: true });
    const count = vi.spyOn(prisma.match, 'count').mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    const activate = vi.spyOn(replay, 'activateReplayCandidate').mockResolvedValue({ digest: 'a'.repeat(64), slot: 3 });
    const headers = { Authorization: `Bearer ${token(8)}` };
    const payload = { candidatePath: 'candidates/job/run/slot-3.json', slotId: 3 };

    await request(createApp()).post('/api/admin/replay/candidates/activate').set(headers).send(payload).expect(201);
    expect(activate).toHaveBeenCalledWith({
      directory: config.REPLAY_DIR,
      candidatePath: payload.candidatePath,
      slot: payload.slotId,
    });
    await request(createApp()).post('/api/admin/replay/candidates/activate').set(headers).send(payload).expect(409);
    expect(count).toHaveBeenCalledTimes(2);
  });

  it('stores new replay jobs in IST and rejects other timezones', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: true });
    const persist = vi.spyOn(replayCommentary, 'persistReplayJob').mockImplementation(async (_directory, job) => job);
    const headers = { Authorization: `Bearer ${token(8)}` };
    const payload = { slotIds: [1, 5], mode: 'one-time', scheduledAt: '2027-01-01T04:30:00.000Z' };

    const response = await request(createApp()).post('/api/admin/replay/jobs').set(headers).send(payload).expect(201);
    expect(response.body.job).toMatchObject({ ...payload, timeZone: 'Asia/Kolkata' });
    await request(createApp()).post('/api/admin/replay/jobs').set(headers).send({ ...payload, timeZone: 'UTC' }).expect(400);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('returns replay jobs with per-slot progress and worker status', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: true });
    vi.spyOn(replayCommentary, 'listReplayJobsWithProgress').mockResolvedValue([{
      id: 'job-1',
      slotIds: [1, 2],
      mode: 'one-time',
      scheduledAt: '2027-01-01T04:30:00.000Z',
      timeZone: 'Asia/Kolkata',
      status: 'pending',
      createdAt: '2027-01-01T04:00:00.000Z',
      progress: {
        latestRunAt: '2027-01-01T04-30-00.000Z',
        totalDeliveries: 255,
        totalSummaries: 2,
        completedSlots: 1,
        slots: [
          { slotId: 1, status: 'complete', completedDeliveries: 255, completedSummaries: 2, error: null, lastAttemptAt: 1000 },
          { slotId: 2, status: 'running', completedDeliveries: 48, completedSummaries: 0, error: null, lastAttemptAt: 2000 },
        ],
      },
    }]);
    const headers = { Authorization: `Bearer ${token(8)}` };

    const jobsResponse = await request(createApp()).get('/api/admin/replay/jobs').set(headers).expect(200);
    expect(jobsResponse.body.jobs[0].progress).toMatchObject({
      totalDeliveries: 255,
      completedSlots: 1,
    });
    const statusResponse = await request(createApp()).get('/api/admin/status').set(headers).expect(200);
    expect(statusResponse.body.replayWorker).toMatchObject({
      enabled: config.REPLAY_WORKER_ENABLED,
      allowLiveGroq: config.REPLAY_ALLOW_LIVE_GROQ,
    });
  });

  it('only auto-starts matches that are still scheduled and due', async () => {
    const update = vi.spyOn(prisma.match, 'updateMany').mockResolvedValue({ count: 0 });
    const now = new Date('2026-12-27T00:00:00Z');
    expect(await startScheduledMatch('fixture', now)).toBe(false);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'fixture', status: 'scheduled', scheduledAt: { lte: now } },
      data: { status: 'live' },
    });
  });

  it('creates a scheduled match with two complete existing squads', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: true });
    const teams = [1n, 2n].map((id) => ({
      id, name: `Team ${id}`,
      players: Array.from({ length: 11 }, (_, index) => ({ id: id * 100n + BigInt(index), role: index === 6 ? 'wicket_keeper' : 'batter' })),
    }));
    const tx = {
      team: { findMany: vi.fn().mockResolvedValue(teams) },
      match: { create: vi.fn().mockImplementation(({ data }) => ({ id: data.id, scheduledAt: data.scheduledAt })) },
    };
    prisma.$transaction = vi.fn((callback) => callback(tx));
    const payload = { teamAId: '1', teamBId: '2', venue: 'Arena', scheduledAt: new Date(Date.now() + 3600000).toISOString() };
    const response = await request(createApp()).post('/api/admin/matches')
      .set('Authorization', `Bearer ${token(8)}`).send(payload).expect(201);
    expect(response.body.match.id).toMatch(/^[a-f0-9-]{36}$/);
    const created = tx.match.create.mock.calls[0][0].data;
    expect(created.squads.create).toHaveLength(22);
    expect(created.squads.create.filter((player) => player.isKeeper)).toHaveLength(2);
    expect(created.scheduledAt.toISOString()).toBe(payload.scheduledAt);
    await request(createApp()).post('/api/admin/matches').set('Authorization', `Bearer ${token(8)}`)
      .send({ ...payload, teamBId: '1' }).expect(400);
    await request(createApp()).post('/api/admin/matches').set('Authorization', `Bearer ${token(8)}`)
      .send({ ...payload, scheduledAt: '2020-01-01T00:00:00Z' }).expect(400);
    tx.team.findMany.mockResolvedValueOnce([teams[0], { ...teams[1], players: [] }]);
    await request(createApp()).post('/api/admin/matches').set('Authorization', `Bearer ${token(8)}`)
      .send(payload).expect(400);
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: false });
    await request(createApp()).post('/api/admin/matches').set('Authorization', `Bearer ${token(7)}`)
      .send(payload).expect(403);
  });

  it('lets admins inspect simulator state and start/pause matches', async () => {
    let status = 'scheduled';
    const tx = {
      match: {
        findUnique: vi.fn().mockImplementation(async () => ({ id: 'demo', status })),
        update: vi.fn().mockImplementation(async ({ data }) => {
          status = data.status;
          return { id: 'demo', status };
        }),
      },
    };
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: true });
    prisma.$transaction = vi.fn((callback) => callback(tx));
    const headers = { Authorization: `Bearer ${token(8)}` };

    const runtime = await request(createApp()).get('/api/admin/status').set(headers).expect(200);
    expect(runtime.body.simulator).toMatchObject({
      enabled: config.RUN_SIMULATOR,
      intervalMs: config.SIMULATOR_INTERVAL_MS,
    });

    const started = await request(createApp()).post('/api/admin/matches/demo/start').set(headers).expect(200);
    expect(started.body).toMatchObject({ changed: true, match: { status: 'live' } });

    const paused = await request(createApp()).post('/api/admin/matches/demo/pause').set(headers).expect(200);
    expect(paused.body).toMatchObject({ changed: true, match: { status: 'paused' } });
  });

  it('blocks fans from admin match controls', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({ isAdmin: false });
    prisma.$transaction = vi.fn();

    const response = await request(createApp())
      .post('/api/admin/matches/demo/start')
      .set('Authorization', `Bearer ${token(7)}`)
      .expect(403);

    expect(response.body.error).toBe('Admin access is required');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
