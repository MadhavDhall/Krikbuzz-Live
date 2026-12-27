import { createHash } from 'node:crypto';
import { resolveDelivery } from '../domain/delivery.js';
import { simulateDelivery } from './model.js';
import { validateReplay } from './replay.js';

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
 * Derives a deterministic 32-bit seed for one replay job run and slot.
 * @param {string} jobId
 * @param {Date} runAt
 * @param {number} slotId
 * @returns {number}
 */
export function deriveSlotSeed(jobId, runAt, slotId) {
  const hash = createHash('sha256')
    .update(`${jobId}:${runAt.toISOString()}:${slotId}`)
    .digest();
  return hash.readUInt32BE(0);
}

/**
 * Produces one reproducible, team-independent sample match with template commentary.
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
