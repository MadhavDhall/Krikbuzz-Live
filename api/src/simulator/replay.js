import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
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

/**
 * Lists all populated replay slots (1-5) in ascending slot order.
 * @param {string} directory
 * @returns {Promise<Array<{ slot: number, digest: string }>>}
 */
export async function listAvailableReplaySlots(directory) {
  const slots = [];
  for (const slot of [1, 2, 3, 4, 5]) {
    try {
      const digest = await readReplaySlot(directory, slot);
      if (digest) slots.push({ slot, digest });
    } catch {
      // Ignore corrupt slot pointers here; loadReplay handles validation on selection.
    }
  }
  return slots;
}

/**
 * Lists candidate replay files under the shared candidates directory.
 * @param {string} directory
 * @returns {Promise<Array<{ path: string, slotId: number, replay: object }>>}
 */
export async function listReplayCandidates(directory) {
  const root = resolve(directory, 'candidates');
  const candidates = [];
  async function visit(folder) {
    let names;
    try {
      names = await readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of names) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (/^slot-[1-5]\.json$/u.test(entry.name)) {
        const bytes = await readFile(path);
        const replay = validateReplay(JSON.parse(bytes.toString('utf8')));
        candidates.push({
          path: relative(resolve(directory), path).split('\\').join('/'),
          slotId: Number(entry.name.match(/([1-5])\.json$/u)[1]),
          replay,
        });
      }
    }
  }
  await visit(root);
  return candidates.sort((left, right) => left.path.localeCompare(right.path));
}

/**
 * Produces local review metrics for a validated replay candidate.
 * @param {object} replay
 * @returns {{ deliveries: number, commentaryLines: number, uniqueLines: number, repeatedLines: number, averageWords: number, overLengthLines: number }}
 */
export function auditReplayCandidate(replay) {
  const validated = validateReplay(replay);
  const lines = validated.deliveries
    .map((delivery) => typeof delivery.commentary === 'string' ? delivery.commentary.trim() : '')
    .filter(Boolean);
  const unique = new Set(lines);
  const wordCounts = lines.map((line) => line.split(/\s+/u).length);
  return {
    deliveries: validated.deliveries.length,
    commentaryLines: lines.length,
    uniqueLines: unique.size,
    repeatedLines: lines.length - unique.size,
    averageWords: lines.length
      ? Number((wordCounts.reduce((sum, count) => sum + count, 0) / lines.length).toFixed(1))
      : 0,
    overLengthLines: wordCounts.filter((count) => count > 25).length,
  };
}

/**
 * Copies a validated candidate into an immutable object and atomically activates a replay slot.
 * @param {{ directory: string, candidatePath: string, slot: number }} options
 * @returns {Promise<{ digest: string, slot: number }>}
 */
export async function activateReplayCandidate({ directory, candidatePath, slot }) {
  if (!Number.isInteger(slot) || slot < 1 || slot > 5) throw new Error('Invalid replay slot');
  const root = resolve(directory);
  const candidate = resolve(root, candidatePath);
  if (candidate === root || isAbsolute(candidatePath) || relative(join(root, 'candidates'), candidate).startsWith('..')) {
    throw new Error('Candidate path must stay inside the replay candidates directory');
  }
  const candidateRelative = relative(join(root, 'candidates'), candidate);
  const slotMatch = candidateRelative.match(/slot-([1-5])\.json$/u);
  if (!slotMatch || Number(slotMatch[1]) !== slot) throw new Error('Candidate does not belong to the requested replay slot');

  const bytes = await readFile(candidate);
  const replay = validateReplay(JSON.parse(bytes.toString('utf8')));
  const digest = createHash('sha256').update(bytes).digest('hex');
  await writeBytesAtomic(join(root, 'objects', `${digest}.json`), bytes);
  await writeJsonAtomic(join(root, 'slots', `${slot}.json`), { digest });
  return { digest, slot };
}

/**
 * Removes unreferenced immutable replay objects while preserving active slots and match references.
 * @param {{ directory: string, protectedDigests?: Array<string|null|undefined> }} options
 * @returns {Promise<{ removed: number, retained: number }>}
 */
export async function pruneReplayObjects({ directory, protectedDigests = [] }) {
  const root = resolve(directory);
  const protectedSet = new Set();
  for (const digest of protectedDigests) {
    if (typeof digest === 'string' && /^[a-f0-9]{64}$/u.test(digest)) protectedSet.add(digest);
  }
  for (let slot = 1; slot <= 5; slot += 1) {
    const digest = await readReplaySlot(root, slot);
    if (digest) protectedSet.add(digest);
  }

  const objectDirectory = join(root, 'objects');
  let names;
  try {
    names = await readdir(objectDirectory);
  } catch (error) {
    if (error.code === 'ENOENT') return { removed: 0, retained: protectedSet.size };
    throw error;
  }

  let removed = 0;
  for (const name of names) {
    const digestMatch = name.match(/^([a-f0-9]{64})\.json$/u);
    if (!digestMatch) continue;
    const digest = digestMatch[1];
    if (protectedSet.has(digest)) continue;
    await unlink(join(objectDirectory, name));
    removed += 1;
  }
  return { removed, retained: protectedSet.size };
}

async function writeBytesAtomic(path, bytes) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, bytes);
  await rename(temporary, path);
}

async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporary, path);
}
