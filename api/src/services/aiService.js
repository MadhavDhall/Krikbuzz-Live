import { z } from 'zod';
import { createGroqClient } from '../ai/llmClient.js';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { buildMatchFactSheet, checkQuestionScope, verifyNumericClaims } from '../domain/aiFacts.js';
import { matchCache, realtimeBus } from '../realtime/index.js';

const answerSchema = z.object({ answer: z.string().min(1).max(2000) });
const summarySchema = z.object({
  summary: z.string().min(1).max(2000),
  highlights: z.array(z.string().min(1).max(300)).length(3),
});

async function loadCurrentFacts(matchId) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      teamA: true,
      teamB: true,
      battingTeam: true,
      bowlingTeam: true,
      winnerTeam: true,
      squads: { include: { player: true, team: true }, orderBy: { battingOrder: 'asc' } },
    },
  });
  if (!match) return null;
  const balls = await prisma.ball.findMany({
    where: { matchId, cycle: match.cycle },
    orderBy: { seq: 'asc' },
  });
  return { match, factSheet: buildMatchFactSheet(match, balls), balls };
}

function deterministicAnswer(question, facts) {
  const text = question.toLowerCase();
  if (text.includes('top scorer') || text.includes('highest scorer')) {
    const row = facts.topScorer;
    return row ? `${row.name} is the top scorer with ${row.runs} runs.` : 'No batter has scored in the current innings.';
  }
  if (text.includes('best bowler') || text.includes('most wickets')) {
    const row = facts.bestBowler;
    return row ? `${row.name} has taken ${row.wickets} wickets for ${row.runs} runs.` : 'No bowler has taken a wicket.';
  }
  if (text.includes('score') && (text.includes('what') || text.includes('current'))) {
    const current = facts.innings.find((row) => row.innings === facts.currentInnings);
    return current ? `${current.team} are ${current.runs}/${current.wickets} from ${current.overs} overs.` : 'The current score is unavailable.';
  }
  if (text.includes('partnership')) {
    const current = facts.innings.find((row) => row.innings === facts.currentInnings);
    if (!current) return 'No partnership data is available.';
    const names = current.partnership.batterIds
      .map((id) => current.batters.find((batter) => String(batter.playerId) === String(id))?.name)
      .filter(Boolean);
    return names.length ? `${names.join(' and ')} are together for ${current.partnership.runs} runs from ${current.partnership.balls} balls.` : 'No partnership data is available.';
  }
  return null;
}

function fallbackCommentary(delivery) {
  if (delivery.wicketType) return `WICKET! ${delivery.wicketType.replaceAll('_', ' ')}.`;
  if (delivery.extraType === 'wide') return 'Wide ball.';
  if (delivery.extraType === 'no_ball') return 'No ball.';
  if (delivery.runsOffBat === 6) return 'SIX! Cleanly struck over the ropes.';
  if (delivery.runsOffBat === 4) return 'FOUR! Finds the boundary.';
  if (delivery.runsOffBat === 0 && delivery.extras === 0) return 'Dot ball.';
  const runs = delivery.runsOffBat + delivery.extras;
  return `${runs} ${runs === 1 ? 'run' : 'runs'}.`;
}

function createQueue(concurrency = 2) {
  let active = 0;
  const waiting = [];
  const runNext = () => {
    if (active >= concurrency) return;
    const task = waiting.shift();
    if (!task) return;
    active += 1;
    Promise.resolve(task()).finally(() => {
      active -= 1;
      runNext();
    });
  };
  return (task) => new Promise((resolve, reject) => {
    waiting.push(async () => {
      try { resolve(await task()); } catch (error) { reject(error); }
    });
    runNext();
  });
}

/**
 * Creates the grounded AI service used by routes and delivery hooks.
 * @param {{ llm?: { completeJson: Function }|null, commentaryLlm?: { completeJson: Function }|null, logger?: Pick<Console, 'warn'>, queueConcurrency?: number }} [options]
 * @returns {object} Grounded answers, commentary and summaries.
 */
export function createAIService({ llm = null, commentaryLlm = llm, logger = console, queueConcurrency = 2 } = {}) {
  const commentaryQueue = createQueue(queueConcurrency);

  return {
    commentaryQueue,
    async answer(matchId, question) {
      const scope = checkQuestionScope(question);
      if (!scope.answerable) return { answer: scope.reason, grounded: true, factsUsed: [] };
      const loaded = await loadCurrentFacts(matchId);
      if (!loaded) return { answer: 'Match not found.', grounded: false, factsUsed: [] };
      const direct = deterministicAnswer(question, loaded.factSheet);
      if (direct) {
        const verified = verifyNumericClaims(direct, loaded.factSheet);
        return verified.valid
          ? { answer: direct, grounded: true, factsUsed: ['scorecard', 'top_scorer', 'bowling'] }
          : { answer: 'I do not have that fact in the current match data.', grounded: true, factsUsed: [] };
      }
      if (!llm) return { answer: 'I do not have enough grounded match data to answer that question.', grounded: true, factsUsed: [] };
      try {
        const parsed = answerSchema.parse(await llm.completeJson({
          system: 'Answer only from the JSON fact sheet. Quote every number verbatim. Do not infer or compute missing metrics. If a fact is absent, say you do not have that data. Return JSON with an "answer" string.',
          user: JSON.stringify({ question, facts: loaded.factSheet }),
        }));
        const verified = verifyNumericClaims(parsed.answer, loaded.factSheet);
        if (!verified.valid) {
          logger.warn('AI numeric guardrail rejected an ungrounded answer:', verified.ungrounded);
          return { answer: 'I do not have that fact in the current match data.', grounded: true, factsUsed: ['fact_sheet'] };
        }
        return { answer: parsed.answer, grounded: true, factsUsed: ['fact_sheet'] };
      } catch (error) {
        logger.warn('Grounded match answer unavailable:', error.message);
        return { answer: 'I do not have enough grounded match data to answer that question.', grounded: true, factsUsed: [] };
      }
    },

    async generateCommentary(matchId, ball) {
      return commentaryQueue(async () => {
        let commentary = ball.commentary ?? fallbackCommentary(ball);
        if (commentaryLlm) {
          try {
            const loaded = await loadCurrentFacts(matchId);
            if (loaded && loaded.match.cycle === ball.cycle && loaded.match.aiCommentaryEnabled) {
              const factSheet = buildMatchFactSheet(loaded.match, loaded.balls.filter((item) => item.seq <= ball.seq));
              const innings = factSheet.innings.find((row) => row.innings === ball.innings);
              const parsed = z.object({ commentary: z.string().min(1).max(300) }).parse(await commentaryLlm.completeJson({
                system: 'Write one concise cricket commentary line from the delivery facts only. Do not invent shots, field positions, prior events, or statistics. Return JSON with a "commentary" string.',
                user: JSON.stringify({
                  batter: innings?.batters.find((batter) => String(batter.playerId) === String(ball.strikerId))?.name,
                  bowler: innings?.bowlers.find((bowler) => String(bowler.playerId) === String(ball.bowlerId))?.name,
                  innings: ball.innings,
                  over: ball.over,
                  ballInOver: ball.ballInOver,
                  runsOffBat: ball.runsOffBat,
                  extras: ball.extras,
                  extraType: ball.extraType,
                  wicketType: ball.wicketType,
                  currentScore: innings && { runs: innings.runs, wickets: innings.wickets, overs: innings.overs },
                }),
              }));
              if (verifyNumericClaims(parsed.commentary, factSheet).valid) commentary = parsed.commentary;
              else logger.warn('AI commentary guardrail rejected an ungrounded number');
            }
          } catch (error) {
            logger.warn('Ball commentary LLM unavailable, using template:', error.message);
          }
        }
        await prisma.ball.update({
          where: { id: ball.id },
          data: { commentary },
        });
        await matchCache.invalidateMatch(matchId);
        await realtimeBus.publish(`match:${matchId}`, { type: 'commentary', matchId, seq: ball.seq, commentary });
        return commentary;
      });
    },

    async generateSummary(matchId, innings) {
      const loaded = await loadCurrentFacts(matchId);
      if (!loaded) return null;
      const factSheet = loaded.factSheet.innings.find((row) => row.innings === innings);
      if (!factSheet) return null;
      let summary = `${factSheet.team ?? 'The team'} finished on ${factSheet.runs}/${factSheet.wickets} from ${factSheet.overs} overs.`;
      let highlights = [
        `${factSheet.runs} runs were scored`,
        `${factSheet.wickets} wickets fell`,
        `${factSheet.extras} extra runs were conceded`,
      ];
      if (llm) {
        try {
          const parsed = summarySchema.parse(await llm.completeJson({
            system: 'Summarize only the completed innings fact sheet. Use only listed numbers. Return JSON with a "summary" string and a "highlights" array containing exactly 3 strings.',
            user: JSON.stringify({ innings: factSheet }),
          }));
          const verified = verifyNumericClaims(`${parsed.summary} ${parsed.highlights.join(' ')}`, loaded.factSheet);
          if (verified.valid) { summary = parsed.summary; highlights = parsed.highlights; }
          else logger.warn('AI innings summary guardrail rejected an ungrounded number:', verified.ungrounded);
        } catch (error) {
          logger.warn('Innings summary LLM unavailable, using grounded template:', error.message);
        }
      }
      const stored = await prisma.inningsSummary.upsert({
        where: { matchId_cycle_innings: { matchId, cycle: loaded.match.cycle, innings } },
        update: { summary, highlights },
        create: { matchId, cycle: loaded.match.cycle, innings, summary, highlights },
      });
      const payload = {
        id: String(stored.id),
        matchId,
        cycle: stored.cycle,
        innings: stored.innings,
        summary: stored.summary,
        highlights: stored.highlights,
        createdAt: stored.createdAt,
      };
      await realtimeBus.publish(`match:${matchId}`, { type: 'innings_summary', matchId, ...payload });
      return payload;
    },
  };
}

const defaultAIService = createAIService({
  llm: config.GROQ_API_KEY && config.NODE_ENV !== 'test'
    ? createGroqClient({ apiKey: config.GROQ_API_KEY, model: config.GROQ_ANSWER_MODEL, timeoutMs: 3000 })
    : null,
  commentaryLlm: config.GROQ_API_KEY && config.NODE_ENV !== 'test'
    ? createGroqClient({ apiKey: config.GROQ_API_KEY, model: config.GROQ_COMMENTARY_MODEL, timeoutMs: 3000 })
    : null,
});

export async function answerMatchQuestion(matchId, question) {
  return defaultAIService.answer(matchId, question);
}
export async function getMatchSummaries(matchId) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true, cycle: true } });
  if (!match) return null;
  const summaries = await prisma.inningsSummary.findMany({
    where: { matchId, cycle: match.cycle },
    orderBy: { innings: 'asc' },
  });
  return summaries.map((row) => ({
    id: String(row.id), matchId: row.matchId, cycle: row.cycle, innings: row.innings,
    summary: row.summary, highlights: row.highlights, createdAt: row.createdAt,
  }));
}
export const aiService = defaultAIService;
