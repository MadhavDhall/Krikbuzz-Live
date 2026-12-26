import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { resolveDelivery } from '../domain/delivery.js';

const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const deliverySchema = z.object({
  innings: z.number().int().min(1).max(2),
  runsOffBat: z.number().int().min(0).max(6),
  extras: z.number().int().min(0).max(5),
  extraType: z.enum(['none', 'wide', 'no_ball', 'bye', 'leg_bye']),
  wicketType: z.enum(['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket']).nullable().optional(),
  shotType: z.string().min(1).max(40).nullable().optional(),
  shotDirection: z.string().min(1).max(40).nullable().optional(),
  commentary: z.unknown().optional(),
}).strict();
const replaySchema = z.object({
  version: z.literal(1),
  deliveries: z.array(deliverySchema).min(1).max(1000),
}).strict();

/**
 * Validates a complete, team-independent T20 replay against match rules.
 * @param {unknown} input
 * @returns {{ version: number, deliveries: Array<object> }}
 */
export function validateReplay(input) {
  const replay = replaySchema.parse(input);
  let match = {
    currentInnings: 1, formatOvers: 20, battingTeamId: 1, bowlingTeamId: 2,
    targetRuns: null, status: 'live',
  };
  let inningsBalls = [];
  for (const delivery of replay.deliveries) {
    if (match.status === 'completed' || delivery.innings !== match.currentInnings) {
      throw new Error('Replay delivery does not match the current innings');
    }
    if ((delivery.extraType === 'none') !== (delivery.extras === 0)
      || (['wide', 'bye', 'leg_bye'].includes(delivery.extraType) && delivery.runsOffBat !== 0)
      || (['wide', 'no_ball'].includes(delivery.extraType)
        && delivery.wicketType && delivery.wicketType !== 'run_out')) {
      throw new Error('Replay contains an invalid delivery');
    }
    const resolved = resolveDelivery(match, inningsBalls, delivery);
    inningsBalls.push(resolved.ball);
    if (resolved.next.currentInnings !== match.currentInnings) inningsBalls = [];
    match = { ...match, ...resolved.next };
  }
  if (match.status !== 'completed') throw new Error('Replay does not contain a complete match');
  return replay;
}

/**
 * Loads and verifies an immutable replay object.
 * @param {string} directory
 * @param {string} digest
 * @returns {Promise<{ version: number, deliveries: Array<object> }>}
 */
export async function loadReplay(directory, digest) {
  digestSchema.parse(digest);
  const bytes = await readFile(join(directory, 'objects', `${digest}.json`));
  if (createHash('sha256').update(bytes).digest('hex') !== digest) {
    throw new Error('Replay file checksum mismatch');
  }
  return validateReplay(JSON.parse(bytes.toString('utf8')));
}

/**
 * Reads a replay slot's active immutable object identifier.
 * @param {string} directory
 * @param {number} slot
 * @returns {Promise<string|null>}
 */
export async function readReplaySlot(directory, slot) {
  if (!Number.isInteger(slot) || slot < 1 || slot > 5) throw new Error('Invalid replay slot');
  let contents;
  try {
    contents = await readFile(join(directory, 'slots', `${slot}.json`), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  return digestSchema.parse(JSON.parse(contents).digest);
}
