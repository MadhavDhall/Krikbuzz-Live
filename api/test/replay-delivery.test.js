import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db.js';
import * as replay from '../src/simulator/replay.js';
import { recordDelivery } from '../src/services/ballService.js';

afterEach(() => vi.restoreAllMocks());

describe('replay delivery', () => {
  it('commits only the next pinned delivery and advances its cursor atomically', async () => {
    const match = {
      id: 'demo', status: 'live', cycle: 2, currentInnings: 1, formatOvers: 20,
      battingTeamId: 1n, bowlingTeamId: 2n, targetRuns: null,
      replaySource: 'a'.repeat(64), replayPosition: 3, lastSeq: 250,
    };
    const squad = (teamId, offset) => Array.from({ length: 11 }, (_, i) => ({
      playerId: BigInt(offset + i), teamId,
      player: { name: `Player ${offset + i}`, role: 'bowler' },
    }));
    const deliveries = Array.from({ length: 4 }, () => ({
      innings: 1, runsOffBat: 0, extras: 0, extraType: 'none',
    }));
    deliveries[3] = {
      innings: 1, runsOffBat: 4, extras: 0, extraType: 'none',
      shotType: 'drive', shotDirection: 'off side', commentary: 'Four runs.',
    };
    vi.spyOn(replay, 'loadReplay').mockResolvedValue({ version: 1, deliveries });
    const tx = {
      match: {
        findUnique: vi.fn().mockResolvedValue(match),
        update: vi.fn().mockResolvedValue({ ...match, lastSeq: 251 }),
      },
      matchSquad: { findMany: vi.fn().mockResolvedValueOnce(squad(1n, 1)).mockResolvedValueOnce(squad(2n, 101)) },
      ball: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockImplementation(({ data }) => ({ id: 9n, ...data })),
      },
    };
    vi.spyOn(prisma, '$transaction').mockImplementation((callback) => callback(tx));

    const result = await recordDelivery('demo');
    expect(result.ball).toMatchObject({
      seq: 251, cycle: 2, commentary: 'Four runs.', runsOffBat: 4,
      shotType: 'drive', shotDirection: 'off side',
    });
    expect(tx.ball.create).toHaveBeenCalledOnce();
    expect(tx.match.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ lastSeq: { increment: 1 }, replayPosition: { increment: 1 } }),
    }));

    await expect(recordDelivery('demo', { runsOffBat: 6 }, { allowPaused: true }))
      .rejects.toMatchObject({ status: 409 });
    expect(tx.ball.create).toHaveBeenCalledOnce();

    deliveries[3].commentary = null;
    tx.matchSquad.findMany.mockResolvedValueOnce(squad(1n, 1)).mockResolvedValueOnce(squad(2n, 101));
    const fallback = await recordDelivery('demo');
    expect(fallback.ball.commentary).toBe('FOUR! Finds the boundary.');
  });

  it('rotates demo matches across only the currently activated replay slots', async () => {
    const digest = 'b'.repeat(64);
    const match = {
      id: 'demo', status: 'live', cycle: 2, currentInnings: 1, formatOvers: 20,
      battingTeamId: 1n, bowlingTeamId: 2n, targetRuns: null,
      replaySource: null, replayPosition: 0, lastSeq: 0,
    };
    const squad = (teamId, offset) => Array.from({ length: 11 }, (_, i) => ({
      playerId: BigInt(offset + i), teamId,
      player: { name: `Player ${offset + i}`, role: 'bowler' },
    }));
    vi.spyOn(replay, 'listAvailableReplaySlots').mockResolvedValue([{ slot: 1, digest }]);
    vi.spyOn(replay, 'loadReplay').mockResolvedValue({
      version: 1,
      deliveries: [{ innings: 1, runsOffBat: 1, extras: 0, extraType: 'none', commentary: 'Single.' }],
    });
    const tx = {
      match: {
        findUnique: vi.fn().mockResolvedValue(match),
        update: vi.fn().mockResolvedValue({ ...match, replaySource: digest, lastSeq: 1 }),
      },
      matchSquad: { findMany: vi.fn().mockResolvedValueOnce(squad(1n, 1)).mockResolvedValueOnce(squad(2n, 101)) },
      ball: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockImplementation(({ data }) => ({ id: 10n, ...data })),
      },
    };
    vi.spyOn(prisma, '$transaction').mockImplementation((callback) => callback(tx));

    const result = await recordDelivery('demo');
    expect(result.ball.commentary).toBe('Single.');
    expect(tx.match.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ replaySource: digest, replayPosition: { increment: 1 } }),
    }));
  });
});
