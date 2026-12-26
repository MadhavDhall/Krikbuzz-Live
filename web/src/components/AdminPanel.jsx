import { useEffect, useState } from 'react';
import { createMatch, getAdminRuntime, getTeams, pauseMatch, simulateOneDelivery, startMatch } from '../lib/admin.js';
import { getMatch, getMatches } from '../lib/matches.js';
import { BrandMark } from './BrandMark.jsx';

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
        <strong>{runtime.enabled ? 'Simulator enabled on this API instance' : 'Simulator disabled on this API instance'}</strong>
        <p>
          {runtime.enabled
            ? `Live matches advance about every ${runtime.intervalMs} ms.`
            : 'Automatic scheduling requires the simulator on another API instance.'}
        </p>
      </div>
    </section>
  );
}

/** @param {{ user: object, onSignOut: () => void }} props @returns {JSX.Element} */
export function AdminPanel({ user, onSignOut }) {
  const [selectedId, setSelectedId] = useState('demo');
  const [matches, setMatches] = useState([]);
  const [teams, setTeams] = useState([]);
  const [form, setForm] = useState({ teamAId: '', teamBId: '', venue: '', scheduledAt: '' });
  const [match, setMatch] = useState(null);
  const [runtime, setRuntime] = useState(null);
  const [error, setError] = useState('');
  const [directoryError, setDirectoryError] = useState('');
  const [matchError, setMatchError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function refreshDirectory() {
      try {
        const [nextMatches, nextTeams] = await Promise.all([getMatches(), getTeams()]);
        if (active) {
          setMatches(nextMatches);
          setTeams(nextTeams);
          setDirectoryError('');
        }
      } catch (loadError) {
        if (active) setDirectoryError(loadError.message);
      }
    }
    void refreshDirectory();
    const timer = setInterval(refreshDirectory, 15000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    let active = true;
    let timer;
    async function refresh() {
      try {
        const [nextMatch, nextRuntime] = await Promise.all([getMatch(selectedId), getAdminRuntime()]);
        if (active) {
          setMatch(nextMatch);
          setRuntime(nextRuntime.simulator);
          setMatchError('');
        }
      } catch (loadError) {
        if (active) setMatchError(loadError.message);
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
  }, [selectedId]);

  async function runAction(action, successMessage) {
    setIsBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await action();
      setNotice(result.changed === false ? 'The match was already in that state.' : successMessage(result));
      setMatch(await getMatch(selectedId));
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setIsBusy(false);
    }
  }

  async function scheduleMatch(event) {
    event.preventDefault();
    setIsBusy(true);
    setError('');
    setNotice('');
    try {
      const start = new Date(form.scheduledAt);
      if (Number.isNaN(start.getTime())) throw new Error('Choose a valid local start time.');
      const created = await createMatch({ ...form, scheduledAt: start.toISOString() });
      setMatches(await getMatches());
      setSelectedId(created.id);
      setForm({ teamAId: '', teamBId: '', venue: '', scheduledAt: '' });
      setNotice(`Match ${created.id} scheduled.`);
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setIsBusy(false);
    }
  }

  const canStart = match && ['scheduled', 'paused'].includes(match.status);
  const canPause = match?.status === 'live';
  const canManuallyAdvance = match && ['live', 'paused'].includes(match.status)
    && (!match.replaySource || match.replaySource === 'legacy')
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
          <p>Schedule and manage matches using the existing teams.</p>
        </div>

        {error && <div className="match-error" role="alert">{error}</div>}
        {directoryError && <div className="match-error" role="alert">{directoryError}</div>}
        {matchError && <div className="match-error" role="alert">{matchError}</div>}
        {notice && <div className="admin-notice" role="status">{notice}</div>}
        <section className="admin-controls admin-create">
          <div className="section-title"><h2>Schedule a match</h2><span>Times are in your local timezone</span></div>
          <form onSubmit={scheduleMatch} className="admin-match-form">
            <label>Team A<select required value={form.teamAId} onChange={(event) => setForm({ ...form, teamAId: event.target.value })}>
              <option value="">Select a team</option>
              {teams.map((team) => <option key={team.id} value={team.id} disabled={team._count.players < 11}>{team.name}</option>)}
            </select></label>
            <label>Team B<select required value={form.teamBId} onChange={(event) => setForm({ ...form, teamBId: event.target.value })}>
              <option value="">Select a team</option>
              {teams.map((team) => <option key={team.id} value={team.id} disabled={team.id === form.teamAId || team._count.players < 11}>{team.name}</option>)}
            </select></label>
            <label>Venue<input required maxLength={120} value={form.venue} onChange={(event) => setForm({ ...form, venue: event.target.value })} /></label>
            <label>Start time<input required type="datetime-local" value={form.scheduledAt} onChange={(event) => setForm({ ...form, scheduledAt: event.target.value })} /></label>
            <button type="submit" className="admin-primary" disabled={isBusy}>Schedule match</button>
          </form>
        </section>
        <label className="admin-match-select">Manage match
          <select value={selectedId} onChange={(event) => { setMatch(null); setSelectedId(event.target.value); }}>
            {matches.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.id} · {item.status}</option>)}
          </select>
        </label>
        {match && runtime && (
          <>
            <MatchStatus match={match} />
            <SimulatorStatus runtime={runtime} matchStatus={match.status} />

            <section className="admin-controls">
              <div className="section-title"><h2>Match controls</h2><span>Admin actions</span></div>
              <div className="admin-control-row">
                {canStart && (
                  <button className="admin-primary" disabled={isBusy} onClick={() => runAction(
                    () => startMatch(selectedId),
                    () => 'Match started.',
                  )} type="button">
                    Start match
                  </button>
                )}
                {canPause && (
                  <button className="admin-secondary" disabled={isBusy} onClick={() => runAction(
                    () => pauseMatch(selectedId),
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
                          () => simulateOneDelivery(selectedId, delivery),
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
        {!isLoading && !match && !matchError && <p className="match-loading">Match not found.</p>}
      </div>
    </main>
  );
}
