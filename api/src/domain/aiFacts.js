import { buildScorecard } from './scorecard.js';

function numberValues(value, values) {
  if (value == null) return;
  if (typeof value === 'number') values.add(String(value));
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) values.add(value.trim());
}

/**
 * Detects questions that are outside the current match fact sheet.
 * @param {string} question
 * @returns {{ answerable: boolean, reason: string|null }}
 */
export function checkQuestionScope(question) {
  const text = String(question).toLowerCase();
  const blocked = [
    'weather', 'temperature', 'rain forecast', 'head to head', 'previous meeting',
    'salary', 'wage', 'net worth', '2011 world cup', 'world cup winner',
    'who will win', 'future', 'tomorrow', 'unrelated',
  ];
  if (blocked.some((phrase) => text.includes(phrase))) {
    return { answerable: false, reason: 'I can only answer questions grounded in the current match data.' };
  }
  if (!/\p{L}/u.test(text)) return { answerable: false, reason: 'Please ask a cricket question about the current match.' };
  return { answerable: true, reason: null };
}

/**
 * Builds a fact sheet containing only persisted facts from the match's current cycle.
 * @param {object} match
 * @param {Array<object>} balls
 * @returns {object}
 */
export function buildMatchFactSheet(match, balls) {
  const innings = [1, 2].map((inningsNumber) => {
    const inningsBalls = balls.filter((ball) => ball.innings === inningsNumber);
    const teamId = inningsNumber === 1 ? match.teamAId : match.teamBId;
    const battingOrder = match.squads.filter((squad) => String(squad.teamId) === String(teamId));
    const team = inningsNumber === 1 ? match.teamA : match.teamB;
    const score = buildScorecard(inningsBalls, {
      targetRuns: inningsNumber === 2 ? match.targetRuns : null,
      formatOvers: match.formatOvers,
      battingOrder,
      playerDetails: match.squads,
      inningsComplete: inningsNumber < match.currentInnings || match.status === 'completed',
    });
    return {
      innings: inningsNumber,
      team: team?.name ?? null,
      runs: score.runs,
      wickets: score.wickets,
      overs: score.overs,
      extras: score.extras,
      runRate: score.runRate,
      requiredRunRate: score.requiredRunRate,
      targetRuns: score.targetRuns,
      batters: score.batters.map(({ playerId, name, runs, balls, fours, sixes, strikeRate, status }) =>
        ({ playerId, name, runs, balls, fours, sixes, strikeRate, status })),
      bowlers: score.bowlers.map(({ playerId, name, overs, runs, wickets, economy, maidens }) =>
        ({ playerId, name, overs, runs, wickets, economy, maidens })),
      fallOfWickets: score.fallOfWickets,
      partnership: score.current,
      overSummaries: score.overSummaries,
    };
  }).filter((row) => row.overs !== '0.0' || balls.some((ball) => ball.innings === row.innings));

  const batters = innings.flatMap((inning) => inning.batters.map((batter) => ({ ...batter, innings: inning.innings })));
  const bowlers = innings.flatMap((inning) => inning.bowlers.map((bowler) => ({ ...bowler, innings: inning.innings })));
  const topScorer = [...batters].sort((a, b) => b.runs - a.runs)[0] ?? null;
  const bestBowler = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] ?? null;
  const factSheet = {
    matchId: match.id,
    cycle: match.cycle,
    title: match.title,
    venue: match.venue,
    status: match.status,
    teams: { teamA: match.teamA?.name ?? null, teamB: match.teamB?.name ?? null },
    formatOvers: match.formatOvers,
    currentInnings: match.currentInnings,
    targetRuns: match.targetRuns,
    resultText: match.resultText,
    innings,
    topScorer,
    bestBowler,
    lastSixBalls: balls.slice(-6).map((ball) => ({
      seq: ball.seq,
      innings: ball.innings,
      over: ball.over,
      ballInOver: ball.ballInOver,
      runsOffBat: ball.runsOffBat,
      extras: ball.extras,
      extraType: ball.extraType,
      wicketType: ball.wicketType,
    })),
  };

  const allowedNumbers = new Set();
  const collect = (value) => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
    else numberValues(value, allowedNumbers);
  };
  collect(factSheet);
  factSheet.allowedNumbers = [...allowedNumbers].sort();
  return factSheet;
}

/**
 * Builds a delivery prompt payload from only the balls available through the current ball.
 * @param {object} match
 * @param {Array<object>} priorBalls
 * @param {object} ball
 * @returns {object}
 */
export function buildCommentaryFacts(match, priorBalls, ball) {
  const balls = [...priorBalls.filter((row) => row.seq < ball.seq), ball]
    .filter((row, index, rows) => rows.findIndex((candidate) => candidate.seq === row.seq) === index)
    .sort((a, b) => a.seq - b.seq);
  const inningsBalls = balls.filter((row) => row.innings === ball.innings);
  const factSheet = buildMatchFactSheet(match, balls);
  const innings = factSheet.innings.find((row) => row.innings === ball.innings);
  const nameOf = (id) => match.squads.find((row) => String(row.playerId) === String(id))?.player?.name ?? null;
  const batter = innings?.batters.find((row) => String(row.playerId) === String(ball.strikerId));
  const bowler = innings?.bowlers.find((row) => String(row.playerId) === String(ball.bowlerId));
  let previousBowlerWickets = 0;
  for (const row of inningsBalls.slice(0, -1).reverse()) {
    if (String(row.bowlerId) !== String(ball.bowlerId)) break;
    if (!row.wicketType || row.wicketType === 'run_out') break;
    previousBowlerWickets += 1;
  }
  const beforeRuns = inningsBalls.slice(0, -1)
    .filter((row) => String(row.strikerId) === String(ball.strikerId))
    .reduce((total, row) => total + row.runsOffBat, 0);
  const overComplete = ball.legalBall && ball.ballInOver === 6;
  const overConceded = inningsBalls.filter((row) => row.over === ball.over
    && String(row.bowlerId) === String(ball.bowlerId))
    .reduce((total, row) => total + row.runsOffBat + row.extras
      - (['bye', 'leg_bye'].includes(row.extraType) ? row.extras : 0), 0);
  const matchWon = ball.innings === 2 && match.status === 'completed'
    && match.targetRuns != null && innings?.runs >= match.targetRuns;

  return {
    idx: ball.seq,
    innings: ball.innings,
    overBall: `${ball.over}.${ball.ballInOver}`,
    batter: nameOf(ball.strikerId),
    nonStriker: nameOf(ball.nonStrikerId),
    bowler: nameOf(ball.bowlerId),
    outcome: ball.wicketType ? `wicket (${ball.wicketType.replaceAll('_', ' ')})`
      : ball.extraType !== 'none' ? ball.extraType
        : ball.runsOffBat === 0 ? 'dot' : `${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} off the bat`,
    runs: ball.runsOffBat + ball.extras,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    wicketType: ball.wicketType,
    shotType: ball.shotType ?? null,
    shotDirection: ball.shotDirection ?? null,
    teamScore: { runs: innings?.runs ?? 0, wickets: innings?.wickets ?? 0, overs: innings?.overs ?? '0.0' },
    batterFigures: batter ? { runs: batter.runs, balls: batter.balls, fours: batter.fours, sixes: batter.sixes } : null,
    bowlerFigures: bowler ? { overs: bowler.overs, runs: bowler.runs, wickets: bowler.wickets, maidens: bowler.maidens } : null,
    partnership: innings?.partnership ?? null,
    lastSixBalls: inningsBalls.slice(-6).map((row) => ({
      overBall: `${row.over}.${row.ballInOver}`, runs: row.runsOffBat + row.extras,
      wicketType: row.wicketType, extraType: row.extraType,
    })),
    target: ball.innings === 2 ? match.targetRuns : null,
    requiredRate: ball.innings === 2 ? innings?.requiredRunRate ?? null : null,
    events: {
      fifty: beforeRuns < 50 && (batter?.runs ?? 0) >= 50,
      hundred: beforeRuns < 100 && (batter?.runs ?? 0) >= 100,
      hatTrickChance: previousBowlerWickets >= 2,
      hatTrickCompleted: Boolean(ball.wicketType && ball.wicketType !== 'run_out' && previousBowlerWickets >= 2),
      maiden: Boolean(overComplete && overConceded === 0),
      lastOver: ball.over === match.formatOvers,
      matchWon,
    },
    allowedNumbers: [...new Set([...(factSheet.allowedNumbers ?? []), String(ball.seq)])],
  };
}

/**
 * Builds the computed innings story inputs from the completed scorecard and delivery log.
 * @param {object} factSheet
 * @param {Array<object>} balls
 * @param {object} match
 * @param {number} inningsNumber
 * @returns {object}
 */
export function buildInningsStoryFacts(factSheet, balls, match, inningsNumber) {
  const inningsBalls = balls.filter((ball) => ball.innings === inningsNumber);
  let partnership = { runs: 0, balls: 0, batterIds: [] };
  let bestPartnership = { runs: 0, balls: 0, batters: [] };
  for (const ball of inningsBalls) {
    partnership.batterIds = [String(ball.strikerId), String(ball.nonStrikerId)];
    partnership.runs += ball.runsOffBat + ball.extras;
    partnership.balls += Number(ball.legalBall || ball.extraType === 'no_ball');
    if (ball.wicketType) {
      if (partnership.runs > bestPartnership.runs) {
        bestPartnership = {
          runs: partnership.runs,
          balls: partnership.balls,
          batters: partnership.batterIds.map((id) => match.squads.find((row) => String(row.playerId) === id)?.player?.name).filter(Boolean),
        };
      }
      partnership = { runs: 0, balls: 0, batterIds: [] };
    }
  }
  if (partnership.runs > bestPartnership.runs) {
    bestPartnership = {
      runs: partnership.runs,
      balls: partnership.balls,
      batters: partnership.batterIds.map((id) => match.squads.find((row) => String(row.playerId) === id)?.player?.name).filter(Boolean),
    };
  }
  const turningPointOvers = [...factSheet.overSummaries]
    .sort((a, b) => b.wickets - a.wickets || b.runs - a.runs || a.over - b.over)
    .slice(0, 3);
  return {
    finalScorecard: {
      team: factSheet.team, runs: factSheet.runs, wickets: factSheet.wickets, overs: factSheet.overs,
      extras: factSheet.extras, runRate: factSheet.runRate,
      target: inningsNumber === 2 ? match.targetRuns : null,
      result: inningsNumber === 2 ? match.resultText : null,
    },
    topBatters: [...factSheet.batters].filter((row) => row.balls > 0).sort((a, b) => b.runs - a.runs).slice(0, 3),
    topBowlers: [...factSheet.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 3),
    bestPartnership,
    fallOfWickets: factSheet.fallOfWickets,
    turningPointOvers,
  };
}

/**
 * Verifies that every numeric claim in an answer appears in the fact sheet.
 * @param {string} answer
 * @param {object} factSheet
 * @returns {{ valid: boolean, ungrounded: string[] }}
 */
export function verifyNumericClaims(answer, factSheet) {
  const allowed = new Set(factSheet.allowedNumbers ?? []);
  const claims = String(answer).match(/-?\d+(?:\.\d+)?/g) ?? [];
  const ungrounded = [...new Set(claims.filter((claim) => !allowed.has(claim)))];
  return { valid: ungrounded.length === 0, ungrounded };
}
