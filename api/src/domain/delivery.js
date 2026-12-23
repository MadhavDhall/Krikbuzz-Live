function legalBallsIn(balls) {
  return balls.reduce((count, ball) => count + Number(ball.legalBall), 0);
}

function totalRuns(balls) {
  return balls.reduce((sum, ball) => sum + ball.runsOffBat + ball.extras, 0);
}

function wicketsIn(balls) {
  return balls.reduce((count, ball) => count + Number(Boolean(ball.wicketType)), 0);
}

/**
 * Resolves one delivery and the resulting match state without database access.
 * @param {object} match
 * @param {Array<object>} inningsBalls
 * @param {object} delivery
 * @returns {{ ball: object, next: object }} Delivery fields and next match state.
 */
export function resolveDelivery(match, inningsBalls, delivery) {
  const legalBall = !['wide', 'no_ball'].includes(delivery.extraType);
  const legalBalls = legalBallsIn(inningsBalls);
  const runs = delivery.runsOffBat + delivery.extras;
  const inningsRuns = totalRuns(inningsBalls) + runs;
  const inningsWickets = wicketsIn(inningsBalls) + Number(Boolean(delivery.wicketType));
  const over = Math.floor(legalBalls / 6) + 1;
  const ballInOver = legalBalls % 6 + 1;
  const inningsComplete = inningsWickets >= 10
    || (match.currentInnings === 2 && match.targetRuns != null && inningsRuns >= match.targetRuns)
    || (legalBall && legalBalls + 1 >= match.formatOvers * 6);
  const matchComplete = match.currentInnings === 2 && inningsComplete;
  const chaseWon = match.currentInnings === 2 && match.targetRuns != null && inningsRuns >= match.targetRuns;
  const matchTied = matchComplete && !chaseWon && inningsRuns === match.targetRuns - 1;
  const winnerTeamId = matchComplete
    ? chaseWon ? match.battingTeamId : matchTied ? null : match.bowlingTeamId
    : null;
  const resultText = matchComplete
    ? chaseWon
      ? `${10 - inningsWickets} wickets`
      : matchTied
        ? 'Match tied'
        : `${match.targetRuns - inningsRuns} runs`
    : null;

  const ball = {
    ...delivery,
    legalBall,
    innings: match.currentInnings,
    over,
    ballInOver,
  };

  if (inningsComplete && match.currentInnings === 1) {
    return {
      ball,
      next: {
        status: 'live',
        currentInnings: 2,
        battingTeamId: match.bowlingTeamId,
        bowlingTeamId: match.battingTeamId,
        targetRuns: inningsRuns + 1,
        winnerTeamId: null,
        resultText: null,
      },
    };
  }

  return {
    ball,
    next: {
      status: matchComplete ? 'completed' : match.status,
      currentInnings: match.currentInnings,
      battingTeamId: match.battingTeamId,
      bowlingTeamId: match.bowlingTeamId,
      targetRuns: match.targetRuns,
      winnerTeamId,
      resultText,
    },
  };
}
