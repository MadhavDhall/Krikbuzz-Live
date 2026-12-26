import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadReplay, readReplaySlot, validateReplay } from '../src/simulator/replay.js';

function completeReplay() {
  return {
    version: 1,
    deliveries: [1, 2].flatMap((innings) => Array.from({ length: 120 }, () => ({
      innings, runsOffBat: 0, extras: 0, extraType: 'none',
    }))),
  };
}

describe('replay files', () => {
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
});
