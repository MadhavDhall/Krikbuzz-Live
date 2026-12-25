import { useEffect, useRef, useState } from 'react';
import { describeBall } from '../lib/balls.js';
import { getMatch, getMatches, openMatchStream } from '../lib/matches.js';
import { useMatchChat } from '../lib/useMatchChat.js';
import { BrandMark } from './BrandMark.jsx';
import { ChatWidget } from './ChatWidget.jsx';
import { PredictionPanel } from './PredictionPanel.jsx';
import { MatchAI } from './MatchAI.jsx';

function MatchHeader({ match, onChange, matches }) {
  return (
    <div className="match-heading">
      <div>
        <h1>{match.title}</h1>
        <p className="match-venue">{match.venue}</p>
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

function ConnectionPill({ connection }) {
  const status = connection.status;
  const label = status === 'live'
    ? `Live${connection.viewers ? ` · ${connection.viewers} watching` : ''}`
    : status === 'catching-up'
      ? `Catching up +${connection.count || 0}`
      : status === 'reconnecting'
        ? 'Reconnecting'
        : 'Connecting';
  return (
    <span className={`connection-pill is-${status}`} role="status" aria-live="polite">
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

function OverStrip({ balls, openOver }) {
  const overs = new Map();
  for (const ball of balls ?? []) {
    const key = `${ball.innings}:${ball.over}`;
    if (!overs.has(key)) overs.set(key, { innings: ball.innings, over: ball.over, runs: 0, balls: [] });
    const item = overs.get(key);
    item.runs += Number(ball.runsOffBat ?? 0) + Number(ball.extras?.total ?? 0);
    item.balls.push(ball);
  }
  const rows = [...overs.values()].sort((a, b) => a.over - b.over).slice(-6);
  if (!rows.length) return <section className="over-strip" aria-label="Over-by-over runs"><span>OVERS</span><p>No deliveries yet</p></section>;
  return (
    <section className="over-strip" aria-label="Over-by-over runs">
      <span>OVERS</span>
      <div>
        {rows.map((row) => (
          <div
            key={`${row.innings}-${row.over}`}
            className={openOver?.innings === row.innings && openOver?.over === row.over ? 'is-open' : ''}
          >
            <strong>{row.runs}</strong>
            <small>{row.over}</small>
            <i aria-hidden="true">
              {row.balls.slice(-6).map((ball) => <b key={ball.seq} className={describeBall(ball).tone}>{describeBall(ball).label}</b>)}
            </i>
          </div>
        ))}
      </div>
    </section>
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

function ScoreSummary({ match, connection }) {
  const score = match.score;
  return (
    <section className="score-panel" aria-label="Current match score">
      <div className="score-panel-top">
        <span className={`status-pill${match.status === 'live' ? ' status-live' : ''}`}>
          {match.status === 'live' && <i />}
          {match.status.toUpperCase()}
        </span>
        <ConnectionPill connection={connection} />
        <span>INNINGS {match.currentInnings}</span>
      </div>
      <div className="score-live-regions" aria-live="polite" aria-atomic="true">
        {match.battingTeam.shortName} {score.runs} for {score.wickets} in {score.overs} overs
      </div>
      {score.wickets > 0 && <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {match.battingTeam.shortName} has lost {score.wickets} wicket{score.wickets === 1 ? '' : 's'}
      </div>}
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

function BallFeed({ balls, squads, onViewAll }) {
  const surnames = new Map(squads.map(({ player }) => [player.id, player.name.split(' ').at(-1)]));
  return (
    <section className="data-card ball-feed">
      <div className="section-title">
        <h3>Live commentary</h3>
        {onViewAll
          ? <button className="commentary-view-all" type="button" onClick={onViewAll}>View all</button>
          : <span>Ball-by-ball updates</span>}
      </div>
      {balls.length ? (
        <ol>
          {balls.map((ball) => {
            const { label, tone } = describeBall(ball);
            return (
              <li key={`${ball.cycle}-${ball.seq}`}>
                <span className="ball-number">{ball.over}.{ball.ballInOver}</span>
                <span>
                  <small>{surnames.get(ball.bowlerId)} to {surnames.get(ball.strikerId)}</small>
                  {ball.commentary}
                </span>
                <strong className={`ball-chip ${tone}`}>{label}</strong>
              </li>
            );
          })}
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

function ProfileMenu({ user, onSignOut }) {
  const menuRef = useRef(null);

  useEffect(() => {
    function dismiss(event) {
      if (event.type === 'keydown' && event.key === 'Escape' && menuRef.current?.open) {
        menuRef.current.open = false;
        menuRef.current.querySelector('summary')?.focus();
      } else if (event.type === 'pointerdown' && menuRef.current && !menuRef.current.contains(event.target)) {
        menuRef.current.open = false;
      }
    }

    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, []);

  return (
    <details className="profile-menu" ref={menuRef}>
      <summary aria-label="Profile">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
      </summary>
      <div className="profile-popover">
        <strong>{user.name}</strong>
        <span>{user.email}</span>
        <button type="button" onClick={onSignOut}>Log out</button>
      </div>
    </details>
  );
}

/** @param {{ user: object, onSignOut: () => void }} props @returns {JSX.Element} */
export function Dashboard({ user, onSignOut }) {
  const [matches, setMatches] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [match, setMatch] = useState(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [view, setView] = useState('live');
  const [resultsVersion, setResultsVersion] = useState(0);
  const [summariesVersion, setSummariesVersion] = useState(0);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [connection, setConnection] = useState({ status: 'connecting', count: 0, viewers: 0 });
  const [retryVersion, setRetryVersion] = useState(0);
  const commentarySettingsVersion = useRef(0);
  const activeMatch = match?.id === selectedId ? match : null;
  const chat = useMatchChat(selectedId, activeMatch?.cycle ?? null);
  const { add: addChat, reload: reloadChat } = chat;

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
    let stream;
    let latestCycle = 0;
    const commentaryUpdates = new Map();

    async function updateMatch() {
      const settingsVersion = commentarySettingsVersion.current;
      try {
        const nextMatch = await getMatch(selectedId);
        if (!active || nextMatch.cycle < latestCycle) return null;
        latestCycle = nextMatch.cycle;
        setMatch((current) => ({
          ...nextMatch,
          aiCommentaryEnabled: settingsVersion !== commentarySettingsVersion.current
            && current?.id === nextMatch.id && current.cycle === nextMatch.cycle
            ? current.aiCommentaryEnabled : nextMatch.aiCommentaryEnabled,
          recentBalls: nextMatch.recentBalls?.map((ball) => commentaryUpdates.has(ball.seq)
            ? { ...ball, commentary: commentaryUpdates.get(ball.seq) }
            : ball),
        }));
        setError('');
        return nextMatch;
      } catch (loadError) {
        if (active) setError(loadError.message);
        return null;
      } finally {
        if (active) setIsLoading(false);
      }
    }

    async function refreshMatch() {
      const nextMatch = await updateMatch();
      if (active && nextMatch) {
        const initialSince = nextMatch.recentBalls?.reduce(
          (highest, ball) => Math.max(highest, Number(ball.seq) || 0),
          0,
        ) ?? 0;
        stream = openMatchStream(selectedId, (event) => {
          if (event.type === 'connection' && active) {
            setConnection((current) => ({
              status: event.status,
              count: event.count ?? (event.status === 'catching-up' ? current.count : 0),
              viewers: event.viewers ?? current.viewers,
            }));
          }
          if (event.type === 'leaderboard' && active) setResultsVersion((version) => version + 1);
          if (event.type === 'subscribed' && active) {
            void updateMatch();
            void reloadChat(selectedId);
            setSummariesVersion((version) => version + 1);
          }
          if (event.type === 'chat' && active) addChat(selectedId, [event.message]);
          if (event.type === 'commentary_settings' && active && event.cycle === latestCycle) {
            commentarySettingsVersion.current += 1;
            setMatch((current) => current?.id === selectedId && current.cycle === event.cycle
              ? { ...current, aiCommentaryEnabled: event.enabled } : current);
          }
          if (event.type === 'commentary' && active && Number.isSafeInteger(event.seq) && typeof event.commentary === 'string') {
            commentaryUpdates.set(event.seq, event.commentary);
            if (commentaryUpdates.size > 100) commentaryUpdates.delete(commentaryUpdates.keys().next().value);
            setMatch((current) => current?.id === selectedId ? {
              ...current,
              recentBalls: current.recentBalls?.map((ball) => ball.seq === event.seq
                ? { ...ball, commentary: event.commentary }
                : ball),
            } : current);
          }
          if (event.type === 'innings_summary' && active && event.cycle === latestCycle) {
            setSummariesVersion((version) => version + 1);
          }
          if (event.type === 'match_reset' && active && event.cycle > latestCycle) {
            latestCycle = event.cycle;
            commentaryUpdates.clear();
            stream?.resetCursor(0);
            setMatch(null);
            setIsLoading(true);
          }
          if (active && (event.type === 'ball' || event.type === 'match_reset')) void updateMatch();
        }, initialSince);
      }
    }

    setIsLoading(true);
    void refreshMatch();
    return () => {
      active = false;
      stream?.close();
    };
  }, [selectedId, addChat, reloadChat, retryVersion]);

  const currentInnings = activeMatch?.innings?.[activeMatch.currentInnings - 1];

  return (
    <main className="dashboard match-dashboard">
      <header className="topbar">
        <BrandMark />
        <div className="top-actions">
          {user.isAdmin && <a className="admin-portal-link" href="/admin">Admin portal</a>}
          <ProfileMenu user={user} onSignOut={onSignOut} />
        </div>
      </header>
      <div className="match-content">
        {error && (
          <div className="match-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => {
              setError('');
              setIsLoading(true);
              setRetryVersion((version) => version + 1);
            }}>Retry</button>
          </div>
        )}
        {activeMatch && (
          <>
            <MatchHeader match={activeMatch} matches={matches} onChange={setSelectedId} />
            <ScoreSummary match={activeMatch} connection={connection} />
            <OverStrip balls={activeMatch.recentBalls ?? []} openOver={activeMatch.openOver} />
            <nav className="view-switch" aria-label="Match centre view">
              <button type="button" aria-pressed={view === 'live'} onClick={() => setView('live')}>Live</button>
              <button type="button" aria-pressed={view === 'predict'} onClick={() => setView('predict')}>Predict &amp; ranks</button>
              <button type="button" aria-pressed={view === 'ai'} onClick={() => setView('ai')}>Match AI</button>
            </nav>
            {view === 'predict' ? (
              <PredictionPanel key={`${activeMatch.id}:${activeMatch.cycle}`} match={activeMatch} resultsVersion={resultsVersion} />
            ) : view === 'ai' ? (
              <>
                <BallFeed balls={(activeMatch.recentBalls ?? []).slice(0, 3)} squads={activeMatch.squads} onViewAll={() => setView('live')} />
                <MatchAI
                  key={`${activeMatch.id}:${activeMatch.cycle}`}
                  match={activeMatch}
                  summariesVersion={summariesVersion}
                  onCommentaryChange={({ cycle, enabled }) => {
                    commentarySettingsVersion.current += 1;
                    setMatch((current) => (
                      current?.id === activeMatch.id && current.cycle === cycle
                        ? { ...current, aiCommentaryEnabled: enabled } : current
                    ));
                  }}
                />
              </>
            ) : (
              <>
                <BallFeed balls={activeMatch.recentBalls ?? []} squads={activeMatch.squads} />
                <InningsSummary innings={activeMatch.innings} currentInnings={activeMatch.currentInnings} />
                <div className="scorecards">
                  {currentInnings && <BattingCard score={currentInnings.score} />}
                  {currentInnings && <BowlingCard score={currentInnings.score} />}
                </div>
              </>
            )}
          </>
        )}
        {!activeMatch && !isLoading && !error && (
          <section className="empty-match"><h2>No matches are available yet.</h2><p>The match centre will appear here as soon as a match is scheduled.</p></section>
        )}
        {isLoading && !activeMatch && (
          <div className="match-skeleton" role="status" aria-label="Loading match centre">
            <div className="skeleton-heading" />
            <div className="skeleton-score" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        )}
      </div>
      {activeMatch && (
        <ChatWidget
          key={`${activeMatch.id}:${activeMatch.cycle}`}
          match={activeMatch}
          chat={chat}
          isOpen={isChatOpen}
          onOpenChange={setIsChatOpen}
        />
      )}
    </main>
  );
}
