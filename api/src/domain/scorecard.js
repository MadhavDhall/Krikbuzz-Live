function idOf(player) {
  const id = player.playerId ?? player.id;
  return id == null ? null : String(id);
}

function playerMap(players) {
  return new Map(players.map((player) => {
    const id = idOf(player);
    return [id, { playerId: id, name: player.player?.name ?? player.name ?? null, role: player.player?.role ?? player.role ?? null }];
  }).filter(([id]) => id !== null));
}

function emptyBatter(player) {
  return { ...player, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: false, status: 'did_not_bat' };
}

function overNotation(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

function legalBallsIn(ballRows) {
  return ballRows.reduce((count, ball) => count + Number(ball.legalBall), 0);
}

function deliveryRunsForStrike(ball) {
  const penalty = ['wide', 'no_ball'].includes(ball.extraType) ? 1 : 0;
  return ball.runsOffBat + Math.max(0, ball.extras - penalty);
}

/**
 * Aggregates an innings from its ordered delivery log without accessing the database.
 * @param {Array<object>} balls
 * @param {{ targetRuns?: number|null, formatOvers?: number, battingOrder?: Array<object> }} [options]
 * @returns {object} Innings totals, batter and bowler figures, wickets, and over summaries.
 */
export function buildScorecard(balls, {
  targetRuns = null,
  formatOvers = 20,
  battingOrder = [],
  playerDetails = battingOrder,
  inningsComplete = false,
} = {}) {
  const players = playerMap(playerDetails);
  const battingIds = battingOrder.map(idOf).filter((id) => id !== null);
  const batters = new Map(battingIds.map((id) => [id, emptyBatter(players.get(id) ?? { playerId: id })]));
  const bowlers = new Map();
  const totals = { runs: 0, wickets: 0, legalBalls: 0, extras: 0 };
  const fallOfWickets = [];
  const overs = new Map();
  const bowlingOvers = new Map();
  let strikerId = balls[0] ? String(balls[0].strikerId) : idOf(battingOrder[0] ?? {});
  let nonStrikerId = balls[0] ? String(balls[0].nonStrikerId) : idOf(battingOrder[1] ?? {});
  let partnership = { runs: 0, balls: 0, batterIds: [strikerId, nonStrikerId] };

  const getBatter = (id) => {
    const key = String(id);
    if (!batters.has(key)) batters.set(key, emptyBatter(players.get(key) ?? { playerId: key, name: null, role: null }));
    return batters.get(key);
  };

  const getBowler = (id) => {
    const key = String(id);
    if (!bowlers.has(key)) {
      bowlers.set(key, {
        playerId: key,
        name: players.get(key)?.name ?? null,
        legalBalls: 0,
        runs: 0,
        wickets: 0,
        maidens: 0,
      });
    }
    return bowlers.get(key);
  };

  for (const ball of balls) {
    strikerId = String(ball.strikerId);
    nonStrikerId = String(ball.nonStrikerId);
    const total = ball.runsOffBat + ball.extras;
    const bat = getBatter(strikerId);
    const bowl = getBowler(ball.bowlerId);
    const conceded = total - (['bye', 'leg_bye'].includes(ball.extraType) ? ball.extras : 0);

    totals.runs += total;
    totals.extras += ball.extras;
    bat.runs += ball.runsOffBat;
    if (ball.extraType !== 'wide') bat.balls += 1;
    if (ball.runsOffBat === 4) bat.fours += 1;
    if (ball.runsOffBat === 6) bat.sixes += 1;

    bowl.runs += conceded;
    if (ball.legalBall) {
      totals.legalBalls += 1;
      bowl.legalBalls += 1;
      partnership.balls += 1;
    } else if (ball.extraType === 'no_ball') {
      partnership.balls += 1;
    }

    const bowlingOverKey = `${ball.bowlerId}:${ball.over}`;
    const bowlingOver = bowlingOvers.get(bowlingOverKey) ?? { legalBalls: 0, conceded: 0, bowler: bowl };
    bowlingOver.legalBalls += Number(ball.legalBall);
    bowlingOver.conceded += conceded;
    bowlingOvers.set(bowlingOverKey, bowlingOver);

    if (ball.wicketType) {
      const dismissedId = String(ball.dismissedPlayerId ?? strikerId);
      const dismissed = getBatter(dismissedId);
      dismissed.out = true;
      totals.wickets += 1;
      if (ball.wicketType !== 'run_out') bowl.wickets += 1;
      fallOfWickets.push({
        wicket: totals.wickets,
        score: totals.runs,
        over: overNotation(totals.legalBalls),
        playerId: dismissedId,
        playerName: dismissed.name,
      });

      const position = dismissedId === strikerId ? 'striker' : 'nonStriker';
      if (position === 'striker') strikerId = null;
      else if (dismissedId === nonStrikerId) nonStrikerId = null;

      const nextBatterId = battingIds.find((id) => {
        const row = getBatter(id);
        return !row.out && id !== strikerId && id !== nonStrikerId;
      });
      if (position === 'striker') strikerId = nextBatterId ?? null;
      else nonStrikerId = nextBatterId ?? null;
      partnership = { runs: 0, balls: 0, batterIds: [strikerId, nonStrikerId] };
    } else if (deliveryRunsForStrike(ball) % 2 === 1) {
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
    }

    if (!ball.wicketType) partnership.runs += total;
    partnership.batterIds = [strikerId, nonStrikerId];
    const overRow = overs.get(ball.over) ?? { over: ball.over, runs: 0, wickets: 0, legalBalls: 0 };
    overRow.runs += total;
    overRow.wickets += Number(Boolean(ball.wicketType));
    overRow.legalBalls += Number(ball.legalBall);
    overs.set(ball.over, overRow);

    if (ball.legalBall && ball.ballInOver === 6) [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
  }

  for (const over of bowlingOvers.values()) {
    if (over.legalBalls === 6 && over.conceded === 0) over.bowler.maidens += 1;
  }

  const rate = (runs, ballsCount) => ballsCount ? Number((runs * 6 / ballsCount).toFixed(2)) : 0;
  const active = new Set([strikerId, nonStrikerId].filter(Boolean));
  const completedOvers = Math.floor(totals.legalBalls / 6);
  const batterRows = [...batters.values()].map((row) => {
    let status = 'did_not_bat';
    if (row.out) status = 'out';
    else if (active.has(row.playerId)) status = inningsComplete ? 'not_out' : 'batting';
    else if (row.balls > 0) status = 'not_out';
    return {
      ...row,
      strikeRate: row.balls ? Number((row.runs * 100 / row.balls).toFixed(2)) : 0,
      status,
    };
  });
  const ballsRemaining = Math.max(0, formatOvers * 6 - totals.legalBalls);

  return {
    ...totals,
    overs: overNotation(totals.legalBalls),
    currentOver: Math.min(formatOvers, completedOvers + 1),
    currentOverBall: totals.legalBalls >= formatOvers * 6 ? 6 : totals.legalBalls % 6,
    runRate: rate(totals.runs, totals.legalBalls),
    targetRuns,
    requiredRunRate: inningsComplete || targetRuns == null || ballsRemaining === 0
      ? null
      : rate(Math.max(0, targetRuns - totals.runs), ballsRemaining),
    batters: batterRows,
    bowlers: [...bowlers.values()].map((row) => ({
      ...row,
      overs: overNotation(row.legalBalls),
      economy: rate(row.runs, row.legalBalls),
    })),
    fallOfWickets,
    current: {
      strikerId,
      nonStrikerId,
      runs: partnership.runs,
      balls: partnership.balls,
      batterIds: partnership.batterIds,
    },
    lockedOvers: [...overs.values()].filter((row) => row.legalBalls === 6).map((row) => row.over),
    overSummaries: [...overs.values()],
  };
}
