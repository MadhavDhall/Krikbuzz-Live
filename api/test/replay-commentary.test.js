import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cancelReplayJob,
  createReplayAttemptGate,
  generateReplayCommentary,
  getNextReplayRun,
  isReplayJobDue,
  listReplayJobs,
  persistReplayJob,
  runReplayJobTick,
} from '../src/simulator/replayCommentary.js';
import { validateReplay } from '../src/simulator/replay.js';

const directories = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function completeDotReplay() {
  return {
    version: 1,
    deliveries: [1, 2].flatMap((innings) => Array.from({ length: 120 }, () => ({
      innings, runsOffBat: 0, extras: 0, extraType: 'none', shotType: 'defence', shotDirection: 'straight',
    }))),
  };
}

function mockedBatchClient({ failOnCall } = {}) {
  let calls = 0;
  return {
    completeJson: vi.fn(async ({ user }) => {
      calls += 1;
      if (calls === failOnCall) throw new Error('mock quota exhausted');
      return JSON.parse(user).deliveries.map(({ idx }) => ({ idx, line: 'Kept out with a straight defensive bat.' }));
    }),
  };
}

async function setupReplay() {
  const directory = await mkdtemp(join(tmpdir(), 'krikbuzz-replay-commentary-'));
  directories.push(directory);
  const inputPath = join(directory, 'input.json');
  const outputPath = join(directory, 'output.json');
  const checkpointPath = join(directory, 'checkpoint.json');
  await writeFile(inputPath, JSON.stringify(completeDotReplay()));
  return { inputPath, outputPath, checkpointPath };
}

describe('resumable replay commentary generation', () => {
  it('claims one due replay occurrence across workers and completes one-time jobs', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'krikbuzz-replay-worker-'));
    directories.push(directory);
    const job = await persistReplayJob(directory, {
      id: '67c5d7a7-4c1b-4e50-9bb6-0a8c39f5e8dd',
      slotIds: [2, 4],
      mode: 'one-time',
      scheduledAt: '2027-01-01T04:30:00.000Z',
      timeZone: 'Asia/Kolkata',
      status: 'pending',
      createdAt: '2026-12-26T18:30:15.000Z',
    });
    const claimed = new Set();
    const redis = {
      set: vi.fn(async (key) => claimed.has(key) ? null : (claimed.add(key), 'OK')),
    };
    const generate = vi.fn(async () => {});
    const now = new Date('2027-01-01T05:00:00Z');

    expect(await runReplayJobTick({ directory, redis, now, generate })).toEqual({ claimed: 1, skipped: 0 });
    expect(await runReplayJobTick({ directory, redis, now, generate })).toEqual({ claimed: 0, skipped: 0 });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0]).toMatchObject({ id: job.id, slotIds: [2, 4] });
    expect((await listReplayJobs(directory)).find(({ id }) => id === job.id)?.status).toBe('completed');
  });

  it('calculates first, daily, and weekly replay run times', () => {
    const anchor = new Date('2027-01-01T04:30:00.000Z');
    const oneTime = { mode: 'one-time', scheduledAt: anchor.toISOString(), status: 'pending' };
    const daily = { mode: 'daily', scheduledAt: anchor.toISOString(), status: 'pending' };
    const weekly = { mode: 'weekly', scheduledAt: anchor.toISOString(), status: 'pending' };

    expect(isReplayJobDue(oneTime, new Date('2027-01-01T04:29:59Z'))).toBe(false);
    expect(isReplayJobDue(oneTime, anchor)).toBe(true);
    expect(getNextReplayRun(daily, new Date('2027-01-03T05:00:00Z'))).toEqual(new Date('2027-01-03T04:30:00Z'));
    expect(getNextReplayRun(weekly, new Date('2027-01-16T04:30:00Z'))).toEqual(new Date('2027-01-15T04:30:00Z'));
  });

  it('persists and cancels replay jobs without activating replay slots', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'krikbuzz-replay-jobs-'));
    directories.push(directory);
    const job = await persistReplayJob(directory, {
      id: '67c5d7a7-4c1b-4e50-9bb6-0a8c39f5e8dd',
      slotIds: [1, 3, 5],
      mode: 'weekly',
      scheduledAt: null,
      timeZone: 'Asia/Kolkata',
      status: 'pending',
      createdAt: '2026-12-26T18:30:15.000Z',
    });

    expect(await listReplayJobs(directory)).toEqual([job]);
    expect(await cancelReplayJob(directory, job.id)).toMatchObject({ status: 'cancelled' });
    expect(await cancelReplayJob(directory, job.id)).toBeNull();
  });

  it('requests at most 24 indexed team-neutral deliveries per batch with recent commentary and match context', async () => {
    const paths = await setupReplay();
    const llm = mockedBatchClient();
    const waitForAttempt = vi.fn();
    const result = await generateReplayCommentary({ ...paths, llm, waitForAttempt, now: () => 123 });

    expect(result).toEqual({ status: 'complete', batchesGenerated: 10, deliveries: 240 });
    expect(llm.completeJson).toHaveBeenCalledTimes(10);
    for (const [callIndex, [prompt]] of llm.completeJson.mock.calls.entries()) {
      const payload = JSON.parse(prompt.user);
      expect(prompt.jsonArray).toBe(true);
      expect(payload.deliveries.length).toBeLessThanOrEqual(24);
      expect(payload.deliveries[0]).toMatchObject({ over: expect.any(Number), phase: expect.any(String), inningsScore: expect.any(String) });
      if (callIndex === 0) {
        expect(payload.recentCommentary).toEqual([]);
      } else {
        expect(payload.recentCommentary).toHaveLength(8);
        expect(payload.recentCommentary[0]).toMatchObject({ idx: callIndex * 24 - 7, line: expect.any(String) });
      }
      expect(prompt.system).toMatch(/team-neutral/i);
      expect(prompt.system).toMatch(/shot or direction when absent/i);
    }
    expect(waitForAttempt).toHaveBeenCalledTimes(10);
    expect(validateReplay(JSON.parse(await readFile(paths.outputPath, 'utf8'))).deliveries).toHaveLength(240);
    expect(JSON.parse(await readFile(paths.checkpointPath, 'utf8'))).toMatchObject({ status: 'complete', lastAttemptAt: 123 });
  });

  it('persists complete batches and resumes after a mocked provider failure', async () => {
    const paths = await setupReplay();
    const firstClient = mockedBatchClient({ failOnCall: 2 });
    await expect(generateReplayCommentary({ ...paths, llm: firstClient, now: () => 1_000, logger: { warn: vi.fn() } }))
      .rejects.toThrow('mock quota exhausted');
    const paused = JSON.parse(await readFile(paths.checkpointPath, 'utf8'));
    expect(paused.status).toBe('paused');
    expect(Object.keys(paused.completed)).toHaveLength(24);

    const resumedClient = mockedBatchClient();
    const result = await generateReplayCommentary({ ...paths, llm: resumedClient, now: () => 16_000 });
    expect(result.batchesGenerated).toBe(9);
    expect(resumedClient.completeJson).toHaveBeenCalledTimes(9);
    expect(JSON.parse(resumedClient.completeJson.mock.calls[0][0].user).recentCommentary).toHaveLength(8);
    expect(result.status).toBe('complete');
  });

  it('pauses on incomplete or ungrounded batch output without writing a replay output', async () => {
    const paths = await setupReplay();
    const llm = { completeJson: vi.fn().mockResolvedValue([{ idx: 1, line: 'A record 99 runs.' }]) };
    await expect(generateReplayCommentary({ ...paths, llm, logger: { warn: vi.fn() } }))
      .rejects.toThrow('exactly one line');
    expect(JSON.parse(await readFile(paths.checkpointPath, 'utf8')).status).toBe('paused');
    await expect(readFile(paths.outputPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects a complete batch when a line invents a numeric claim', async () => {
    const paths = await setupReplay();
    const llm = {
      completeJson: vi.fn(async ({ user }) => JSON.parse(user).deliveries.map(({ idx }) => ({
        idx, line: idx === 1 ? 'A record 99 runs are on the board.' : 'Kept out with a straight defensive bat.',
      }))),
    };
    await expect(generateReplayCommentary({ ...paths, llm, logger: { warn: vi.fn() } }))
      .rejects.toThrow('fact guard');
    expect(JSON.parse(await readFile(paths.checkpointPath, 'utf8')).status).toBe('paused');
    await expect(readFile(paths.outputPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('allows supplied inningsScore, over, and runsNeeded numbers while still rejecting ungrounded numbers', async () => {
    const paths = await setupReplay();
    const llm = {
      completeJson: vi.fn(async ({ user }) => JSON.parse(user).deliveries.map((delivery) => ({
        idx: delivery.idx,
        line: delivery.innings === 2
          ? `Kept out with a straight bat, ${delivery.runsNeeded} needed at ${delivery.inningsScore}.`
          : `Kept out with a straight bat in over ${delivery.over}, score ${delivery.inningsScore}.`,
      }))),
    };
    const result = await generateReplayCommentary({ ...paths, llm });
    expect(result.status).toBe('complete');
    expect(result.deliveries).toBe(240);
  });

  it('uses an atomic Redis gate to preserve the minimum spacing across workers', async () => {
    const waits = [];
    const redis = { eval: vi.fn().mockResolvedValueOnce(15_000).mockResolvedValueOnce(0) };
    const gate = createReplayAttemptGate({ redis, sleep: async (ms) => waits.push(ms) });
    await gate();
    expect(redis.eval).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([15_000]);
  });
});
