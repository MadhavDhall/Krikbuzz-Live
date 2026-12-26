import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveDelivery } from '../src/domain/delivery.js';
import { simulateDelivery } from '../src/simulator/model.js';
import { validateReplay } from '../src/simulator/replay.js';

function randomSource(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function templateLine(ball) {
  if (ball.wicketType) return `Wicket: ${ball.wicketType.replaceAll('_', ' ')}.`;
  if (ball.extraType === 'wide') return 'Wide ball.';
  if (ball.extraType === 'no_ball') return 'No-ball.';
  if (ball.extraType === 'bye') return 'One bye.';
  if (ball.extraType === 'leg_bye') return 'One leg bye.';
  if (ball.runsOffBat === 6) return 'Six runs off the bat.';
  if (ball.runsOffBat === 4) return 'Four runs off the bat.';
  if (ball.runsOffBat === 0) return 'Dot ball.';
  return `${ball.runsOffBat} ${ball.runsOffBat === 1 ? 'run' : 'runs'} off the bat.`;
}

/**
 * Produces one reproducible, team-independent sample with template commentary.
 * @param {number} [seed]
 * @returns {{ version: number, deliveries: Array<object> }}
 */
export function createSampleMatch(seed = 20261226) {
  const random = randomSource(seed);
  let match = {
    currentInnings: 1, formatOvers: 20, battingTeamId: 1, bowlingTeamId: 2,
    targetRuns: null, status: 'live',
  };
  let inningsBalls = [];
  const deliveries = [];
  while (match.status !== 'completed' && deliveries.length < 1000) {
    const legalBalls = inningsBalls.filter((ball) => ball.legalBall).length;
    const delivery = simulateDelivery(Math.floor(legalBalls / 6) + 1, random);
    const entry = { innings: match.currentInnings, ...delivery, commentary: templateLine(delivery) };
    const resolved = resolveDelivery(match, inningsBalls, entry);
    deliveries.push(entry);
    inningsBalls.push(resolved.ball);
    if (resolved.next.currentInnings !== match.currentInnings) inningsBalls = [];
    match = { ...match, ...resolved.next };
  }
  return validateReplay({ version: 1, deliveries });
}

async function main() {
  const output = resolve(process.argv[2] ?? 'samples/sample-match.json');
  const sample = createSampleMatch();
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(sample, null, 2)}\n`, { flag: 'wx' });
  console.log(`Created ${output} with ${sample.deliveries.length} deliveries and template commentary.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error('Sample generation failed:', error.message);
    process.exitCode = 1;
  });
}
