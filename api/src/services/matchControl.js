import { prisma } from '../db.js';

function serviceError(message, status) {
  return Object.assign(new Error(message), { status });
}

/**
 * Starts a scheduled or paused match, returning unchanged live matches idempotently.
 * @param {string} matchId
 * @returns {Promise<{ match: object, changed: boolean }>}
 */
export async function startMatch(matchId) {
  return prisma.$transaction(async (tx) => {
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
}

/**
 * Pauses a live match; its simulator will stop advancing deliveries.
 * @param {string} matchId
 * @returns {Promise<{ match: object, changed: boolean }>}
 */
export async function pauseMatch(matchId) {
  return prisma.$transaction(async (tx) => {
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
}
