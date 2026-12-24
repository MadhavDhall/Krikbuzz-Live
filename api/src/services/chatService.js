import { prisma } from '../db.js';
import { realtimeBus } from '../realtime/index.js';

export const CHAT_HISTORY_DEFAULT_LIMIT = 50;

const withAuthor = { user: { select: { name: true } } };

function serviceError(message, status) {
  return Object.assign(new Error(message), { status });
}

function publicMessage({ id, matchId, cycle, userId, text, createdAt, user }) {
  return { id: String(id), matchId, cycle, userId: String(userId), name: user.name, text, createdAt };
}

async function requireMatch(matchId) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true, cycle: true } });
  if (!match) throw serviceError('Match not found', 404);
  return match;
}

/**
 * Returns the latest messages for the current match cycle, oldest first.
 * @param {string} matchId
 * @param {number} [limit]
 * @returns {Promise<{ cycle: number, messages: Array<object> }>}
 */
export async function getMessages(matchId, limit = CHAT_HISTORY_DEFAULT_LIMIT) {
  const { cycle } = await requireMatch(matchId);
  const messages = await prisma.chatMessage.findMany({
    where: { matchId, cycle },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    include: withAuthor,
  });
  return { cycle, messages: messages.reverse().map(publicMessage) };
}

/**
 * Moderates, stores and broadcasts one chat message. Rejected messages are never stored.
 * @param {string} userId
 * @param {string} matchId
 * @param {{ text: string, clientId?: string, cycle?: number }} input
 * @param {(text: string) => Promise<{ allowed: boolean, reason: string|null }>} moderate
 * @returns {Promise<object>} The stored message.
 */
export async function postMessage(userId, matchId, { text, clientId, cycle: expectedCycle }, moderate) {
  const { cycle } = await requireMatch(matchId);
  if (expectedCycle !== undefined && expectedCycle !== cycle) {
    throw serviceError('The match has restarted. Please send your message again.', 409);
  }
  const verdict = await moderate(text);
  if (!verdict.allowed) throw serviceError(verdict.reason, 422);
  if ((await requireMatch(matchId)).cycle !== cycle) {
    throw serviceError('The match has restarted. Please send your message again.', 409);
  }

  let created;
  try {
    created = await prisma.chatMessage.create({
      data: { matchId, cycle, userId: BigInt(userId), text },
      include: withAuthor,
    });
  } catch (error) {
    if (error.code === 'P2003') throw serviceError('User account no longer exists', 401);
    throw error;
  }

  const message = { ...publicMessage(created), ...(clientId && { clientId }) };
  await realtimeBus.publish(`match:${matchId}`, { type: 'chat', matchId, message });
  return message;
}
