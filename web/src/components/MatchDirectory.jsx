import { Link } from 'react-router-dom';
import { currentOverNumber, finishedOverNumber } from '../lib/overs.js';

/** @param {{ matches: object[] }} props @returns {JSX.Element} */
export function MatchDirectory({ matches }) {
  const statusOrder = { live: 0, scheduled: 1, paused: 2, completed: 3 };
  const orderedMatches = [...matches].sort((a, b) => (statusOrder[a.status] ?? 4) - (statusOrder[b.status] ?? 4));
  const liveCount = matches.filter((item) => item.status === 'live').length;
  const formatStart = (value) => new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(value));

  return (
    <section className="match-directory">
      <div className="directory-heading">
        <div>
          <p className="eyebrow">KRIKBUZZ LIVE</p>
          <h1>Match centre</h1>
          <p>Every fixture, one place. Follow the live action or catch up on the results.</p>
        </div>
        <div className="directory-summary" aria-label={`${matches.length} matches, ${liveCount} live`}>
          <strong>{matches.length}</strong><span>matches</span>
          {liveCount > 0 && <b><i aria-hidden="true" />{liveCount} LIVE</b>}
        </div>
      </div>
      <div className="match-directory-grid">
        {orderedMatches.map((item) => (
          <Link
            key={item.id}
            to={`/matches/${encodeURIComponent(item.id)}`}
            className={`match-directory-card${item.status === 'live' ? ' is-live' : ''}`}
          >
            <span className="directory-card-top">
              <span className={`directory-status${item.status === 'live' ? ' is-live' : ''}`}>
                {item.status === 'live' && <i aria-hidden="true" />}{item.status}
              </span>
              {item.status === 'scheduled' && item.scheduledAt && <small>{formatStart(item.scheduledAt)}</small>}
              {item.status === 'paused' && <small>Play paused</small>}
            </span>
            <span className="directory-matchup">
              <span className="directory-team"><b>{item.teamA?.shortName ?? item.title.split(' vs ')[0]}</b><small>{item.teamA?.name ?? item.title.split(' vs ')[0]}</small></span>
              <span className="directory-versus">VS</span>
              <span className="directory-team is-away"><b>{item.teamB?.shortName ?? item.title.split(' vs ')[1]}</b><small>{item.teamB?.name ?? item.title.split(' vs ')[1]}</small></span>
            </span>
            {item.status === 'live' && item.score && (
              <span className="directory-scoreline"><strong>{item.battingTeam.shortName} {item.score.runs}/{item.score.wickets}</strong><small>Over {currentOverNumber(item.score.overs)}* · Innings {item.currentInnings}</small></span>
            )}
            {item.status === 'completed' && item.innings?.length > 0 && (
              <span className="directory-innings-scores">
                {item.innings.map((inning) => (
                  <span key={inning.innings}><b>{inning.team.shortName}</b> {inning.score.runs}/{inning.score.wickets} <small>(Over {finishedOverNumber(inning.score.overs)})</small></span>
                ))}
              </span>
            )}
            {item.status === 'completed' && item.resultText && <span className="directory-result">{item.winnerTeam?.shortName ? `${item.winnerTeam.shortName} won by ${item.resultText.replace(/^1 wickets$/, '1 wicket')}` : item.resultText}</span>}
            <span className="directory-card-footer"><span>{item.venue}</span><b>View match <i aria-hidden="true">→</i></b></span>
          </Link>
        ))}
      </div>
      {!matches.length && <div className="directory-empty"><span aria-hidden="true">🏏</span><strong>No matches just yet</strong><p>Check back soon for the next fixture.</p></div>}
    </section>
  );
}
