import { useEffect, useState } from 'react';
import { getMatch, getMatches } from '../lib/matches.js';
import { BrandMark } from './BrandMark.jsx';

function MatchHeader({ match, onChange, matches }) {
  return (
    <div className="match-heading">
      <div>
        <p className="eyebrow">LIVE MATCH CENTRE</p>
        <h2>{match.title}</h2>
        <p className="match-venue">{match.venue} · {match.formatOvers}-over match</p>
      </div>
      {matches.length > 1 && (
        <label className="match-picker">
          <span>SELECT MATCH</span>
          <select value={match.id} onChange={(event) => onChange(event.target.value)}>
            {matches.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

function TeamScore({ team, score, isBatting }) {
  return (
    <div className={`team-score${isBatting ? ' is-batting' : ''}`}>
      <span>{team.shortName}</span>
      <strong>{score.runs}/{score.wickets}</strong>
      <small>{score.overs} overs</small>
    </div>
  );
}

function ScoreSummary({ match }) {
  const score = match.score;
  return (
    <section className="score-panel" aria-label="Current match score">
      <div className="score-panel-top">
        <span className={`status-pill${match.status === 'live' ? ' status-live' : ''}`}>
          {match.status === 'live' && <i />}
          {match.status.toUpperCase()}
        </span>
        <span>INNINGS {match.currentInnings}</span>
      </div>
      <div className="team-scores">
        <TeamScore team={match.teamA} score={match.innings[0].score} isBatting={match.currentInnings === 1} />
        <span className="versus">VS</span>
        <TeamScore team={match.teamB} score={match.innings[1].score} isBatting={match.currentInnings === 2} />
      </div>
      <div className="score-detail">
        <div><span>NOW BATTING</span><strong>{match.battingTeam.name}</strong></div>
        <div><span>RUN RATE</span><strong>{score.runRate.toFixed(2)}</strong></div>
        {score.requiredRunRate !== null && (
          <div><span>REQUIRED</span><strong>{score.requiredRunRate.toFixed(2)}</strong></div>
        )}
        {match.targetRuns && <div><span>TARGET</span><strong>{match.targetRuns}</strong></div>}
      </div>
      {match.resultText && <p className="match-result">{match.winnerTeam?.name ? `${match.winnerTeam.name} won` : 'Match tied'} · {match.resultText}</p>}
    </section>
  );
}

function BattingCard({ score }) {
  const activeBatters = score.batters.filter((batter) => batter.status !== 'did_not_bat');
  const yetToBat = score.batters.filter((batter) => batter.status === 'did_not_bat').length;
  return (
    <section className="data-card">
      <div className="section-title"><h3>Batting</h3><span>{score.overs} ov · {score.runs}/{score.wickets}</span></div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>BATTER</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
          <tbody>
            {activeBatters.map((batter) => (
              <tr key={batter.playerId}>
                <td>{batter.name ?? batter.playerId}{batter.status === 'batting' ? ' *' : ''}</td>
                <td>{batter.runs}</td><td>{batter.balls}</td><td>{batter.fours}</td><td>{batter.sixes}</td><td>{batter.strikeRate.toFixed(1)}</td>
              </tr>
            ))}
            {!activeBatters.length && <tr><td colSpan="6">No deliveries yet</td></tr>}
          </tbody>
        </table>
      </div>
      {yetToBat > 0 && <p className="table-note">{yetToBat} yet to bat</p>}
      <p className="partnership">
        Partnership <strong>{score.current.runs} ({score.current.balls})</strong>
      </p>
    </section>
  );
}

function BowlingCard({ score }) {
  return (
    <section className="data-card">
      <div className="section-title"><h3>Bowling</h3><span>Current innings</span></div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>BOWLER</th><th>O</th><th>M</th><th>R</th><th>W</th><th>ECON</th></tr></thead>
          <tbody>
            {score.bowlers.map((bowler) => (
              <tr key={bowler.playerId}>
                <td>{bowler.name ?? bowler.playerId}</td><td>{bowler.overs}</td><td>{bowler.maidens}</td>
                <td>{bowler.runs}</td><td>{bowler.wickets}</td><td>{bowler.economy.toFixed(2)}</td>
              </tr>
            ))}
            {!score.bowlers.length && <tr><td colSpan="6">No deliveries yet</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BallFeed({ balls }) {
  return (
    <section className="data-card ball-feed">
      <div className="section-title"><h3>Ball-by-ball</h3><span>Latest deliveries</span></div>
      {balls.length ? (
        <ol>
          {balls.map((ball) => (
            <li key={`${ball.cycle}-${ball.seq}`}>
              <span className="ball-number">{ball.over}.{ball.ballInOver}</span>
              <span>{ball.commentary ?? 'Delivery recorded.'}</span>
              <strong>{ball.runsOffBat + ball.extras}</strong>
            </li>
          ))}
        </ol>
      ) : <p className="empty-feed">The first delivery is coming up.</p>}
    </section>
  );
}

function InningsSummary({ innings, currentInnings }) {
  if (currentInnings === 1) return null;
  const firstInnings = innings[0];
  return (
    <section className="innings-summary">
      <span>FIRST INNINGS</span>
      <strong>{firstInnings.team.shortName} {firstInnings.score.runs}/{firstInnings.score.wickets}</strong>
      <small>{firstInnings.score.overs} overs</small>
    </section>
  );
}

function AccountStrip({ user }) {
  return (
    <footer className="account-strip">
      <div><span>ACCOUNT</span><strong>{user.name}</strong></div>
      <div><span>EMAIL</span><strong>{user.email}</strong></div>
    </footer>
  );
}

/** @param {{ user: object, onSignOut: () => void }} props @returns {JSX.Element} */
export function Dashboard({ user, onSignOut }) {
  const [matches, setMatches] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [match, setMatch] = useState(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function refreshMatches() {
      try {
        const nextMatches = await getMatches();
        if (!active) return;
        setMatches(nextMatches);
        setSelectedId((current) => {
          if (current && nextMatches.some((item) => item.id === current)) return current;
          return nextMatches.find((item) => item.id === 'demo')?.id ?? nextMatches[0]?.id ?? '';
        });
        setError('');
      } catch (loadError) {
        if (active) setError(loadError.message);
      }
    }

    void refreshMatches();
    const timer = setInterval(refreshMatches, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setIsLoading(false);
      return undefined;
    }
    let active = true;
    let timer;

    async function refreshMatch() {
      try {
        const nextMatch = await getMatch(selectedId);
        if (active) {
          setMatch(nextMatch);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) {
          setIsLoading(false);
          timer = setTimeout(refreshMatch, 2500);
        }
      }
    }

    setIsLoading(true);
    void refreshMatch();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selectedId]);

  const firstName = user.name.split(' ')[0];
  const activeMatch = match?.id === selectedId ? match : null;
  const currentInnings = activeMatch?.innings?.[activeMatch.currentInnings - 1];

  return (
    <main className="dashboard match-dashboard">
      <header className="topbar">
        <BrandMark />
        <div className="top-actions">
          <span className="role-badge">{user.isAdmin ? 'Admin' : 'Fan centre'}</span>
          {user.isAdmin && <a className="admin-portal-link" href="/admin">Admin portal</a>}
          <button className="signout" onClick={onSignOut} type="button">Sign out</button>
        </div>
      </header>
      <div className="match-content">
        <section className="welcome match-welcome">
          <div>
            <p className="eyebrow">YOUR LIVE CENTRE</p>
            <h1>Welcome back, {firstName}.</h1>
            <p>Every delivery, the full scorecard, all in one place.</p>
          </div>
          <span className="refresh-indicator"><i /> SCORE UPDATES AUTOMATICALLY</span>
        </section>

        {error && <div className="match-error" role="alert">{error}</div>}
        {activeMatch && (
          <>
            <MatchHeader match={activeMatch} matches={matches} onChange={setSelectedId} />
            <ScoreSummary match={activeMatch} />
            <InningsSummary innings={activeMatch.innings} currentInnings={activeMatch.currentInnings} />
            <div className="match-grid">
              <div className="scorecards">
                {currentInnings && <BattingCard score={currentInnings.score} />}
                {currentInnings && <BowlingCard score={currentInnings.score} />}
              </div>
              <BallFeed balls={activeMatch.recentBalls ?? []} />
            </div>
          </>
        )}
        {!activeMatch && !isLoading && !error && (
          <section className="empty-match"><h2>No matches are available yet.</h2><p>The match centre will appear here as soon as a match is scheduled.</p></section>
        )}
        {isLoading && !activeMatch && <p className="match-loading">Loading match centre…</p>}
        <AccountStrip user={user} />
      </div>
    </main>
  );
}
