// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './Dashboard.jsx';
import { getPushPublicKey, subscribeToPush } from '../lib/matches.js';

const score = {
  runs: 42, wickets: 1, overs: '5.0', runRate: 8.4, requiredRunRate: null,
  batters: [], bowlers: [], current: { runs: 0, balls: 0 },
};
const teamA = { name: 'India', shortName: 'IND' };
const teamB = { name: 'Australia', shortName: 'AUS' };
const match = {
  id: 'demo', cycle: 1, title: 'India vs Australia', venue: 'Stadium', status: 'live',
  currentInnings: 1, battingTeam: teamA, teamA, teamB, score,
  innings: [{ team: teamA, score }, { team: teamB, score }],
  recentBalls: [], squads: [], openOver: null,
};

vi.mock('../lib/matches.js', () => ({
  getMatches: vi.fn(async () => [{ id: 'demo' }]),
  getMatch: vi.fn(async () => match),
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

describe('Dashboard', () => {
  let root;
  let container;

  afterEach(async () => {
    if (root) await act(async () => root.unmount());
    container?.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the score and wicket alerts after a match loads', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(<Dashboard user={{ name: 'Fan', email: 'fan@example.test' }} onSignOut={() => {}} />);
    });

    expect(container.querySelector('[aria-label="Current match score"]')?.textContent).toContain('42/1');
    expect(container.querySelector('.push-control button')?.textContent).toContain('Wicket alerts');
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
      root.render(<Dashboard user={{ name: 'Fan', email: 'fan@example.test' }} onSignOut={() => {}} />);
    });
    await act(async () => container.querySelector('.push-control button').click());

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(container.querySelector('.push-control [role="status"]')?.textContent).toContain('Could not save subscription');
  });
});
