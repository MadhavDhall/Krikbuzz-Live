import { describe, expect, it } from 'vitest';
import { resolveDelivery } from '../src/domain/delivery.js';
import { buildScorecard } from '../src/domain/scorecard.js';
import { simulateDelivery } from '../src/simulator/model.js';

const battingOrder = Array.from({ length: 4 }, (_, index) => ({
  playerId: BigInt(index + 1),
  player: { name: `Batter ${index + 1}`, role: 'batter' },
}));

function ball(over, ballInOver, values = {}) {
  return {
    strikerId: 1n,
    nonStrikerId: 2n,
    bowlerId: 9n,
    over,
    ballInOver,
    legalBall: true,
    runsOffBat: 0,
    extras: 0,
    extraType: 'none',
    wicketType: null,
    dismissedPlayerId: null,
    ...values,
  };
}

describe('scorecard engine', () => {
  it('counts wides and no-balls as runs without advancing legal overs', () => {
    const balls = [
      ball(1, 1, { legalBall: false, extraType: 'wide', extras: 1 }),
      ball(1, 1, { strikerId: 1n, nonStrikerId: 2n, legalBall: false, extraType: 'no_ball', extras: 1 }),
      ...Array.from({ length: 6 }, (_, index) => ball(1, index + 1, {
        strikerId: 1n,
        nonStrikerId: 2n,
        runsOffBat: index === 5 ? 4 : 0,
      })),
    ];
    const score = buildScorecard(balls, { battingOrder });

    expect(score.runs).toBe(6);
    expect(score.extras).toBe(2);
    expect(score.legalBalls).toBe(6);
    expect(score.overs).toBe('1.0');
    expect(score.overSummaries).toEqual([{ over: 1, runs: 6, wickets: 0, legalBalls: 6 }]);
  });

  it('updates strike, replaces the dismissed batter, and records batting and bowling figures', () => {
    const balls = [
      ball(1, 1, { runsOffBat: 1 }),
      ball(1, 2, { strikerId: 2n, nonStrikerId: 1n, runsOffBat: 0 }),
      ball(1, 3, {
        strikerId: 2n,
        nonStrikerId: 1n,
        wicketType: 'caught',
        dismissedPlayerId: 2n,
      }),
    ];
    const score = buildScorecard(balls, {
      battingOrder,
      playerDetails: [
        { playerId: 12n, player: { name: 'Opposition player' } },
        ...battingOrder,
        { playerId: 9n, player: { name: 'Bowler' } },
      ],
    });

    expect(score.current).toMatchObject({ strikerId: '3', nonStrikerId: '1', runs: 0, balls: 0 });
    expect(score.batters).toHaveLength(4);
    expect(score.batters.some((row) => row.playerId === '12')).toBe(false);
    expect(score.batters.find((row) => row.playerId === '2')).toMatchObject({ name: 'Batter 2', out: true, status: 'out' });
    expect(score.batters.find((row) => row.playerId === '3').status).toBe('batting');
    expect(score.bowlers[0]).toMatchObject({ name: 'Bowler', legalBalls: 3, wickets: 1, overs: '0.3' });
    expect(score.fallOfWickets).toEqual([{
      wicket: 1,
      score: 1,
      over: '0.3',
      playerId: '2',
      playerName: 'Batter 2',
    }]);
  });

  it('handles a zero-ball run rate and a completed chase target', () => {
    const empty = buildScorecard([], { targetRuns: 10, battingOrder });
    expect(empty.runRate).toBe(0);
    expect(empty.requiredRunRate).toBe(0.5);

    const completedChase = buildScorecard([
      ball(1, 1, { runsOffBat: 4, extras: 1, extraType: 'bye' }),
    ], { targetRuns: 5, battingOrder, inningsComplete: true });
    expect(completedChase.requiredRunRate).toBeNull();
    expect(completedChase.batters.slice(0, 2).every((row) => row.status === 'not_out')).toBe(true);

    const match = {
      status: 'live',
      currentInnings: 2,
      targetRuns: 5,
      formatOvers: 20,
      battingTeamId: 2n,
      bowlingTeamId: 1n,
    };
    const chased = resolveDelivery(match, [], {
      runsOffBat: 4,
      extras: 1,
      extraType: 'bye',
      wicketType: null,
    });

    expect(chased.next).toMatchObject({ status: 'completed', winnerTeamId: 2n, resultText: '10 wickets' });
  });

  it('switches innings at the legal-ball limit and preserves the first-innings target', () => {
    const match = {
      status: 'live',
      currentInnings: 1,
      targetRuns: null,
      formatOvers: 1,
      battingTeamId: 1n,
      bowlingTeamId: 2n,
    };
    const previousBalls = Array.from({ length: 5 }, (_, index) => ball(1, index + 1));
    const inningsChange = resolveDelivery(match, previousBalls, {
      runsOffBat: 2,
      extras: 0,
      extraType: 'none',
      wicketType: null,
    });

    expect(inningsChange.ball).toMatchObject({ over: 1, ballInOver: 6, legalBall: true });
    expect(inningsChange.next).toMatchObject({
      status: 'live',
      currentInnings: 2,
      battingTeamId: 2n,
      bowlingTeamId: 1n,
      targetRuns: 3,
    });
    expect(buildScorecard([
      ...previousBalls,
      { ...inningsChange.ball, strikerId: 1n, nonStrikerId: 2n, bowlerId: 9n },
    ], { formatOvers: 1 })).toMatchObject({
      overs: '1.0',
      currentOver: 1,
      currentOverBall: 6,
      lockedOvers: [1],
    });
  });

  it('distinguishes a tied chase from a run-margin defeat', () => {
    const match = {
      status: 'live',
      currentInnings: 2,
      targetRuns: 10,
      formatOvers: 1,
      battingTeamId: 2n,
      bowlingTeamId: 1n,
    };
    const createFirstFive = (runs) => Array.from({ length: 5 }, (_, index) => ball(1, index + 1, {
      runsOffBat: runs[index],
    }));
    const delivery = { runsOffBat: 0, extras: 0, extraType: 'none' };

    expect(resolveDelivery(match, createFirstFive([2, 2, 2, 2, 1]), delivery).next).toMatchObject({
      status: 'completed',
      winnerTeamId: null,
      resultText: 'Match tied',
    });
    expect(resolveDelivery(match, createFirstFive([1, 1, 1, 1, 1]), delivery).next).toMatchObject({
      status: 'completed',
      winnerTeamId: 1n,
      resultText: '5 runs',
    });
  });

  it('uses a deterministic, phase-aware simulation source', () => {
    expect(simulateDelivery(20, () => 0.06)).toMatchObject({ wicketType: 'caught' });
    expect(simulateDelivery(20, () => 0.99).runsOffBat).toBeDefined();
    expect(simulateDelivery(1, () => 0.01)).toMatchObject({ extraType: 'wide', extras: 1 });
  });
});
