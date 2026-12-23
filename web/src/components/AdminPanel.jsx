import { useEffect, useState } from 'react';
import { getAdminRuntime, pauseMatch, simulateOneDelivery, startMatch } from '../lib/admin.js';
import { getMatch } from '../lib/matches.js';
import { BrandMark } from './BrandMark.jsx';

const MATCH_ID = 'demo';
const MANUAL_DELIVERIES = [
  { label: 'Random ball', delivery: {} },
  { label: 'Dot ball', delivery: { runsOffBat: 0 } },
  { label: 'Four', delivery: { runsOffBat: 4 } },
  { label: 'Six', delivery: { runsOffBat: 6 } },
  { label: 'Wicket', delivery: { wicketType: 'caught' } },
  { label: 'Wide', delivery: { extraType: 'wide' } },
  { label: 'No-ball', delivery: { extraType: 'no_ball' } },
];

function MatchStatus({ match }) {
  const score = match.score;
  return (
    <section className="admin-match-status">
      <div className="admin-status-heading">
        <div>
          <p className="eyebrow">CURRENT MATCH</p>
          <h2>{match.title}</h2>
          <p>{match.venue}</p>
        </div>
        <span className={`status-pill status-${match.status}`}>
          {match.status === 'live' && <i />}
          {match.status.toUpperCase()}
        </span>
      </div>
      <div className="admin-score">
        <div>
          <span>{match.battingTeam.shortName} · INNINGS {match.currentInnings}</span>
          <strong>{score.runs}/{score.wickets}</strong>
          <small>{score.overs} overs · RR {score.runRate.toFixed(2)}</small>
        </div>
        <div className="admin-score-meta">
          <span>CYCLE <strong>{match.cycle}</strong></span>
          <span>LAST DELIVERY <strong>#{match.lastSeq}</strong></span>
          {match.targetRuns && <span>TARGET <strong>{match.targetRuns}</strong></span>}
        </div>
      </div>
      {match.resultText && <p className="admin-result">{match.resultText}</p>}
      <p className="admin-latest-ball">
        Latest: {match.recentBalls?.[0]?.commentary ?? 'No deliveries recorded yet.'}
      </p>
    </section>
  );
}

function SimulatorStatus({ runtime, matchStatus }) {
  const running = runtime.enabled && matchStatus === 'live';
  return (
    <section className="admin-runtime">
      <span className={`runtime-indicator${running ? ' is-running' : ''}`} />
      <div>
        <strong>{runtime.enabled ? 'Automatic simulator enabled' : 'Manual match control'}</strong>
        <p>
          {runtime.enabled
            ? `When live, the demo advances every ${runtime.intervalMs} ms on this API instance.`
            : 'The match advances only when an admin starts it and records a delivery.'}
        </p>
      </div>
    </section>
  );
}

/** @param {{ user: object, onSignOut: () => void }} props @returns {JSX.Element} */
export function AdminPanel({ user, onSignOut }) {
  const [match, setMatch] = useState(null);
  const [runtime, setRuntime] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    let active = true;
    let timer;
    async function refresh() {
      try {
        const [nextMatch, nextRuntime] = await Promise.all([getMatch(MATCH_ID), getAdminRuntime()]);
        if (active) {
          setMatch(nextMatch);
          setRuntime(nextRuntime.simulator);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) {
          setIsLoading(false);
          timer = setTimeout(refresh, 2500);
        }
      }
    }

    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  async function runAction(action, successMessage) {
    setIsBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await action();
      setNotice(result.changed === false ? 'The match was already in that state.' : successMessage(result));
      setMatch(await getMatch(MATCH_ID));
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setIsBusy(false);
    }
  }

  const canStart = match && ['scheduled', 'paused'].includes(match.status);
  const canPause = match?.status === 'live';
  const canManuallyAdvance = match && ['live', 'paused'].includes(match.status)
    && (!runtime?.enabled || match.status === 'paused');

  return (
    <main className="admin-page">
      <header className="topbar">
        <BrandMark />
        <nav className="admin-nav" aria-label="Admin navigation">
          <a href="/">Live centre</a>
          <span>{user.name} · Admin</span>
          <button className="signout" onClick={onSignOut} type="button">Sign out</button>
        </nav>
      </header>

      <div className="admin-content">
        <div className="admin-page-heading">
          <p className="eyebrow">KRIKBUZZ LIVE · ADMIN</p>
          <h1>Match operations</h1>
          <p>Start, pause, and monitor the demo match from one place.</p>
        </div>

        {error && <div className="match-error" role="alert">{error}</div>}
        {notice && <div className="admin-notice" role="status">{notice}</div>}
        {match && runtime && (
          <>
            <MatchStatus match={match} />
            <SimulatorStatus runtime={runtime} matchStatus={match.status} />

            <section className="admin-controls">
              <div className="section-title"><h2>Match controls</h2><span>Admin actions</span></div>
              <div className="admin-control-row">
                {canStart && (
                  <button className="admin-primary" disabled={isBusy} onClick={() => runAction(
                    () => startMatch(MATCH_ID),
                    () => 'Match started.',
                  )} type="button">
                    Start match
                  </button>
                )}
                {canPause && (
                  <button className="admin-secondary" disabled={isBusy} onClick={() => runAction(
                    () => pauseMatch(MATCH_ID),
                    () => 'Match paused.',
                  )} type="button">
                    Pause match
                  </button>
                )}
                {match.status === 'completed' && <span className="admin-completed">This match is complete.</span>}
              </div>
              {canManuallyAdvance && (
                <div className="manual-deliveries">
                  <h3>Manual delivery</h3>
                  <p>Choose an outcome to append one delivery. The scorecard and feed refresh immediately.</p>
                  <div className="delivery-actions">
                    {MANUAL_DELIVERIES.map(({ label, delivery }) => (
                      <button
                        key={label}
                        disabled={isBusy}
                        onClick={() => runAction(
                          () => simulateOneDelivery(MATCH_ID, delivery),
                          (result) => `Recorded delivery #${result.ball.seq}: ${result.ball.commentary}`,
                        )}
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {runtime.enabled && match.status === 'live' && (
                <p className="admin-help">Manual delivery controls are hidden while automatic simulation is live. Pause first to step through a delivery.</p>
              )}
              {match.status === 'scheduled' && (
                <p className="admin-help">Starting the match enables automatic scoring when the simulator is enabled.</p>
              )}
            </section>
          </>
        )}
        {isLoading && !match && <p className="match-loading">Loading admin status…</p>}
        {!isLoading && !match && !error && <p className="match-loading">Demo match not found. Run the database seed.</p>}
      </div>
    </main>
  );
}
