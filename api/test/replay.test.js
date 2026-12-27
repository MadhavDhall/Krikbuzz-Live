import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rmdir, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activateReplayCandidate, auditReplayCandidate, listReplayCandidates, loadReplay, pruneReplayObjects, readReplaySlot, validateReplay } from '../src/simulator/replay.js';

function completeReplay() {
  return {
    version: 1,
    deliveries: [1, 2].flatMap((innings) => Array.from({ length: 120 }, () => ({
      innings, runsOffBat: 0, extras: 0, extraType: 'none',
    }))),
  };
}

describe('replay files', () => {
  it('lists and activates only a validated candidate in its requested immutable slot', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'krikbuzz-replay-activation-'));
    const candidateDirectory = join(directory, 'candidates', 'job-1', 'run-1');
    await mkdir(candidateDirectory, { recursive: true });
    const replay = completeReplay();
    await writeFile(join(candidateDirectory, 'slot-3.json'), JSON.stringify(replay));
    try {
      const candidates = await listReplayCandidates(directory);
      expect(candidates).toHaveLength(1);
      expect(candidates[0]).toMatchObject({ slotId: 3, path: 'candidates/job-1/run-1/slot-3.json' });
      const result = await activateReplayCandidate({
        directory,
        candidatePath: candidates[0].path,
        slot: 3,
      });
      expect(result.slot).toBe(3);
      expect(result.digest).toBe(createHash('sha256').update(JSON.stringify(replay)).digest('hex'));
      expect(await readReplaySlot(directory, 3)).toBe(result.digest);
      expect((await loadReplay(directory, result.digest)).deliveries).toHaveLength(240);
      await expect(activateReplayCandidate({
        directory,
        candidatePath: '../outside.json',
        slot: 3,
      })).rejects.toThrow('candidates directory');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('accepts a complete T20 and rejects incomplete or impossible innings', () => {
    const replay = completeReplay();
    expect(validateReplay(replay).deliveries).toHaveLength(240);
    expect(() => validateReplay({ ...replay, deliveries: replay.deliveries.slice(0, -1) }))
      .toThrow('complete match');
    const invalid = completeReplay();
    invalid.deliveries[0].innings = 2;
    expect(() => validateReplay(invalid)).toThrow('current innings');
    invalid.deliveries[0] = { innings: 1, runsOffBat: 0, extras: 0, extraType: 'wide' };
    expect(() => validateReplay(invalid)).toThrow('invalid delivery');
  });

  it('resolves slots to checksum-verified immutable objects', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'krikbuzz-replay-'));
    const bytes = JSON.stringify(completeReplay());
    const digest = createHash('sha256').update(bytes).digest('hex');
    try {
      await mkdir(join(directory, 'slots'));
      await mkdir(join(directory, 'objects'));
      expect(await readReplaySlot(directory, 1)).toBeNull();
      await writeFile(join(directory, 'objects', `${digest}.json`), bytes);
      await writeFile(join(directory, 'slots', '1.json'), JSON.stringify({ digest }));
      expect(await readReplaySlot(directory, 1)).toBe(digest);
      expect((await loadReplay(directory, digest)).deliveries).toHaveLength(240);
      await writeFile(join(directory, 'objects', `${digest}.json`), '{}');
      await expect(loadReplay(directory, digest)).rejects.toThrow('checksum mismatch');
    } finally {
      await unlink(join(directory, 'objects', `${digest}.json`));
      await unlink(join(directory, 'slots', '1.json'));
      await rmdir(join(directory, 'objects'));
      await rmdir(join(directory, 'slots'));
      await rmdir(directory);
    }
  });

  it('prunes unreferenced immutable objects but preserves slots and match references', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'krikbuzz-replay-prune-'));
    const retainedDigest = 'a'.repeat(64);
    const referencedDigest = 'b'.repeat(64);
    const obsoleteDigest = 'c'.repeat(64);
    try {
      await mkdir(join(directory, 'objects'), { recursive: true });
      await mkdir(join(directory, 'slots'), { recursive: true });
      await writeFile(join(directory, 'objects', `${retainedDigest}.json`), '{}');
      await writeFile(join(directory, 'objects', `${referencedDigest}.json`), '{}');
      await writeFile(join(directory, 'objects', `${obsoleteDigest}.json`), '{}');
      await writeFile(join(directory, 'slots', '1.json'), JSON.stringify({ digest: retainedDigest }));

      const result = await pruneReplayObjects({
        directory,
        protectedDigests: [referencedDigest],
      });

      expect(result).toEqual({ removed: 1, retained: 2 });
      await expect(readFile(join(directory, 'objects', `${retainedDigest}.json`), 'utf8')).resolves.toBe('{}');
      await expect(readFile(join(directory, 'objects', `${referencedDigest}.json`), 'utf8')).resolves.toBe('{}');
      await expect(readFile(join(directory, 'objects', `${obsoleteDigest}.json`), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('audits multiple candidates without treating candidate review as activation', () => {
    const replay = completeReplay();
    replay.deliveries = replay.deliveries.map((delivery, index) => ({
      ...delivery,
      commentary: index === 0 ? 'A controlled opening delivery.' : 'A controlled opening delivery.',
    }));
    replay.deliveries[2].commentary = 'The batter defended with a straight bat.';

    expect(auditReplayCandidate(replay)).toEqual({
      deliveries: 240,
      commentaryLines: 240,
      uniqueLines: 2,
      repeatedLines: 238,
      averageWords: 4,
      overLengthLines: 0,
    });

    replay.deliveries = replay.deliveries.map((delivery, index) => ({
      ...delivery,
      commentary: `Delivery ${index + 1} was played defensively.`,
    }));
    expect(auditReplayCandidate(replay).uniqueLines).toBe(240);
  });
});
