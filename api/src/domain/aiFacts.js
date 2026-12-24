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
