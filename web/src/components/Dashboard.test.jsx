// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './Dashboard.jsx';
import { getMatch, getMatches, getPushPublicKey, subscribeToPush } from '../lib/matches.js';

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

  it.each([
    { over: 1, ballInOver: 1, scoreOvers: '0.1', commentaryBall: '0.1' },
    { over: 18, ballInOver: 4, scoreOvers: '17.4', commentaryBall: '17.4' },
    { over: 18, ballInOver: 6, scoreOvers: '18.0', commentaryBall: '17.6' },
  ])('shows conventional ball notation for over $over ball $ballInOver', async ({ over, ballInOver, scoreOvers, commentaryBall }) => {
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
    expect(container.querySelector('.team-score small')?.textContent).toBe(`${scoreOvers} overs`);
    expect(container.querySelector('.ball-number')?.textContent).toBe(commentaryBall);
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
    const askTab = [...container.querySelectorAll('.view-switch button')].find((button) => button.textContent === 'Ask the match');
    await act(async () => askTab.click());

    expect(container.querySelector('.latest-delivery')?.textContent).toContain('9.2');
    expect(container.querySelector('.latest-delivery')?.textContent).toContain('Latest boundary.');
    expect(container.querySelector('.latest-delivery')?.textContent).not.toContain('Previous dot.');
    expect(container.querySelector('.ball-feed')).toBeNull();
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
});
