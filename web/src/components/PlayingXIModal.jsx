import { useEffect, useRef } from 'react';

const ROLE_LABELS = {
  batter: 'Batter',
  bowler: 'Bowler',
  all_rounder: 'All-rounder',
  wicket_keeper: 'Wicketkeeper',
};

function formatRole(role) {
  if (!role) return 'Player';
  if (ROLE_LABELS[role]) return ROLE_LABELS[role];
  return role.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function teamSquad(squads, teamId) {
  return (squads ?? [])
    .filter((entry) => String(entry.teamId ?? entry.team?.id) === String(teamId))
    .slice()
    .sort((a, b) => (a.battingOrder ?? 99) - (b.battingOrder ?? 99));
}

function teamBadge(match, teamId) {
  if (match.status !== 'live') return null;
  if (String(match.battingTeamId ?? match.battingTeam?.id) === String(teamId)) return 'Batting';
  if (String(match.bowlingTeamId ?? match.bowlingTeam?.id) === String(teamId)) return 'Bowling';
  return null;
}

/**
 * Single modal displaying both teams' Playing XI, batting order, and player roles.
 *
 * @param {{ match: object, initialFocus?: 'batting'|'bowling', onClose: () => void }} props
 * @returns {JSX.Element}
 */
export function PlayingXIModal({ match, initialFocus = 'batting', onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    dialogRef.current?.focus();
    function dismiss(event) {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') {
        const buttons = [...dialogRef.current.querySelectorAll('button:not(:disabled)')];
        if (!buttons.length) return;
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
  }, [onClose]);

  const teams = [match.teamA, match.teamB].filter(Boolean);
  const battingId = match.battingTeamId ?? match.battingTeam?.id ?? match.innings?.[match.currentInnings - 1]?.team?.id;
  const bowlingId = match.bowlingTeamId ?? match.bowlingTeam?.id ?? teams.find((team) => String(team.id) !== String(battingId))?.id;
  const focusId = initialFocus === 'bowling' ? bowlingId : battingId;

  const orderedTeams = teams.slice().sort((a, b) => {
    if (String(a.id) === String(focusId)) return -1;
    if (String(b.id) === String(focusId)) return 1;
    return 0;
  });

  return (
    <div
      className="match-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="match-details-modal squad-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="playing-xi-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <header className="match-modal-header">
          <div>
            <p className="eyebrow">{match.title}</p>
            <h2 id="playing-xi-title">Playing XI</h2>
            <p>Batting order and player roles for both teams.</p>
          </div>
          <button type="button" className="match-modal-close" aria-label="Close Playing XI" onClick={onClose}>×</button>
        </header>
        <div className="match-modal-body">
          <div className="squad-modal-grid">
            {orderedTeams.map((team) => {
              const players = teamSquad(match.squads, team.id);
              const badge = teamBadge(match, team.id);
              const isFocused = String(team.id) === String(focusId);
              return (
                <section
                  key={team.id ?? team.shortName ?? team.name}
                  className={`squad-team-card${isFocused ? ' is-focused' : ''}`}
                  aria-label={`${team.name} Playing XI`}
                >
                  <div className="squad-team-header">
                    <div>
                      <h3>{team.name}</h3>
                      <span>{team.shortName} · {players.length} players</span>
                    </div>
                    {badge && <span className={`squad-team-badge is-${badge.toLowerCase()}`}>{badge}</span>}
                  </div>
                  {players.length ? (
                    <ol className="squad-list">
                      {players.map((entry, index) => {
                        const player = entry.player ?? entry;
                        const order = entry.battingOrder ?? index + 1;
                        const roleLabel = formatRole(player.role);
                        return (
                          <li key={entry.playerId ?? player.id ?? order} className="squad-row">
                            <span className="squad-order" aria-label={`Batting position ${order}`}>{order}</span>
                            <div className="squad-player">
                              <strong>
                                {player.name}
                                {entry.isCaptain && <span className="squad-tag">C</span>}
                                {entry.isKeeper && player.role !== 'wicket_keeper' && <span className="squad-tag">WK</span>}
                              </strong>
                            </div>
                            <span className={`squad-role is-${player.role ?? 'player'}`}>{roleLabel}</span>
                          </li>
                        );
                      })}
                    </ol>
                  ) : (
                    <p className="empty-feed">Playing XI is not available for this team yet.</p>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
