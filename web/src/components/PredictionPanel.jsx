import { useEffect, useState } from 'react';
import { getLeaderboard, getMyPredictions, submitPrediction } from '../lib/matches.js';

const BUCKETS = ['0-5', '6-10', '11+'];
const bucketLabel = (bucket) => bucket.replace('-', '–');

const isSameOver = (prediction, cycle, open) => prediction.cycle === cycle
  && prediction.innings === open.innings
  && prediction.over === open.over;

function hasOverStarted(match, open) {
  if (!open || match.status === 'completed') return true;
  if (open.innings < match.currentInnings) return true;
  const balls = match.overBalls ?? match.recentBalls ?? [];
  if (balls.some((ball) => ball.innings === open.innings && ball.over === open.over)) return true;
  if (open.innings === match.currentInnings && match.score?.overs) {
    const [completedOvers = 0, ballsInOver = 0] = String(match.score.overs).split('.').map(Number);
    if (ballsInOver > 0 && open.over <= completedOvers + 1) return true;
    if (open.over <= completedOvers) return true;
  }
  return false;
}

function resultText({ status, pointsAwarded, actualRuns }) {
  if (status === 'pending') return 'Pending';
  if (status === 'void') return 'No result';
  const verdict = pointsAwarded === 10 ? 'Exact' : pointsAwarded === 3 ? 'Close' : 'Missed';
  return `${actualRuns} runs · ${pointsAwarded ? '+' : ''}${pointsAwarded} ${verdict}`;
}

function PredictionCard({ match, prediction, isBusy, message, onPick }) {
  const open = match.openOver;
  if (!open) {
    return (
      <section className="data-card prediction-card">
        <div className="section-title"><h3>Predict an over</h3><span>Closed</span></div>
        <p className="empty-feed">Predictions reopen when the next match starts.</p>
      </section>
    );
  }

  const isLocked = hasOverStarted(match, open);
  const battingTeam = open.innings === match.currentInnings ? match.battingTeam : match.bowlingTeam;
  return (
    <section className="data-card prediction-card">
      <div className="section-title">
        <h3>Over {open.over}: how many runs?</h3>
        <span>{battingTeam.shortName} · Innings {open.innings}</span>
      </div>
      <div className="bucket-options">
        {BUCKETS.map((bucket) => (
          <button
            key={bucket}
            type="button"
            aria-pressed={prediction?.bucket === bucket}
            disabled={isBusy || Boolean(prediction) || isLocked}
            onClick={() => onPick(open, bucket)}
          >
            <strong>{bucketLabel(bucket)}</strong>
            <span>runs</span>
          </button>
        ))}
      </div>
      <p className="prediction-note" aria-live="polite">
        {message || (prediction
          ? `Locked in: ${bucketLabel(prediction.bucket)} runs. Scored when the over ends.`
          : isLocked
            ? 'Predictions for this over are locked while it is being played.'
            : 'Exact range 10 pts · next range 3 pts · locks at the first ball.')}
      </p>
    </section>
  );
}

function PredictionHistory({ predictions }) {
  return (
    <section className="data-card">
      <div className="section-title"><h3>Your picks</h3><span>Latest 8</span></div>
      {predictions.length ? (
        <ul className="prediction-list">
          {predictions.slice(0, 8).map((prediction) => (
            <li key={prediction.id}>
              <span>
                <strong>Over {prediction.over}</strong>
                <small>Innings {prediction.innings}</small>
              </span>
              <span>{bucketLabel(prediction.bucket)}</span>
              <span className={prediction.pointsAwarded ? 'points-won' : ''}>{resultText(prediction)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="empty-feed">No picks yet. Call the next over to get on the board.</p>}
    </section>
  );
}

function Leaderboard({ leaderboard, standing }) {
  const isListed = leaderboard.some((fan) => fan.userId === standing?.userId);
  const rows = standing && !isListed ? [...leaderboard, standing] : leaderboard;
  return (
    <section className="data-card">
      <div className="section-title">
        <h3>Leaderboard</h3>
        <span>{standing ? `You are #${standing.rank}` : 'This match'}</span>
      </div>
      {rows.length ? (
        <div className="table-scroll">
          <table className="leaderboard-table">
            <thead><tr><th>FAN</th><th>EXACT</th><th>CLOSE</th><th>PTS</th></tr></thead>
            <tbody>
              {rows.map((fan) => (
                <tr key={fan.userId} className={fan.userId === standing?.userId ? 'is-you' : ''}>
                  <td>{fan.rank}. {fan.name}{fan.userId === standing?.userId ? ' (you)' : ''}</td>
                  <td>{fan.exact}</td><td>{fan.adjacent}</td><td>{fan.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="empty-feed">Points appear after the first predicted over ends.</p>}
    </section>
  );
}

/** @param {{ match: object, resultsVersion: number }} props @returns {JSX.Element} */
export function PredictionPanel({ match, resultsVersion }) {
  const [predictions, setPredictions] = useState([]);
  const [standing, setStanding] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submissions, setSubmissions] = useState(0);
  const { id: matchId, cycle, openOver } = match;
  const openKey = openOver ? `${openOver.innings}:${openOver.over}` : 'closed';

  useEffect(() => setMessage(''), [matchId, cycle, openKey]);

  // The open over changing also refetches, which recovers results missed while disconnected.
  useEffect(() => {
    let active = true;
    Promise.all([getMyPredictions(matchId), getLeaderboard(matchId)])
      .then(([mine, nextLeaderboard]) => {
        if (!active) return;
        setPredictions(mine.predictions);
        setStanding(mine.standing);
        setLeaderboard(nextLeaderboard);
        setError('');
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      });
    return () => { active = false; };
  }, [matchId, cycle, openKey, resultsVersion, submissions]);

  async function pick(open, bucket) {
    setIsBusy(true);
    setMessage('');
    try {
      await submitPrediction(matchId, { ...open, bucket, cycle });
    } catch (submitError) {
      setMessage(submitError.message);
    } finally {
      setSubmissions((count) => count + 1);
      setIsBusy(false);
    }
  }

  const current = openOver
    ? predictions.find((prediction) => isSameOver(prediction, cycle, openOver))
    : undefined;

  return (
    <div className="prediction-panel">
      {error && <div className="match-error" role="alert">{error}</div>}
      <PredictionCard match={match} prediction={current} isBusy={isBusy} message={message} onPick={pick} />
      <PredictionHistory predictions={predictions} />
      <Leaderboard leaderboard={leaderboard} standing={standing} />
    </div>
  );
}
