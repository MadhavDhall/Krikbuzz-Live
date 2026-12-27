// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './Dashboard.jsx';
import { getMatch, getMatches, getPushPublicKey, openMatchStream, subscribeToPush } from '../lib/matches.js';

const score = {
  runs: 42, wickets: 1, overs: '5.0', runRate: 8.4, requiredRunRate: null,
  batters: [], bowlers: [], current: { runs: 0, balls: 0 },
};
const teamA = { name: 'Mumbai Mariners', shortName: 'MM' };
const teamB = { name: 'Delhi Dynamos', shortName: 'DD' };
const match = {
  id: 'demo', cycle: 1, title: 'Mumbai Mariners vs Delhi Dynamos', venue: 'Marine Drive Arena, Mumbai', status: 'live',
  currentInnings: 1, battingTeam: teamA, teamA, teamB, score,
  innings: [{ team: teamA, score }, { team: teamB, score }],
  recentBalls: [], squads: [], openOver: null,
};

vi.mock('../lib/matches.js', () => ({
  getMatches: vi.fn(async () => [match, { ...match, id: 'finished', title: 'Previous match', status: 'completed', resultText: 'Won by 5 runs' }]),
  getMatch: vi.fn(async () => match),
  askMatch: vi.fn(),
  getInningsSummaries: vi.fn(async () => []),
  setCommentaryEnabled: vi.fn(),
  openMatchStream: vi.fn(() => ({ close: vi.fn() })),
  getPushPublicKey: vi.fn(),
  subscribeToPush: vi.fn(),
  unsubscribeFromPush: vi.fn(),
  getMyPredictions: vi.fn(async () => ({ predictions: [], standing: null })),
  getLeaderboard: vi.fn(async () => []),
  submitPrediction: vi.fn(),
}));
vi.mock('../lib/useMatchChat.js', () => {
  const add = vi.fn();
  const reload = vi.fn();
  return { useMatchChat: () => ({ add, reload }) };
});
vi.mock('./ChatWidget.jsx', () => ({ ChatWidget: () => null }));

function renderDashboard(user, initialEntry = '/') {
  const dashboard = <Dashboard user={user} onSignOut={() => {}} />;
  return (
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={dashboard} />
        <Route path="/matches/:matchId" element={dashboard} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Dashboard', () => {
  let root;
  let container;

  afterEach(async () => {
    if (root) await act(async () => root.unmount());
    container?.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('places live matches ahead of completed matches in the directory', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    getMatches.mockResolvedValueOnce([{ ...match, id: 'old', title: 'Previous match', status: 'completed' }, match]);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' })));
    expect(container.querySelector('.match-directory-card .directory-status')?.textContent).toContain('live');
  });

  it('renders the score and wicket alerts after a match loads', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(renderDashboard({ name: 'Fan', email: 'fan@example.test' }));
    });

    expect(container.textContent).toContain('Won by 5 runs');
    await act(async () => container.querySelector('.match-directory-card').click());
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('42/1');
    expect(container.querySelector('.push-control button')?.textContent).toContain('Wicket alerts');
    await act(async () => container.querySelector('.directory-back').click());
    expect(container.textContent).toContain('Won by 5 runs');
  });

  it('loads a match when its route is opened directly', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('42 for 1');
  });

  it('starts the stream after the match-wide snapshot cursor when the current cycle has no balls', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    getMatch.mockResolvedValueOnce({ ...match, cycle: 2, lastSeq: 200, recentBalls: [] });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    expect(openMatchStream).toHaveBeenCalledWith('demo', expect.any(Function), 200);
  });

  it('keeps the existing match and draft visible while reconnecting and loading a new cycle', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    await act(async () => [...container.querySelectorAll('.view-switch button')]
      .find((button) => button.textContent === 'Ask the match').click());
    await act(async () => container.querySelector('.ai-suggestions button').click());
    const input = container.querySelector('#match-question');
    const onEvent = openMatchStream.mock.calls[0][1];
    let resolveSnapshot;
    getMatch.mockReturnValueOnce(new Promise((resolve) => { resolveSnapshot = resolve; }));

    await act(async () => {
      onEvent({ type: 'connection', status: 'reconnecting' });
      onEvent({ type: 'match_reset', cycle: 2 });
    });
    expect(container.querySelector('#match-question')).toBe(input);
    expect(input.value).toBe('What is the current score?');
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('42 for 1');
    expect(container.querySelector('.match-skeleton')).toBeNull();

    await act(async () => resolveSnapshot({ ...match, cycle: 2, score: { ...score, runs: 50 } }));
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('50 for 1');
  });

  it('refreshes match data without replacing the current view after resubscribing', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));
    await act(async () => [...container.querySelectorAll('.view-switch button')]
      .find((button) => button.textContent === 'Ask the match').click());
    await act(async () => container.querySelector('.ai-suggestions button').click());
    const input = container.querySelector('#match-question');
    getMatch.mockResolvedValueOnce({ ...match, score: { ...score, runs: 50 } });

    await act(async () => openMatchStream.mock.calls[0][1]({ type: 'subscribed' }));

    expect(container.querySelector('#match-question')).toBe(input);
    expect(input.value).toBe('What is the current score?');
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('50 for 1');
  });

  it('retries an initial offline match load when the browser comes online', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => JSON.stringify(match)), setItem: vi.fn() });
    getMatch.mockRejectedValueOnce(new Error('Offline'));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('42 for 1');
    expect(openMatchStream).not.toHaveBeenCalled();

    getMatch.mockResolvedValueOnce({ ...match, score: { ...score, runs: 50 } });
    await act(async () => window.dispatchEvent(new Event('online')));
    expect(openMatchStream).toHaveBeenCalledOnce();
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('50 for 1');
  });

  it('retries after an in-flight initial load fails if the connection returned meanwhile', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    let rejectInitial;
    getMatch.mockReturnValueOnce(new Promise((resolve, reject) => { rejectInitial = reject; }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    await act(async () => window.dispatchEvent(new Event('online')));
    await act(async () => rejectInitial(new Error('Offline')));
    expect(getMatch).toHaveBeenCalledTimes(2);
    expect(openMatchStream).toHaveBeenCalledOnce();
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('42 for 1');
  });

  it('does not replace a newer snapshot with an older response', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));
    const onEvent = openMatchStream.mock.calls[0][1];
    let resolveOlder;
    getMatch.mockReturnValueOnce(new Promise((resolve) => { resolveOlder = resolve; }));
    getMatch.mockResolvedValueOnce({ ...match, score: { ...score, runs: 50 } });

    await act(async () => {
      onEvent({ type: 'subscribed' });
      onEvent({ type: 'match_status' });
    });
    await act(async () => resolveOlder({ ...match, score: { ...score, runs: 45 } }));
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('50 for 1');
  });

  it('keeps directory entries visible when a background refresh fails', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' })));
    const card = container.querySelector('.match-directory-card');
    getMatches.mockRejectedValueOnce(new Error('Offline'));

    await act(async () => window.dispatchEvent(new Event('online')));
    expect(container.querySelector('.match-directory-card')).toBe(card);
    expect(container.textContent).toContain('Offline');
  });

  it('opens a live match when the requested match does not exist', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    getMatch.mockRejectedValueOnce(Object.assign(new Error('Match not found'), { status: 404 }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/missing')));

    expect(getMatch).toHaveBeenCalledWith('demo');
    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('42 for 1');
  });

  it('reports when a missing match has no live replacement', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    getMatch.mockRejectedValueOnce(Object.assign(new Error('Match not found'), { status: 404 }));
    getMatches.mockResolvedValue([{ ...match, status: 'completed' }]);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    try {
      await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/missing')));
      expect(container.textContent).toContain('No live matches are currently available.');
    } finally {
      getMatches.mockReset();
      getMatches.mockResolvedValue([match, { ...match, id: 'finished', title: 'Previous match', status: 'completed', resultText: 'Won by 5 runs' }]);
    }
  });

  it.each([
    { over: 1, ballInOver: 1, scoreOvers: '0.1', commentaryBall: '0.1', currentOver: 'Over 1*' },
    { over: 18, ballInOver: 4, scoreOvers: '17.4', commentaryBall: '17.4', currentOver: 'Over 18*' },
    { over: 18, ballInOver: 6, scoreOvers: '18.0', commentaryBall: '17.6', currentOver: 'Over 19*' },
  ])('shows conventional ball notation for over $over ball $ballInOver', async ({ over, ballInOver, scoreOvers, commentaryBall, currentOver }) => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    const currentScore = { ...score, overs: scoreOvers };
    getMatch.mockResolvedValueOnce({
      ...match,
      score: currentScore,
      innings: [{ team: teamA, score: currentScore }, { team: teamB, score }],
      recentBalls: [{ cycle: 1, seq: 1, innings: 1, over, ballInOver, runsOffBat: 0, extras: 0, commentary: 'Dot ball.' }],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(renderDashboard({ name: 'Fan', email: 'fan@example.test' }));
    });

    await act(async () => container.querySelector('.match-directory-card').click());
    expect(container.querySelector('.team-score small')?.textContent).toBe(currentOver);
    expect(container.querySelector('.ball-number')?.textContent).toBe(commentaryBall);
  });

  it('shows 1-based over labels without an asterisk for completed matches', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    const completedScore = { ...score, overs: '18.5' };
    getMatch.mockResolvedValueOnce({
      ...match,
      status: 'completed',
      score: completedScore,
      innings: [{ team: teamA, score: completedScore }, { team: teamB, score: { ...score, overs: '18.0' } }],
      recentBalls: [],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    const overLabels = [...container.querySelectorAll('.team-score small')].map((element) => element.textContent);
    expect(overLabels).toEqual(['Over 19', 'Over 18']);
  });

  it('does not show an over label for the team that has not started batting', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    const secondInningsScore = { ...score, runs: 0, wickets: 0, overs: '0.0' };
    getMatch.mockResolvedValueOnce({
      ...match,
      currentInnings: 1,
      battingTeam: teamA,
      score: { ...score, runs: 1, overs: '0.1' },
      innings: [
        { team: teamA, score: { ...score, runs: 1, overs: '0.1' } },
        { team: teamB, score: secondInningsScore },
      ],
      recentBalls: [],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    const teamScores = [...container.querySelectorAll('.team-score')];
    expect(teamScores[0].querySelector('small')?.textContent).toBe('Over 1*');
    expect(teamScores[1].querySelector('small')).toBeNull();
  });

  it('shows only the latest delivery above non-live views', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    getMatch.mockResolvedValueOnce({
      ...match,
      recentBalls: [
        { cycle: 1, seq: 2, innings: 1, over: 10, ballInOver: 2, runsOffBat: 4, extras: 0, commentary: 'Latest boundary.' },
        { cycle: 1, seq: 1, innings: 1, over: 10, ballInOver: 1, runsOffBat: 0, extras: 0, commentary: 'Previous dot.' },
      ],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(renderDashboard({ name: 'Fan', email: 'fan@example.test' }));
    });
    await act(async () => container.querySelector('.match-directory-card').click());
    const latest = container.querySelector('.latest-delivery');
    expect(latest.closest('.live-column')).toBeNull();
    for (const tab of ['Predict & ranks', 'Ask the match']) {
      await act(async () => [...container.querySelectorAll('.view-switch button')]
        .find((button) => button.textContent === tab).click());
      expect(container.querySelectorAll('.latest-delivery')).toHaveLength(1);
      expect(latest.textContent).toContain('9.2');
      expect(latest.textContent).toContain('Latest boundary.');
      expect(latest.textContent).not.toContain('Previous dot.');
      expect(container.querySelector('.ball-feed')).toBeNull();
    }

    await act(async () => openMatchStream.mock.calls[0][1]({
      type: 'commentary', seq: 2, commentary: 'Updated boundary.',
    }));
    expect(latest.textContent).toContain('Updated boundary.');
  });

  it('keeps the overs action visible and adjusts full over cards to the available width', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    let resize;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) { resize = callback; }
      observe() {}
      disconnect() {}
    });
    const balls = [1, 2, 3].map((over) => ({
      cycle: 1, seq: over, innings: 1, over, ballInOver: 1,
      runsOffBat: over, extras: over === 3 ? 1 : 0, commentary: `Over ${over}.`,
    }));
    getMatch.mockResolvedValueOnce({ ...match, overBalls: balls, recentBalls: [...balls].reverse() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    await act(async () => resize([{ contentRect: { width: 300 } }]));
    expect(container.querySelectorAll('.over-strip .modal-over-card')).toHaveLength(1);
    expect(container.querySelector('.over-strip .modal-over-card').textContent).toContain('Over 3');
    expect(container.querySelector('.over-strip .modal-over-card').textContent).toContain('4 runs');
    expect(container.querySelector('.over-strip .ball-chip').textContent).toBe('4');
    expect(container.querySelector('.over-strip-all')).not.toBeNull();

    await act(async () => resize([{ contentRect: { width: 600 } }]));
    expect(container.querySelectorAll('.over-strip .modal-over-card')).toHaveLength(3);
    expect(container.querySelector('.over-strip-all')).not.toBeNull();
  });

  it('switches innings and detail types in the same match brief from either entry point', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    const balls = [
      { cycle: 1, seq: 1, innings: 1, over: 1, ballInOver: 1, runsOffBat: 4, extras: 0, commentary: 'First innings boundary.' },
      { cycle: 1, seq: 2, innings: 2, over: 1, ballInOver: 1, runsOffBat: 0, extras: 1, extraType: 'wide', commentary: 'Second innings wide.' },
      { cycle: 1, seq: 3, innings: 2, over: 1, ballInOver: 2, runsOffBat: 1, extras: 0, commentary: 'Second innings single.' },
    ];
    getMatch.mockResolvedValueOnce({ ...match, currentInnings: 2, overBalls: balls, recentBalls: [...balls].reverse() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    const oversButton = container.querySelector('.over-strip-all');
    oversButton.focus();
    await act(async () => oversButton.click());
    const dialog = container.querySelector('[role="dialog"]');
    const button = (text) => [...dialog.querySelectorAll('button')].find((item) => item.textContent.includes(text));
    expect(dialog.textContent).toContain('Full match brief');
    expect(button('Innings 2').getAttribute('aria-pressed')).toBe('true');
    expect(dialog.querySelector('.modal-over-card').textContent).toContain('2 runs');
    expect([...dialog.querySelectorAll('.modal-over-card .ball-chip')].map((chip) => chip.textContent)).toEqual(['Wd', '1']);

    await act(async () => button('Commentary').click());
    expect(dialog.querySelector('.modal-commentary').textContent).toContain('Second innings wide.');
    expect(dialog.querySelector('.modal-commentary').textContent).not.toContain('First innings boundary.');
    expect(dialog.querySelector('.modal-commentary li').textContent).toContain('Second innings single.');
    await act(async () => button('Innings 1').click());
    expect(dialog.querySelector('.modal-commentary').textContent).toContain('First innings boundary.');
    await act(async () => button('Overs').click());
    expect(dialog.querySelector('.modal-over-card').textContent).toContain('4 runs');
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(oversButton);

    await act(async () => container.querySelector('.commentary-view-all').click());
    expect(container.querySelector('[role="dialog"] button[aria-pressed="true"]').textContent).toContain('Innings 2');
    expect(container.querySelector('.modal-commentary').textContent).toContain('Second innings single.');
  });

  it('opens the match brief before the first delivery', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));
    await act(async () => container.querySelector('.over-strip-all').click());
    expect(container.querySelector('[role="dialog"]').textContent).toContain('No deliveries have been recorded in this innings yet.');
    expect(container.querySelectorAll('[aria-label="Select innings"] button')).toHaveLength(1);
  });

  it('removes a new browser subscription when saving it fails', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    const unsubscribe = vi.fn().mockResolvedValue(true);
    const pushManager = {
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn().mockResolvedValue({ unsubscribe }),
    };
    vi.stubGlobal('navigator', { onLine: true, serviceWorker: { ready: Promise.resolve({ pushManager }) } });
    vi.stubGlobal('PushManager', function PushManager() {});
    vi.stubGlobal('Notification', { requestPermission: vi.fn().mockResolvedValue('granted') });
    vi.stubGlobal('isSecureContext', true);
    getPushPublicKey.mockResolvedValue({ publicKey: 'AQID' });
    subscribeToPush.mockRejectedValue(new Error('Could not save subscription'));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(renderDashboard({ name: 'Fan', email: 'fan@example.test' }));
    });
    await act(async () => container.querySelector('.match-directory-card').click());
    await act(async () => container.querySelector('.push-control button').click());

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(container.querySelector('.push-control [role="status"]')?.textContent).toContain('Could not save subscription');
  });

  it('opens a single Playing XI modal from both batting and bowling cards with batting order and roles', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    vi.stubGlobal('navigator', { onLine: true });
    getMatch.mockResolvedValueOnce({
      ...match,
      teamA: { id: '1', name: 'Mumbai Mariners', shortName: 'MM' },
      teamB: { id: '2', name: 'Delhi Dynamos', shortName: 'DD' },
      battingTeam: { id: '1', name: 'Mumbai Mariners', shortName: 'MM' },
      bowlingTeam: { id: '2', name: 'Delhi Dynamos', shortName: 'DD' },
      battingTeamId: '1',
      bowlingTeamId: '2',
      squads: [
        { teamId: '1', playerId: '12', battingOrder: 2, isCaptain: false, isKeeper: true, player: { id: '12', name: 'Pranav Sawant', role: 'wicket_keeper' } },
        { teamId: '1', playerId: '11', battingOrder: 1, isCaptain: true, isKeeper: false, player: { id: '11', name: 'Aarav Mehta', role: 'batter' } },
        { teamId: '2', playerId: '21', battingOrder: 1, isCaptain: true, isKeeper: false, player: { id: '21', name: 'Kabir Sandhu', role: 'all_rounder' } },
        { teamId: '2', playerId: '22', battingOrder: 2, isCaptain: false, isKeeper: false, player: { id: '22', name: 'Samarth Arora', role: 'bowler' } },
      ],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));

    const squadButtons = [...container.querySelectorAll('.squad-view-btn')];
    expect(squadButtons).toHaveLength(2);

    await act(async () => squadButtons[0].click());
    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const teamSections = [...dialog.querySelectorAll('.squad-team-card')];
    expect(teamSections).toHaveLength(2);
    expect(teamSections[0].textContent).toContain('Mumbai Mariners');
    expect(teamSections[1].textContent).toContain('Delhi Dynamos');
    const firstTeamRows = [...teamSections[0].querySelectorAll('.squad-row')];
    expect(firstTeamRows.map((row) => row.querySelector('.squad-order').textContent)).toEqual(['1', '2']);
    expect(firstTeamRows[0].textContent).toContain('Aarav Mehta');
    expect(firstTeamRows[0].textContent).toContain('Batter');
    expect(firstTeamRows[0].textContent).toContain('C');
    expect(firstTeamRows[1].textContent).toContain('Pranav Sawant');
    expect(firstTeamRows[1].textContent).toContain('Wicketkeeper');
    expect(teamSections[1].textContent).toContain('All-rounder');
    expect(teamSections[1].textContent).toContain('Bowler');

    await act(async () => dialog.querySelector('.match-modal-close').click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => squadButtons[1].click());
    const bowlingDialog = container.querySelector('[role="dialog"]');
    const reorderedSections = [...bowlingDialog.querySelectorAll('.squad-team-card')];
    expect(reorderedSections[0].textContent).toContain('Delhi Dynamos');
    expect(reorderedSections[1].textContent).toContain('Mumbai Mariners');
  });

  it('locks predictions on the frontend when the open over has already started', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    vi.stubGlobal('navigator', { onLine: true });
    getMatch.mockResolvedValueOnce({
      ...match,
      score: { ...score, overs: '3.1' },
      openOver: { innings: 1, over: 4 },
      recentBalls: [{ seq: 19, cycle: 1, innings: 1, over: 4, ballInOver: 1, runsOffBat: 1, extras: 0, legalBall: true, commentary: 'Single.' }],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(renderDashboard({ name: 'Fan' }, '/matches/demo')));
    const predictTab = [...container.querySelectorAll('.view-switch button')].find((button) => button.textContent.includes('Predict'));
    await act(async () => predictTab.click());

    const bucketButtons = [...container.querySelectorAll('.bucket-options button')];
    expect(bucketButtons).toHaveLength(3);
    expect(bucketButtons.every((button) => button.disabled)).toBe(true);
    expect(container.querySelector('.prediction-note').textContent).toContain('locked while it is being played');
  });
});
