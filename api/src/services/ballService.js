import { prisma } from '../db.js';
import { buildScorecard } from '../domain/scorecard.js';
import { resolveDelivery } from '../domain/delivery.js';
import { simulateDelivery } from '../simulator/model.js';
import { realtimeBus, matchCache } from '../realtime/index.js';
import { settleAndBroadcast } from './predictionService.js';
import { aiService } from './aiService.js';
import { dispatchWicketPush } from './pushService.js';
import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { listAvailableReplaySlots, loadReplay } from '../simulator/replay.js';

function serviceError(message, status) {
  return Object.assign(new Error(message), { status });
}

function createDelivery(override, over, random) {
  const extraType = override?.extraType;
  const defaults = {
    runsOffBat: 0,
    extras: ['wide', 'no_ball', 'bye', 'leg_bye'].includes(extraType) ? 1 : 0,
    extraType: 'none',
  };
  const delivery = override && Object.keys(override).length
    ? { ...defaults, ...override }
    : simulateDelivery(over, random);

  if (delivery.runsOffBat < 0 || delivery.runsOffBat > 6 || delivery.extras < 0 || delivery.extras > 5) {
    throw serviceError('Invalid delivery runs', 400);
  }
  if (delivery.extraType === 'none' && delivery.extras !== 0) {
    throw serviceError('A delivery without extras cannot have extra runs', 400);
  }
  if (delivery.extraType !== 'none' && delivery.extras === 0) {
    throw serviceError('An extra delivery must include at least one extra run', 400);
  }
  if (delivery.wicketType && ['wide', 'no_ball'].includes(delivery.extraType) && delivery.wicketType !== 'run_out') {
    throw serviceError('Only a run out can occur on a wide or no-ball', 400);
  }

  return delivery;
}

function deliveryCommentary(delivery, batterName) {
  if (delivery.wicketType) return `WICKET! ${batterName} is out (${delivery.wicketType.replaceAll('_', ' ')}).`;
  if (delivery.extraType === 'wide') return 'Wide ball.';
  const runs = delivery.runsOffBat + delivery.extras;
  const runsText = `${runs} ${runs === 1 ? 'run' : 'runs'}.`;
  if (delivery.extraType === 'no_ball') return delivery.runsOffBat === 4
    ? 'No-ball, driven away for four.'
    : `No-ball. ${runsText}`;
  if (delivery.runsOffBat === 6) return 'SIX! Cleanly struck over the ropes.';
  if (delivery.runsOffBat === 4) return 'FOUR! Finds the boundary.';
  if (delivery.runsOffBat === 0 && delivery.extras === 0) return 'Dot ball.';
  return runsText;
}

function chooseBowler(bowlingOrder, balls, over, formatOvers) {
  const bowlingOptions = bowlingOrder.filter(({ player }) => ['bowler', 'all_rounder'].includes(player.role));
  const minOptions = Math.ceil(formatOvers / 4);
  const candidates = bowlingOptions.length >= minOptions ? bowlingOptions : bowlingOrder;
  const options = candidates.filter((player) => {
    const legalBalls = balls.reduce((count, ball) => count + (
      String(ball.bowlerId) === String(player.playerId) && ball.legalBall ? 1 : 0
    ), 0);
    return legalBalls < 24;
  });
  if (!options.length) throw serviceError('No eligible bowler is available for this over', 409);

  const ballsInOver = balls.filter((ball) => ball.over === over);
  if (ballsInOver.length) return ballsInOver.at(-1).bowlerId;

  const previousBowlerId = balls.at(-1)?.bowlerId;
  const available = options.filter((player) => String(player.playerId) !== String(previousBowlerId));
  const rotation = available.length ? available : options;
  return rotation[(over - 1) % rotation.length].playerId;
}

async function appendDelivery(tx, matchId, override, random, allowPaused) {
  const match = await tx.match.findUnique({ where: { id: matchId } });
  if (!match) throw serviceError('Match not found', 404);
  if (match.status !== 'live' && !(allowPaused && match.status === 'paused')) {
    throw serviceError(`Match is ${match.status}; start it before recording a delivery`, 409);
  }

  const squads = await tx.matchSquad.findMany({
    where: { matchId, teamId: match.battingTeamId },
    include: { player: true },
    orderBy: { battingOrder: 'asc' },
  });
  const bowlingSquads = await tx.matchSquad.findMany({
    where: { matchId, teamId: match.bowlingTeamId },
    include: { player: true },
    orderBy: { battingOrder: 'asc' },
  });
  const inningsBalls = await tx.ball.findMany({
    where: { matchId, cycle: match.cycle, innings: match.currentInnings },
    orderBy: { seq: 'asc' },
  });
  let replaySource = match.replaySource;
  if (!replaySource) {
    const alreadyStarted = inningsBalls.length > 0 || match.currentInnings > 1;
    if (alreadyStarted) {
      replaySource = 'legacy';
    } else {
      const availableSlots = await listAvailableReplaySlots(config.REPLAY_DIR);
      if (availableSlots.length === 0) {
        console.warn(`No replay slots are activated; match ${matchId} will use the legacy simulator`);
        replaySource = 'legacy';
      } else {
        const chosen = matchId === 'demo'
          ? availableSlots[(match.cycle - 1) % availableSlots.length]
          : availableSlots[createHash('sha256').update(matchId).digest()[0] % availableSlots.length];
        try {
          await loadReplay(config.REPLAY_DIR, chosen.digest);
          replaySource = chosen.digest;
        } catch (error) {
          console.error(`Replay slot ${chosen.slot} is invalid; match ${matchId} will use the legacy simulator`, error);
          replaySource = 'legacy';
        }
      }
    }
  }
  if (replaySource !== 'legacy' && override !== null) {
    throw serviceError('Manual deliveries are disabled for replay matches', 409);
  }
  const replay = replaySource === 'legacy' ? null : await loadReplay(config.REPLAY_DIR, replaySource);
  const replayBall = replay?.deliveries[match.replayPosition ?? 0];
  if (replay && (!replayBall || replayBall.innings !== match.currentInnings)) {
    throw serviceError('Replay position does not match the current innings', 409);
  }
  const battingState = buildScorecard(inningsBalls, {
    formatOvers: match.formatOvers,
    battingOrder: squads,
  });

  if (squads.length < 2 || bowlingSquads.length < 1) {
    throw serviceError('Match rosters are incomplete', 409);
  }
  if (!battingState.current.strikerId || !battingState.current.nonStrikerId) {
    throw serviceError('No eligible batter is available', 409);
  }

  const legalBalls = inningsBalls.reduce((count, ball) => count + Number(ball.legalBall), 0);
  const over = Math.floor(legalBalls / 6) + 1;
  const replayOverride = replayBall && {
    runsOffBat: replayBall.runsOffBat,
    extras: replayBall.extras,
    extraType: replayBall.extraType,
    wicketType: replayBall.wicketType,
    shotType: replayBall.shotType,
    shotDirection: replayBall.shotDirection,
  };
  const delivery = createDelivery(replayOverride || override, over, random);
  const bowlerId = chooseBowler(bowlingSquads, inningsBalls, over, match.formatOvers);
  const striker = squads.find((squad) => String(squad.playerId) === battingState.current.strikerId);
  const nonStriker = squads.find((squad) => String(squad.playerId) === battingState.current.nonStrikerId);
  if (!striker || !nonStriker) throw serviceError('Current batters are not on the match roster', 409);
  const resolved = resolveDelivery(match, inningsBalls, {
    ...delivery,
    commentary: typeof replayBall?.commentary === 'string'
      && replayBall.commentary.trim().length > 0 && replayBall.commentary.trim().length <= 300
      ? replayBall.commentary.trim()
      : deliveryCommentary(delivery, striker.player.name),
    strikerId: BigInt(battingState.current.strikerId),
    nonStrikerId: BigInt(battingState.current.nonStrikerId),
    bowlerId: BigInt(bowlerId),
    dismissedPlayerId: delivery.wicketType ? BigInt(battingState.current.strikerId) : null,
  });

  const updatedMatch = await tx.match.update({
    where: { id: matchId },
    data: {
      lastSeq: { increment: 1 },
      replaySource,
      ...(replay && { replayPosition: { increment: 1 } }),
      ...resolved.next,
    },
  });
  const ball = await tx.ball.create({
    data: {
      ...resolved.ball,
      matchId,
      cycle: match.cycle,
      seq: updatedMatch.lastSeq,
    },
  });

  return { match: updatedMatch, ball };
}

/**
 * Atomically appends a simulated or overridden delivery and updates match state.
 * @param {string} matchId
 * @param {object|null} [override]
 * @param {{ random?: () => number, allowPaused?: boolean }} [options]
 * @returns {Promise<object>}
 */
export async function recordDelivery(matchId, override = null, { random = Math.random, allowPaused = false } = {}) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await prisma.$transaction(
        (tx) => appendDelivery(tx, matchId, override, random, allowPaused),
        { isolationLevel: 'Serializable' },
      );
      await matchCache.invalidateMatch(matchId);
      await realtimeBus.publish(`match:${matchId}`, {
        type: 'ball',
        matchId,
        ball: JSON.parse(JSON.stringify(result.ball, (_key, item) => typeof item === 'bigint' ? String(item) : item)),
      });
      if (result.ball.wicketType) {
        void dispatchWicketPush(matchId, result.ball).catch((error) => {
          console.error('Wicket push dispatch failed', error);
        });
      }
      const overEnded = result.ball.legalBall && result.ball.ballInOver === 6;
      const inningsEnded = result.match.status === 'completed' || result.match.currentInnings !== result.ball.innings;
      if (overEnded || inningsEnded) await settleAndBroadcast(matchId);
      if (inningsEnded) {
        if (result.ball.innings === 1) {
          void aiService.generateSummary(matchId, 1).catch((error) => {
            console.error('Innings 1 summary generation failed', error);
          });
        }
        if (result.match.status === 'completed') {
          void aiService.generateSummary(matchId, 2).catch((error) => {
            console.error('Match summary generation failed', error);
          });
        }
      }
      return result;
    } catch (error) {
      if (['P2034', 'P2002'].includes(error.code) && attempt < 2) continue;
      throw error;
    }
  }
  throw serviceError('Could not append delivery after concurrent updates', 409);
}

/**
 * Starts a new demo cycle after a completed match while preserving feed sequence.
 * @param {string} matchId
 * @returns {Promise<object|null>}
 */
export async function restartCompletedMatch(matchId) {
  const restarted = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match || match.status !== 'completed') return match;
    let teamAId = match.teamAId;
    let teamBId = match.teamBId;
    let title = match.title;
    if (matchId === 'demo') {
      const teams = await tx.team.findMany({
        where: { shortName: { in: ['MM', 'DD', 'BB', 'CC', 'KF', 'JJ'] } },
        include: { players: { orderBy: { id: 'asc' } } },
        orderBy: { shortName: 'asc' },
      });
      if (teams.length !== 6 || teams.some((team) => team.players.length < 11)) {
        throw serviceError('Demo teams need at least 11 players each; run the database seed', 409);
      }
      const pairs = teams.flatMap((team) => teams.filter((opponent) => opponent.id !== team.id)
        .map((opponent) => [team, opponent]));
      const [teamA, teamB] = pairs[match.cycle % pairs.length];
      teamAId = teamA.id;
      teamBId = teamB.id;
      title = `${teamA.name} vs ${teamB.name} · T20 League`;
      await tx.matchSquad.deleteMany({ where: { matchId } });
      await tx.matchSquad.createMany({
        data: [teamA, teamB].flatMap((team) => team.players.slice(0, 11).map((player, index) => ({
          matchId,
          teamId: team.id,
          playerId: player.id,
          battingOrder: index + 1,
          isCaptain: index === 0,
          isKeeper: player.role === 'wicket_keeper',
        }))),
      });
    }
    const restartedMatch = await tx.match.update({
      where: { id: matchId },
      data: {
        status: 'live',
        cycle: { increment: 1 },
        replaySource: null,
        replayPosition: 0,
        aiCommentaryEnabled: false,
        currentInnings: 1,
        teamAId,
        teamBId,
        title,
        battingTeamId: teamAId,
        bowlingTeamId: teamBId,
        winnerTeamId: null,
        targetRuns: null,
        resultText: null,
      },
    });
    const nextCycle = match.cycle + 1;
    if (nextCycle > 5) {
      const pruneBeforeCycle = nextCycle - 4;
      await Promise.all([
        tx.ball.deleteMany({
          where: { matchId, cycle: { lt: pruneBeforeCycle } },
        }),
        tx.prediction.deleteMany({
          where: { matchId, cycle: { lt: pruneBeforeCycle } },
        }),
        tx.chatMessage.deleteMany({
          where: {
            matchId,
            cycle: { not: null, lt: pruneBeforeCycle },
          },
        }),
        tx.inningsSummary.deleteMany({
          where: { matchId, cycle: { lt: pruneBeforeCycle } },
        }),
      ]);
    }
    return restartedMatch;
  }, { isolationLevel: 'Serializable' });
  if (restarted?.status === 'live') {
    await matchCache.invalidateMatch(matchId);
    await realtimeBus.publish(`match:${matchId}`, {
      type: 'match_reset',
      matchId,
      cycle: restarted.cycle,
      seq: restarted.lastSeq,
    });
  }
  return restarted;
}
