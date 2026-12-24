export const BUCKETS = ['0-5', '6-10', '11+'];

function bucketForRuns(runs) {
  if (runs <= 5) return BUCKETS[0];
  return runs <= 10 ? BUCKETS[1] : BUCKETS[2];
}

/**
 * Scores a predicted bucket against the runs actually conceded in an over.
 * @param {string} bucket
 * @param {number} runs
 * @returns {number} 10 for the exact bucket, 3 for an adjacent one, otherwise 0.
 */
export function scorePrediction(bucket, runs) {
  const distance = Math.abs(BUCKETS.indexOf(bucket) - BUCKETS.indexOf(bucketForRuns(runs)));
  if (distance === 0) return 10;
  return distance === 1 ? 3 : 0;
}

/**
 * Decides whether an over can be settled. An over cut short by the innings ending
 * counts the runs it had; an over that was never bowled is void.
 * @param {{ cycle: number, currentInnings: number, status: string }} match
 * @param {{ cycle: number, innings: number }} target
 * @param {Array<object>} overBalls
 * @returns {{ settled: boolean, runs: number|null }} Null runs on a settled over means void.
 */
export function overOutcome(match, { cycle, innings }, overBalls) {
  const inningsOver = cycle < match.cycle || innings < match.currentInnings || match.status === 'completed';
  const overComplete = overBalls.filter((ball) => ball.legalBall).length >= 6;
  if (!overComplete && !inningsOver) return { settled: false, runs: null };

  const runs = overBalls.length
    ? overBalls.reduce((sum, ball) => sum + ball.runsOffBat + ball.extras, 0)
    : null;
  return { settled: true, runs };
}

/**
 * Finds the next over that has not started and therefore still accepts predictions.
 * @param {{ currentInnings: number, formatOvers: number, status: string }} match
 * @param {Array<{ innings: number, over: number }>} cycleBalls
 * @returns {{ innings: number, over: number }|null}
 */
export function nextOpenOver(match, cycleBalls) {
  if (match.status === 'completed') return null;
  const over = 1 + cycleBalls.reduce(
    (latest, ball) => (ball.innings === match.currentInnings ? Math.max(latest, ball.over) : latest),
    0,
  );
  if (over <= match.formatOvers) return { innings: match.currentInnings, over };
  return match.currentInnings === 1 ? { innings: 2, over: 1 } : null;
}

/**
 * Ranks fans by points, then exact hits. Fans level on both share a rank.
 * @param {Array<{ userId: bigint|string, pointsAwarded: number, _count: { _all: number } }>} groups
 * @returns {Array<{ rank: number, userId: string, points: number, exact: number, adjacent: number, scored: number }>}
 */
export function rankLeaderboard(groups) {
  const fans = new Map();
  for (const { userId, pointsAwarded, _count } of groups) {
    const key = String(userId);
    const fan = fans.get(key) ?? { userId: key, points: 0, exact: 0, adjacent: 0, scored: 0 };
    fan.points += pointsAwarded * _count._all;
    fan.scored += _count._all;
    if (pointsAwarded === 10) fan.exact += _count._all;
    if (pointsAwarded === 3) fan.adjacent += _count._all;
    fans.set(key, fan);
  }

  const sorted = [...fans.values()].sort((a, b) => b.points - a.points
    || b.exact - a.exact
    || Number(a.userId) - Number(b.userId));
  let rank = 0;
  return sorted.map((fan, index) => {
    const previous = sorted[index - 1];
    if (!previous || previous.points !== fan.points || previous.exact !== fan.exact) rank = index + 1;
    return { rank, ...fan };
  });
}
