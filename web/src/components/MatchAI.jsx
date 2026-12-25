import { useEffect, useState } from 'react';
import { askMatch, getInningsSummaries, setCommentaryEnabled } from '../lib/matches.js';

const SUGGESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'Who is the best bowler?',
];

/** @param {{ match: object, summariesVersion: number, onCommentaryChange: Function }} props @returns {JSX.Element} */
export function MatchAI({ match, summariesVersion, onCommentaryChange }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [summaries, setSummaries] = useState([]);
  const [summaryError, setSummaryError] = useState('');
  const [loadingSummaries, setLoadingSummaries] = useState(true);
  const [retry, setRetry] = useState(0);
  const [changingCommentary, setChangingCommentary] = useState(false);
  const [commentaryError, setCommentaryError] = useState('');

  useEffect(() => {
    let active = true;
    setLoadingSummaries(true);
    getInningsSummaries(match.id)
      .then((rows) => {
        if (!active) return;
        setSummaries(rows.filter((row) => row.cycle === match.cycle));
        setSummaryError('');
      })
      .catch((error) => {
        if (active) setSummaryError(error.message);
      })
      .finally(() => {
        if (active) setLoadingSummaries(false);
      });
    return () => { active = false; };
  }, [match.id, match.cycle, summariesVersion, retry]);

  async function submit(event) {
    event.preventDefault();
    const text = question.trim();
    if (!text || asking) return;
    setAsking(true);
    setAskError('');
    setAnswer(null);
    try {
      const result = await askMatch(match.id, text);
      setAnswer({ question: text, ...result });
    } catch (error) {
      setAskError(error.message);
    } finally {
      setAsking(false);
    }
  }

  async function toggleCommentary() {
    setChangingCommentary(true);
    setCommentaryError('');
    try {
      const result = await setCommentaryEnabled(match.id, !match.aiCommentaryEnabled, match.cycle);
      onCommentaryChange(result);
    } catch (error) {
      setCommentaryError(error.message);
    } finally {
      setChangingCommentary(false);
    }
  }

  return (
    <div className="match-ai">
      <section className="data-card ai-commentary-settings" aria-labelledby="ai-commentary-heading">
        <div>
          <h2 id="ai-commentary-heading">AI ball commentary</h2>
          <p>Shared for this match. AI commentary requires a configured Groq key, uses credits, and switches off when a new match starts. Any signed-in fan can change this.</p>
          <p role="status">Currently {match.aiCommentaryEnabled ? 'on' : 'off'}. Basic ball commentary is always available.</p>
          <p>Questions, recaps and chat moderation may still use Groq credits. Requests already in progress may finish after switching off.</p>
        </div>
        <button type="button" disabled={changingCommentary} onClick={toggleCommentary}>
          {changingCommentary ? 'Saving…' : match.aiCommentaryEnabled ? 'Disable AI commentary' : 'Enable AI commentary'}
        </button>
        {commentaryError && <p className="ai-error" role="alert">{commentaryError}</p>}
      </section>
      <section className="data-card ai-ask" aria-labelledby="ask-match-heading">
        <div className="ai-heading">
          <div>
            <p className="ai-eyebrow">MATCH AI</p>
            <h2 id="ask-match-heading">Ask the match</h2>
          </div>
          <span className="ai-badge">BETA</span>
        </div>
        <p className="ai-intro">Ask about this match’s score, players and recent action.</p>
        <div className="ai-suggestions" aria-label="Suggested questions">
          {SUGGESTIONS.map((suggestion) => (
            <button type="button" key={suggestion} disabled={asking} onClick={() => setQuestion(suggestion)}>
              {suggestion}
            </button>
          ))}
        </div>
        <form className="ai-form" onSubmit={submit}>
          <label htmlFor="match-question">YOUR QUESTION</label>
          <div className="ai-input-row">
            <input
              id="match-question"
              type="text"
              maxLength={500}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="What’s happening in the match?"
              autoComplete="off"
              required
            />
            <button type="submit" disabled={asking || !question.trim()}>{asking ? 'Asking…' : 'Ask'}</button>
          </div>
        </form>
        {asking && <p className="ai-status" role="status">Checking the match data…</p>}
        {askError && <p className="ai-error" role="alert">{askError}</p>}
        {answer && (
          <div className="ai-answer" aria-live="polite">
            <span>ANSWER</span>
            <p>{answer.answer}</p>
          </div>
        )}
        <p className="ai-disclaimer">Answers use current match data and may contain mistakes.</p>
      </section>

      <section className="data-card ai-summaries" aria-labelledby="innings-recap-heading">
        <div className="ai-heading">
          <div>
            <p className="ai-eyebrow">THE STORY SO FAR</p>
            <h2 id="innings-recap-heading">Innings recaps</h2>
          </div>
        </div>
        {loadingSummaries && !summaries.length && <p className="ai-status" role="status">Loading recaps…</p>}
        {summaryError && (
          <div className="ai-summary-error" role="alert">
            <p>{summaryError}</p>
            <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button>
          </div>
        )}
        {!loadingSummaries && !summaryError && !summaries.length && (
          <p className="ai-empty">Recaps and highlights appear here when an innings ends.</p>
        )}
        {summaries.map((summary) => (
          <article className="ai-recap" key={`${summary.cycle}-${summary.innings}`}>
            <h3>Innings {summary.innings}</h3>
            <p>{summary.summary}</p>
            <ul>{summary.highlights.map((highlight, index) => <li key={index}>{highlight}</li>)}</ul>
          </article>
        ))}
      </section>
    </div>
  );
}
