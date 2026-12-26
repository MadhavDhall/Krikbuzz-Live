import { prisma } from '../db.js';
import { matchCache, realtimeBus } from '../realtime/index.js';

function serviceError(message, status) {
  return Object.assign(new Error(message), { status });
}

async function notifyStatus(matchId, status) {
  await matchCache.invalidateMatch(matchId);
  await realtimeBus.publish(`match:${matchId}`, { type: 'match_status', matchId, status });
}

/**
 * Starts a still-scheduled fixture atomically, without resuming paused matches.
 * @param {string} matchId
 * @param {Date} now
 * @returns {Promise<boolean>} Whether the fixture started.
 */
export async function startScheduledMatch(matchId, now) {
  const result = await prisma.match.updateMany({
    where: {
      id: matchId,
      status: 'scheduled',
      ...(matchId === 'demo' ? {} : { scheduledAt: { lte: now } }),
    },
    data: { status: 'live' },
  });
  if (result.count) await notifyStatus(matchId, 'live');
  return result.count > 0;
}

/**
 * Starts a scheduled or paused match, returning unchanged live matches idempotently.
 * @param {string} matchId
 * @returns {Promise<{ match: object, changed: boolean }>}
 */
export async function startMatch(matchId) {
  const result = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match) throw serviceError('Match not found', 404);
    if (match.status === 'live') return { match, changed: false };
    if (!['scheduled', 'paused'].includes(match.status)) {
      throw serviceError(`A ${match.status} match cannot be started`, 409);
    }

    const updated = await tx.match.update({
      where: { id: matchId },
      data: { status: 'live' },
    });
    return { match: updated, changed: true };
  }, { isolationLevel: 'Serializable' });
  if (result.changed) await notifyStatus(matchId, 'live');
  return result;
}

/**
 * Pauses a live match; its simulator will stop advancing deliveries.
 * @param {string} matchId
 * @returns {Promise<{ match: object, changed: boolean }>}
 */
export async function pauseMatch(matchId) {
  const result = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match) throw serviceError('Match not found', 404);
    if (match.status === 'paused') return { match, changed: false };
    if (match.status !== 'live') {
      throw serviceError(`A ${match.status} match cannot be paused`, 409);
    }

    const updated = await tx.match.update({
      where: { id: matchId },
      data: { status: 'paused' },
    });
    return { match: updated, changed: true };
  }, { isolationLevel: 'Serializable' });
  if (result.changed) await notifyStatus(matchId, 'paused');
  return result;
}
