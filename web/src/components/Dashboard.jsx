import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { describeBall } from '../lib/balls.js';
import { currentOverNumber, finishedOverNumber } from '../lib/overs.js';
import { getMatch, getMatches, getPushPublicKey, openMatchStream, subscribeToPush, unsubscribeFromPush } from '../lib/matches.js';
import { useMatchChat } from '../lib/useMatchChat.js';
import { BrandMark } from './BrandMark.jsx';
import { ChatWidget } from './ChatWidget.jsx';
import { PredictionPanel } from './PredictionPanel.jsx';
import { MatchAI } from './MatchAI.jsx';
import { PlayingXIModal } from './PlayingXIModal.jsx';
import { MatchDirectory } from './MatchDirectory.jsx';

function MatchHeader({ match }) {
  return (
    <div className="match-heading">
      <div>
        <p className="eyebrow">MATCH CENTRE</p>
        <h1>{match.title}</h1>
        <p className="match-venue">{match.venue} · Match ID: {match.id}</p>
      </div>
    </div>
  );
}

function ConnectionPill({ connection }) {
  const status = connection.status;
  if (status === 'live') return null;
  const label = status === 'catching-up'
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

function groupOvers(balls) {
  const overs = new Map();
  for (const ball of [...balls].sort((a, b) => a.seq - b.seq)) {
    const key = `${ball.innings}:${ball.over}`;
    if (!overs.has(key)) overs.set(key, { innings: ball.innings, over: ball.over, runs: 0, balls: [] });
    const item = overs.get(key);
    item.runs += Number(ball.runsOffBat ?? 0) + Number(ball.extras ?? 0);
    item.balls.push(ball);
  }
  return [...overs.values()].sort((a, b) => a.innings - b.innings || a.over - b.over);
}

function OverCard({ row, isOpen, showInnings = false, currentOver = null }) {
  const isCurrentOver = currentOver?.innings === row.innings && currentOver?.over === row.over;
  return (
    <article className={`modal-over-card${isOpen ? ' is-open' : ''}`}>
      <header>
        <strong>{showInnings ? `Inn ${row.innings} · ` : ''}Over {row.over}{isCurrentOver ? '*' : ''}</strong>
        <span>{row.runs} runs</span>
      </header>
      <div className="modal-over-balls">
        {row.balls.map((ball) => {
          const { label, tone } = describeBall(ball);
          return <span key={ball.seq} className={`ball-chip ${tone}`}>{label}</span>;
        })}
      </div>
    </article>
  );
}

function OverStrip({ balls, openOver, onSeeAll, currentOver = null }) {
  const containerRef = useRef(null);
  const [visibleCount, setVisibleCount] = useState(1);
  const rows = groupOvers(balls ?? []);
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setVisibleCount(Math.max(1, Math.floor((entry.contentRect.width + 8) / 198)));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  return (
    <section className="over-strip" aria-label="Over-by-over runs">
      <div className="over-strip-heading">
        <div><span className="eyebrow">BALL BY BALL</span><h2>Recent overs</h2></div>
        <button type="button" className="over-strip-all" onClick={onSeeAll}>
          View all <span aria-hidden="true">→</span>
        </button>
      </div>
      <div className="over-strip-cards" ref={containerRef}>
        {rows.length ? rows.slice(-visibleCount).map((row) => (
          <OverCard
            key={`${row.innings}-${row.over}`}
            row={row}
            isOpen={openOver?.innings === row.innings && openOver?.over === row.over}
            showInnings={row.innings !== rows[rows.length - 1].innings}
            currentOver={currentOver}
          />
        )) : <p>No deliveries yet</p>}
      </div>
    </section>
  );
}

function getCurrentOver(match, score) {
  if (match.status !== 'live') return null;
  const [completedOvers = 0, ballsInOver = 0] = String(score.overs).split('.').map(Number);
  const legalBalls = (completedOvers * 6) + ballsInOver;
  if (legalBalls >= Number(match.formatOvers ?? 20) * 6) return null;
  return { innings: match.currentInnings, over: currentOverNumber(score.overs) };
}

function TeamScore({ team, score, isBatting, currentOver, isInningsComplete, isLive }) {
  const hasPlayed = String(score.overs) !== '0.0' || Number(score.runs) !== 0 || Number(score.wickets) !== 0;
  return (
    <div className={`team-score${isBatting ? ' is-batting' : ''}`}>
      <span>{team.shortName}</span>
      <strong>{score.runs}/{score.wickets}</strong>
      {(isBatting && currentOver || hasPlayed) && (
        <small>{isBatting && currentOver
          ? `Over ${currentOver.over}*`
          : isInningsComplete
            ? `Over ${finishedOverNumber(score.overs)}`
            : isLive
              ? `Over ${currentOverNumber(score.overs)}*`
              : `Over 1`}</small>
      )}
    </div>
  );
}

function ScoreSummary({ match, connection }) {
  const score = match.score;
  const currentOver = getCurrentOver(match, score);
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
        <TeamScore
          team={match.teamA}
          score={match.innings[0].score}
          isBatting={match.currentInnings === 1}
          currentOver={match.currentInnings === 1 ? currentOver : null}
          isInningsComplete={match.status === 'completed' || match.currentInnings > 1}
          isLive={match.status === 'live'}
        />
        <span className="versus">VS</span>
        <TeamScore
          team={match.teamB}
          score={match.innings[1].score}
          isBatting={match.currentInnings === 2}
          currentOver={match.currentInnings === 2 ? currentOver : null}
          isInningsComplete={match.status === 'completed'}
          isLive={match.status === 'live'}
        />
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

function BattingCard({ score, onOpenPlayingXI }) {
  const activeBatters = score.batters.filter((batter) => batter.status !== 'did_not_bat');
  const yetToBat = score.batters.filter((batter) => batter.status === 'did_not_bat').length;
  return (
    <section className="data-card">
      <div className="section-title">
        <h3>Batting</h3>
        <div className="section-title-actions">
          <span>{score.overs} ov · {score.runs}/{score.wickets}</span>
          {onOpenPlayingXI && (
            <button type="button" className="squad-view-btn" onClick={onOpenPlayingXI}>
              Playing XI
            </button>
          )}
        </div>
      </div>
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

function BowlingCard({ score, onOpenPlayingXI }) {
  return (
    <section className="data-card">
      <div className="section-title">
        <h3>Bowling</h3>
        <div className="section-title-actions">
          <span>Current innings</span>
          {onOpenPlayingXI && (
            <button type="button" className="squad-view-btn" onClick={onOpenPlayingXI}>
              Playing XI
            </button>
          )}
        </div>
      </div>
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

function CommentaryList({ balls, squads }) {
  const surnames = new Map(squads.map(({ player }) => [player.id, player.name.split(' ').at(-1)]));
  return (
    <ol>
      {balls.map((ball) => {
        const { label, tone } = describeBall(ball);
        return (
          <li key={`${ball.cycle}-${ball.seq}`}>
            <span className="ball-number">{ball.over - 1}.{ball.ballInOver}</span>
            <span>
              <small>{surnames.get(ball.bowlerId) ?? 'Bowler'} to {surnames.get(ball.strikerId) ?? 'Batter'}</small>
              {ball.commentary}
            </span>
            <strong className={`ball-chip ${tone}`}>{label}</strong>
          </li>
        );
      })}
    </ol>
  );
}

function BallFeed({ balls, squads, onViewAll }) {
  return (
    <section className="data-card ball-feed">
      <div className="section-title">
        <h3>Live commentary</h3>
        {onViewAll
          ? <button className="commentary-view-all" type="button" onClick={onViewAll}>View all</button>
          : <span>Ball-by-ball updates</span>}
      </div>
      {balls.length ? (
        <CommentaryList balls={balls} squads={squads} />
      ) : <p className="empty-feed">The first delivery is coming up.</p>}
    </section>
  );
}

function MatchDetailsModal({ type, match, balls, onClose }) {
  const dialogRef = useRef(null);
  const [selectedInnings, setSelectedInnings] = useState(match.currentInnings);
  const [selectedType, setSelectedType] = useState(type);
  const inningsBalls = balls.filter((ball) => ball.innings === selectedInnings);
  const inningsOvers = groupOvers(inningsBalls);
  const inning = match.innings?.[selectedInnings - 1];
  const currentOver = getCurrentOver(match, match.score);

  useEffect(() => {
    const previousFocus = document.activeElement;
    dialogRef.current?.focus();
    function dismiss(event) {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') {
        const buttons = [...dialogRef.current.querySelectorAll('button:not(:disabled)')];
        if (event.shiftKey && (document.activeElement === buttons[0] || document.activeElement === dialogRef.current)) {
          event.preventDefault();
          buttons.at(-1)?.focus();
        } else if (!event.shiftKey && document.activeElement === buttons.at(-1)) {
          event.preventDefault();
          buttons[0]?.focus();
        }
      }
    }
    window.addEventListener('keydown', dismiss);
    return () => {
      window.removeEventListener('keydown', dismiss);
      previousFocus?.focus();
    };
  }, []);

  const isOvers = selectedType === 'overs';
  return (
    <div className="match-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="match-details-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="match-details-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <header className="match-modal-header">
          <div>
            <p className="eyebrow">{match.title}</p>
            <h2 id="match-details-title">Full match brief</h2>
            <p>Every over and delivery, all in one place.</p>
          </div>
          <button type="button" className="match-modal-close" aria-label="Close details" onClick={onClose}>×</button>
        </header>
        <div className="match-modal-controls">
          <div className="modal-selector" role="group" aria-label="Select innings">
            {Array.from({ length: match.currentInnings }, (_, index) => index + 1).map((innings) => (
              <button key={innings} type="button" aria-pressed={selectedInnings === innings} onClick={() => setSelectedInnings(innings)}>
                Innings {innings} <span>{match.innings?.[innings - 1]?.team?.shortName}</span>
              </button>
            ))}
          </div>
          <div className="modal-selector" role="group" aria-label="Select match detail">
            <button type="button" aria-pressed={isOvers} onClick={() => setSelectedType('overs')}>Overs</button>
            <button type="button" aria-pressed={!isOvers} onClick={() => setSelectedType('commentary')}>Commentary</button>
          </div>
        </div>
        <div className="match-modal-body">
          <section className="modal-innings">
            <div className="modal-innings-heading">
              <h3>{isOvers ? 'Over by over' : 'Ball-by-ball commentary'}</h3>
              {inning?.team && <span>{inning.team.shortName} {inning.score.runs}/{inning.score.wickets}</span>}
            </div>
            {isOvers && inningsOvers.length ? (
              <div className="modal-over-grid">
                {inningsOvers.map((row) => <OverCard key={`${row.innings}-${row.over}`} row={row} currentOver={currentOver} />)}
              </div>
            ) : !isOvers && inningsBalls.length ? (
              <div className="modal-commentary"><CommentaryList balls={[...inningsBalls].sort((a, b) => b.seq - a.seq)} squads={match.squads} /></div>
            ) : <p className="empty-feed">No deliveries have been recorded in this innings yet.</p>}
          </section>
        </div>
      </section>
    </div>
  );
}

function LatestDelivery({ ball, squads }) {
  if (!ball) return null;
  const bowler = squads.find(({ player }) => player.id === ball.bowlerId)?.player;
  const batter = squads.find(({ player }) => player.id === ball.strikerId)?.player;
  const { label, tone } = describeBall(ball);
  return (
    <section className="latest-delivery" aria-label="Latest ball commentary" aria-live="polite">
      <span className="ball-number">{ball.over - 1}.{ball.ballInOver}</span>
      <div>
        {(bowler || batter) && <small>{bowler?.name.split(' ').at(-1)} to {batter?.name.split(' ').at(-1)}</small>}
        <p>{ball.commentary}</p>
      </div>
      <strong className={`ball-chip ${tone}`}>{label}</strong>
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
      <small>Over {finishedOverNumber(firstInnings.score.overs)}</small>
    </section>
  );
}

function TabIcon({ tab }) {
  if (tab === 'live') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M7.05 7.05a7 7 0 0 0 0 9.9M16.95 7.05a7 7 0 0 1 0 9.9" />
      </svg>
    );
  }
  if (tab === 'predict') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a8 8 0 0 1-8 8H7l-4 2 1.5-4A8 8 0 1 1 21 12Z" />
    </svg>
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

function PushBell({ matchId }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    async function sync() {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (active) setEnabled(Boolean(subscription));
      } catch {
        if (active) setMessage('Push unavailable');
      }
    }
    void sync();
    return () => { active = false; };
  }, [matchId]);

  async function toggle() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !window.isSecureContext) {
      setMessage('HTTPS or supported browser required');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      if (!enabled) {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Notification permission was not granted');
      }
      const registration = await navigator.serviceWorker.ready;
      if (enabled) {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          await unsubscribeFromPush(subscription.endpoint);
          await subscription.unsubscribe();
        }
        setEnabled(false);
      } else {
        const { publicKey } = await getPushPublicKey();
        const base64 = publicKey.replaceAll('-', '+').replaceAll('_', '/');
        const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
        const raw = Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
        const existing = await registration.pushManager.getSubscription();
        const subscription = existing ?? await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: raw,
        });
        try {
          await subscribeToPush(subscription);
        } catch (error) {
          if (!existing) {
            try {
              if (!await subscription.unsubscribe()) console.warn('Could not remove the failed push subscription');
            } catch (cleanupError) {
              console.error('Could not remove the failed push subscription', cleanupError);
            }
          }
          throw error;
        }
        setEnabled(true);
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="push-control">
      <button type="button" className={enabled ? 'is-enabled' : ''} disabled={busy} onClick={toggle} aria-pressed={enabled} title={enabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
        <span>{enabled ? 'Alerts on' : 'Wicket alerts'}</span>
      </button>
      {message && <small role="status">{message}</small>}
    </div>
  );
}

/** @param {{ user: object, onSignOut: () => void }} props @returns {JSX.Element} */
export function Dashboard({ user, onSignOut }) {
  const { matchId: selectedId = '' } = useParams();
  const navigate = useNavigate();
  const [matches, setMatches] = useState([]);
  const [matchesLoading, setMatchesLoading] = useState(true);
  const [matchesError, setMatchesError] = useState('');
  const [match, setMatch] = useState(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [view, setView] = useState('live');
  const [resultsVersion, setResultsVersion] = useState(0);
  const [summariesVersion, setSummariesVersion] = useState(0);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [detailsModal, setDetailsModal] = useState(null);
  const [playingXIModal, setPlayingXIModal] = useState(null);
  const [connection, setConnection] = useState({ status: 'connecting', count: 0, viewers: 0 });
  const [retryVersion, setRetryVersion] = useState(0);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [isDesktop, setIsDesktop] = useState(false);
  const activeMatch = match?.id === selectedId ? match : null;
  const chat = useMatchChat(selectedId, activeMatch?.cycle ?? null);
  const { add: addChat, reload: reloadChat } = chat;

  useEffect(() => {
    function updateNetworkStatus() { setIsOffline(!navigator.onLine); }
    window.addEventListener('online', updateNetworkStatus);
    window.addEventListener('offline', updateNetworkStatus);
    return () => {
      window.removeEventListener('online', updateNetworkStatus);
      window.removeEventListener('offline', updateNetworkStatus);
    };
  }, []);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const desktop = window.matchMedia('(min-width: 1024px)');
    function syncDesktopView() {
      setIsDesktop(desktop.matches);
      if (desktop.matches && view === 'live') setView('predict');
    }
    syncDesktopView();
    desktop.addEventListener('change', syncDesktopView);
    return () => desktop.removeEventListener('change', syncDesktopView);
  }, [view]);

  useEffect(() => {
    let active = true;
    async function refreshMatches() {
      try {
        const nextMatches = await getMatches();
        if (!active) return;
        setMatches(nextMatches);
        setMatchesError('');
      } catch (loadError) {
        if (active) setMatchesError(loadError.message);
      } finally {
        if (active) setMatchesLoading(false);
      }
    }

    void refreshMatches();
    const timer = setInterval(refreshMatches, 15000);
    window.addEventListener('online', refreshMatches);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('online', refreshMatches);
    };
  }, [retryVersion]);

  useEffect(() => {
    if (!selectedId) {
      setIsLoading(false);
      return undefined;
    }
    let active = true;
    let stream;
    let startingStream = false;
    let onlineWhileStarting = false;
    let latestCycle = 0;
    let requestNumber = 0;
    let appliedRequest = 0;
    const commentaryUpdates = new Map();

    async function updateMatch() {
      const request = ++requestNumber;
      try {
        const nextMatch = await getMatch(selectedId);
        if (!active || nextMatch.cycle < latestCycle || request < appliedRequest) return null;
        appliedRequest = request;
        latestCycle = nextMatch.cycle;
        let resolvedMatch;
        setMatch((current) => {
          resolvedMatch = {
            ...nextMatch,
            recentBalls: nextMatch.recentBalls?.map((ball) => commentaryUpdates.has(ball.seq)
              ? { ...ball, commentary: commentaryUpdates.get(ball.seq) }
              : ball),
            overBalls: nextMatch.overBalls?.map((ball) => commentaryUpdates.has(ball.seq)
              ? { ...ball, commentary: commentaryUpdates.get(ball.seq) }
              : ball),
          };
          localStorage.setItem(`krikbuzz-score:${selectedId}`, JSON.stringify(resolvedMatch));
          return resolvedMatch;
        });
        setError('');
        return nextMatch;
      } catch (loadError) {
        if (active && request >= appliedRequest) {
          if (loadError.status === 404) {
            try {
              const availableMatches = await getMatches();
              if (!active) return null;
              const liveMatch = availableMatches.find((item) => item.status === 'live' && item.id !== selectedId);
              if (liveMatch) {
                navigate(`/matches/${encodeURIComponent(liveMatch.id)}`, { replace: true });
                return null;
              }
              setError('Match not found. No live matches are currently available.');
            } catch (matchError) {
              if (active) setError(matchError.message);
            }
            return null;
          }
          setError(loadError.message);
          try {
            const cached = localStorage.getItem(`krikbuzz-score:${selectedId}`);
            if (cached) setMatch((current) => current ?? JSON.parse(cached));
          } catch {
            // Keep the normal error state if no score snapshot is available.
          }
        }
        return null;
      } finally {
        if (active) setIsLoading(false);
      }
    }

    async function refreshMatch() {
      if (stream) return;
      if (startingStream) {
        onlineWhileStarting = true;
        return;
      }
      startingStream = true;
      const nextMatch = await updateMatch();
      if (active && nextMatch) {
        const initialSince = nextMatch.recentBalls?.reduce(
          (highest, ball) => Math.max(highest, Number(ball.seq) || 0),
          nextMatch.lastSeq ?? 0,
        ) ?? (nextMatch.lastSeq ?? 0);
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
            setResultsVersion((version) => version + 1);
          }
          if (event.type === 'chat' && active) addChat(selectedId, [event.message]);
          if (event.type === 'commentary' && active && Number.isSafeInteger(event.seq) && typeof event.commentary === 'string') {
            commentaryUpdates.set(event.seq, event.commentary);
            if (commentaryUpdates.size > 100) commentaryUpdates.delete(commentaryUpdates.keys().next().value);
            setMatch((current) => current?.id === selectedId ? {
              ...current,
              recentBalls: current.recentBalls?.map((ball) => ball.seq === event.seq
                ? { ...ball, commentary: event.commentary }
                : ball),
              overBalls: current.overBalls?.map((ball) => ball.seq === event.seq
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
          }
          if (event.type === 'ball' && active && event.ball) {
            setMatch((current) => {
              if (!current || current.id !== selectedId || event.ball.cycle !== current.cycle) return current;
              const hasBall = (list) => list?.some((item) => item.seq === event.ball.seq);
              const recentBalls = hasBall(current.recentBalls)
                ? current.recentBalls
                : [event.ball, ...(current.recentBalls ?? [])].slice(0, 12);
              const overBalls = hasBall(current.overBalls)
                ? current.overBalls
                : [...(current.overBalls ?? []), event.ball];
              let openOver = current.openOver;
              if (current.status !== 'completed' && event.ball.innings === current.currentInnings) {
                const nextOver = event.ball.over + 1;
                if (nextOver <= Number(current.formatOvers ?? 20)) {
                  if (!openOver || (openOver.innings === current.currentInnings && openOver.over < nextOver)) {
                    openOver = { innings: current.currentInnings, over: nextOver };
                  }
                } else if (current.currentInnings === 1) {
                  openOver = { innings: 2, over: 1 };
                } else {
                  openOver = null;
                }
              }
              return { ...current, recentBalls, overBalls, openOver };
            });
          }
          if (active && (
            (event.type === 'ball' && event.ball?.cycle >= latestCycle)
            || event.type === 'match_reset'
            || event.type === 'match_status'
          )) void updateMatch();
        }, initialSince);
      }
      startingStream = false;
      if (active && onlineWhileStarting && !stream) {
        onlineWhileStarting = false;
        void refreshMatch();
      }
    }

    setIsLoading(true);
    void refreshMatch();
    window.addEventListener('online', refreshMatch);
    return () => {
      active = false;
      window.removeEventListener('online', refreshMatch);
      stream?.close();
    };
  }, [selectedId, addChat, reloadChat, retryVersion, navigate]);

  const currentInnings = activeMatch?.innings?.[activeMatch.currentInnings - 1];
  const visibleError = selectedId ? error : matchesError;

  return (
    <main className="dashboard match-dashboard">
      <header className="topbar">
        <BrandMark />
        <div className="top-actions">
          {activeMatch && <PushBell matchId={activeMatch.id} />}
          {user.isAdmin && <Link className="admin-portal-link" to="/admin">Admin portal</Link>}
          <ProfileMenu user={user} onSignOut={onSignOut} />
        </div>
      </header>
      <div className="match-content">
        {isOffline && (
          <div className="offline-banner" role="status">
            Offline — showing the last saved score
          </div>
        )}
        {visibleError && (
          <div className="match-error" role="alert">
            <span>{visibleError}</span>
            <button type="button" onClick={() => {
              setError('');
              setMatchesError('');
              setIsLoading(true);
              setRetryVersion((version) => version + 1);
            }}>Retry</button>
          </div>
        )}
        {!selectedId && (matchesLoading && !matches.length
          ? <p className="match-loading" role="status">Loading matches…</p>
          : (matches.length > 0 || !matchesError) && <MatchDirectory matches={matches} />)}
        {activeMatch && (
          <>
            <Link to="/" className="directory-back" onClick={() => setIsChatOpen(false)}>← All matches</Link>
            <MatchHeader match={activeMatch} />
            <ScoreSummary match={activeMatch} connection={connection} />
            <OverStrip
              balls={activeMatch.overBalls ?? activeMatch.recentBalls ?? []}
              openOver={activeMatch.openOver}
              onSeeAll={() => setDetailsModal('overs')}
              currentOver={getCurrentOver(activeMatch, activeMatch.score)}
            />
            <LatestDelivery ball={activeMatch.recentBalls?.[0]} squads={activeMatch.squads} />
            <div className="match-layout">
              <div className={`live-column${view === 'live' ? ' is-selected' : ''}`}>
                {(view === 'live' || isDesktop) && (
                  <BallFeed
                    balls={(activeMatch.recentBalls ?? []).slice(0, 10)}
                    squads={activeMatch.squads}
                    onViewAll={() => setDetailsModal('commentary')}
                  />
                )}
                <InningsSummary innings={activeMatch.innings} currentInnings={activeMatch.currentInnings} />
                <div className="scorecards">
                  {currentInnings && <BattingCard score={currentInnings.score} onOpenPlayingXI={() => setPlayingXIModal('batting')} />}
                  {currentInnings && <BowlingCard score={currentInnings.score} onOpenPlayingXI={() => setPlayingXIModal('bowling')} />}
                </div>
              </div>
              <aside className="right-column">
                <div className="view-switch" role="tablist" aria-label="Match centre view">
                  {['live', 'predict', 'ai'].map((tab, index) => (
                    <button
                      type="button"
                      role="tab"
                      id={`match-tab-${tab}`}
                      aria-controls={`match-panel-${tab}`}
                      aria-selected={view === tab}
                      tabIndex={view === tab ? 0 : -1}
                      key={tab}
                      onClick={() => setView(tab)}
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                        event.preventDefault();
                        const tabs = ['live', 'predict', 'ai'];
                        const direction = event.key === 'ArrowRight' ? 1 : -1;
                        const next = tabs[(index + direction + tabs.length) % tabs.length];
                        setView(next);
                        document.getElementById(`match-tab-${next}`)?.focus();
                      }}
                    >
                      <TabIcon tab={tab} />
                      <span>{tab === 'live' ? 'Live' : tab === 'predict' ? 'Predict & ranks' : 'Ask the match'}</span>
                    </button>
                  ))}
                </div>
                <div
                  className={`right-column-panel${view === 'live' ? ' is-live' : ''}`}
                  id={`match-panel-${view}`}
                  role="tabpanel"
                  aria-labelledby={`match-tab-${view}`}
                >
                  {view === 'live' ? null : view === 'predict' ? (
                    <PredictionPanel key={`${activeMatch.id}:${activeMatch.cycle}`} match={activeMatch} resultsVersion={resultsVersion} />
                  ) : (
                    <MatchAI
                      key={`${activeMatch.id}:${activeMatch.cycle}`}
                      match={activeMatch}
                      summariesVersion={summariesVersion}
                    />
                  )}
                </div>
              </aside>
            </div>
          </>
        )}
        {selectedId && !activeMatch && !isLoading && !error && (
          <section className="empty-match"><h2>No matches are available yet.</h2><p>The match centre will appear here as soon as a match is scheduled.</p></section>
        )}
        {selectedId && isLoading && !activeMatch && (
          <div className="match-skeleton" role="status" aria-label="Loading match centre">
            <div className="skeleton-heading" />
            <div className="skeleton-score" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        )}
      </div>
      {activeMatch && detailsModal && (
        <MatchDetailsModal
          type={detailsModal}
          match={activeMatch}
          balls={activeMatch.overBalls ?? activeMatch.recentBalls ?? []}
          onClose={() => setDetailsModal(null)}
        />
      )}
      {activeMatch && playingXIModal && (
        <PlayingXIModal
          match={activeMatch}
          initialFocus={playingXIModal}
          onClose={() => setPlayingXIModal(null)}
        />
      )}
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
