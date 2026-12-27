import { prisma } from '../db.js';
import { overOutcome, rankLeaderboard, scorePrediction } from '../domain/predictions.js';
import { realtimeBus } from '../realtime/index.js';

export const LEADERBOARD_DEFAULT_LIMIT = 20;

function serviceError(message, status) {
  return Object.assign(new Error(message), { status });
}

const overKey = ({ cycle, innings, over }) => `${cycle}:${innings}:${over}`;

function publicPrediction(prediction) {
  const { matchId, cycle, innings, over, bucket, actualRuns, pointsAwarded, scoredAt, createdAt } = prediction;
  let status = 'pending';
  if (scoredAt) status = actualRuns == null ? 'void' : 'scored';
  return {
    id: String(prediction.id), matchId, cycle, innings, over, bucket, status, actualRuns, pointsAwarded, createdAt,
  };
}

async function findMatch(matchId) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw serviceError('Match not found', 404);
  return match;
}

/**
 * Records one fan's prediction for an over that has not started.
 * @param {string} userId
 * @param {string} matchId
 * @param {{ innings: number, over: number, bucket: string, cycle?: number }} input
 * @returns {Promise<object>} The stored prediction.
 */
export async function submitPrediction(userId, matchId, { innings, over, bucket, cycle: expectedCycle }) {
  const match = await findMatch(matchId);
  if (expectedCycle !== undefined && expectedCycle !== match.cycle) {
    throw serviceError('The match has restarted. Please make a new prediction.', 409);
  }
  if (over > match.formatOvers) throw serviceError(`over must be at most ${match.formatOvers}`, 400);

  if (match.status === 'completed' || innings < match.currentInnings) {
    throw serviceError('Predictions for this over are locked', 409);
  }
  if (innings > match.currentInnings) {
    const finalOverStarted = over === 1
      ? await prisma.ball.findFirst({
        where: { matchId, cycle: match.cycle, innings: match.currentInnings, over: match.formatOvers },
        select: { id: true },
      })
      : null;
    if (!finalOverStarted) {
      throw serviceError('Predictions for this over are locked', 409);
    }
  }

  // A request that passes this check was received before the over's first ball was committed.
  const started = await prisma.ball.findFirst({
    where: { matchId, cycle: match.cycle, innings, over: { gte: over } },
    select: { id: true },
  });
  if (started) {
    throw serviceError('Predictions for this over are locked', 409);
  }

  try {
    const prediction = await prisma.prediction.create({
      data: { matchId, userId: BigInt(userId), cycle: match.cycle, innings, over, bucket },
    });
    return publicPrediction(prediction);
  } catch (error) {
    if (error.code === 'P2002') throw serviceError('You already predicted this over', 409);
    if (error.code === 'P2003') throw serviceError('User account no longer exists', 401);
    throw error;
  }
}

async function rankedFans(matchId, cycle) {
  const groups = await prisma.prediction.groupBy({
    by: ['userId', 'pointsAwarded'],
    where: { matchId, cycle, pointsAwarded: { not: null } },
    _count: { _all: true },
  });
  return rankLeaderboard(groups);
}

async function withNames(fans) {
  const users = await prisma.user.findMany({
    where: { id: { in: fans.map((fan) => BigInt(fan.userId)) } },
    select: { id: true, name: true },
  });
  const names = new Map(users.map((user) => [String(user.id), user.name]));
  return fans.map((fan) => ({ ...fan, name: names.get(fan.userId) ?? 'Fan' }));
}

/**
 * Returns the top fans for the current match cycle.
 * @param {string} matchId
 * @param {number} [limit]
 * @returns {Promise<Array<object>>}
 */
export async function getLeaderboard(matchId, limit = LEADERBOARD_DEFAULT_LIMIT) {
  const { cycle } = await findMatch(matchId);
  return withNames((await rankedFans(matchId, cycle)).slice(0, limit));
}

/**
 * Returns a fan's recent predictions and their leaderboard position.
 * @param {string} userId
 * @param {string} matchId
 * @returns {Promise<{ predictions: Array<object>, standing: object|null }>}
 */
export async function getFanPredictions(userId, matchId) {
  const { cycle } = await findMatch(matchId);
  const [predictions, ranked] = await Promise.all([
    prisma.prediction.findMany({
      where: { matchId, cycle, userId: BigInt(userId) },
      orderBy: [{ innings: 'desc' }, { over: 'desc' }],
      take: 50,
    }),
    rankedFans(matchId, cycle),
  ]);
  const own = ranked.find((fan) => fan.userId === String(userId));
  const [standing = null] = own ? await withNames([own]) : [];
  return { predictions: predictions.map(publicPrediction), standing };
}

/**
 * Scores every pending prediction whose over has finished. It is idempotent, so a
 * settlement missed because of a crash is picked up by the next one.
 * @param {string} matchId
 * @returns {Promise<Array<{ cycle: number, innings: number, over: number, runs: number|null }>>} Newly settled overs.
 */
export async function settlePredictions(matchId) {
  // The match is read before the balls so a finished innings implies all of its balls are visible.
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return [];
  const pending = await prisma.prediction.findMany({
    where: { matchId, scoredAt: null },
    select: { id: true, cycle: true, innings: true, over: true, bucket: true },
  });
  if (!pending.length) return [];

  const targets = new Map();
  for (const prediction of pending) {
    const key = overKey(prediction);
    if (!targets.has(key)) targets.set(key, []);
    targets.get(key).push(prediction);
  }
  const balls = await prisma.ball.findMany({
    where: {
      matchId,
      OR: [...targets.values()].map(([{ cycle, innings, over }]) => ({ cycle, innings, over })),
    },
  });

  const scoredAt = new Date();
  const overs = [];
  const updates = [];
  for (const [key, predictions] of targets) {
    const { cycle, innings, over } = predictions[0];
    const { settled, runs } = overOutcome(match, predictions[0], balls.filter((ball) => overKey(ball) === key));
    if (!settled) continue;
    overs.push({ cycle, innings, over, runs });
    for (const bucket of new Set(predictions.map((prediction) => prediction.bucket))) {
      updates.push(prisma.prediction.updateMany({
        where: {
          id: { in: predictions.filter((prediction) => prediction.bucket === bucket).map(({ id }) => id) },
          scoredAt: null,
        },
        data: { actualRuns: runs, pointsAwarded: runs == null ? null : scorePrediction(bucket, runs), scoredAt },
      }));
    }
  }
  if (updates.length) await prisma.$transaction(updates);
  return overs;
}

/**
 * Settles finished overs and pushes the new leaderboard to viewers. Failures are
 * logged rather than thrown because the delivery that triggered this is already saved.
 * @param {string} matchId
 * @returns {Promise<void>}
 */
export async function settleAndBroadcast(matchId) {
  try {
    const overs = await settlePredictions(matchId);
    if (!overs.length) return;
    await realtimeBus.publish(`match:${matchId}`, {
      type: 'leaderboard',
      matchId,
      overs,
      leaderboard: await getLeaderboard(matchId),
    });
  } catch (error) {
    console.error('Prediction settlement failed', error);
  }
}
