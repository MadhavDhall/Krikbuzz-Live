import { resolve } from 'node:path';
import { config } from '../src/config.js';
import { auditReplayCandidate, listReplayCandidates } from '../src/simulator/replay.js';

async function main() {
  const directory = resolve(process.argv[2] ?? config.REPLAY_DIR);
  const candidates = await listReplayCandidates(directory);
  if (candidates.length === 0) {
    console.log(JSON.stringify({ directory, candidates: [] }, null, 2));
    return;
  }

  const audited = candidates.map(({ path, slotId, replay }) => ({
    path,
    slotId,
    ...auditReplayCandidate(replay),
  }));
  console.log(JSON.stringify({ directory, candidates: audited }, null, 2));
}

main().catch((error) => {
  console.error('Replay candidate audit failed:', error.message);
  process.exitCode = 1;
});
