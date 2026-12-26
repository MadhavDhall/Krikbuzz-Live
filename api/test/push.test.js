import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  match: vi.fn(),
  player: vi.fn(),
  subscriptions: vi.fn(),
  deleteSubscriptions: vi.fn(),
}));

vi.mock('web-push', () => ({ setVapidDetails: vi.fn(), sendNotification: mocks.send }));
vi.mock('../src/config.js', () => ({
  config: { VAPID_PUBLIC_KEY: 'public', VAPID_PRIVATE_KEY: 'private', VAPID_SUBJECT: 'mailto:admin@example.test' },
}));
vi.mock('../src/db.js', () => ({
  prisma: {
    match: { findUnique: mocks.match },
    player: { findUnique: mocks.player },
    pushSubscription: { findMany: mocks.subscriptions, deleteMany: mocks.deleteSubscriptions },
  },
}));

import { dispatchWicketPush } from '../src/services/pushService.js';

describe('wicket push dispatch', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('sends wicket details and removes expired subscriptions', async () => {
    mocks.match.mockResolvedValue({ title: 'Mumbai Mariners vs Delhi Dynamos' });
    mocks.player.mockResolvedValue({ name: 'Batter' });
    mocks.subscriptions.mockResolvedValue([
      { id: 1n, endpoint: 'https://fcm.googleapis.com/fcm/send/1', p256dh: 'key', auth: 'auth' },
      { id: 2n, endpoint: 'https://fcm.googleapis.com/fcm/send/2', p256dh: 'key', auth: 'auth' },
    ]);
    mocks.send.mockResolvedValueOnce({}).mockRejectedValueOnce({ statusCode: 410 });

    await dispatchWicketPush('demo', { wicketType: 'run_out', dismissedPlayerId: 7n, seq: 12 });

    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(JSON.parse(mocks.send.mock.calls[0][1])).toMatchObject({
      title: 'Wicket at Mumbai Mariners vs Delhi Dynamos',
      body: 'Batter is out (run out).',
      tag: 'wicket-demo-12',
    });
    expect(mocks.deleteSubscriptions).toHaveBeenCalledWith({ where: { id: 2n } });
  });

  it('does not send for a delivery without a wicket', async () => {
    await dispatchWicketPush('demo', { wicketType: null });
    expect(mocks.subscriptions).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('does not send to unsupported endpoints already in the database', async () => {
    mocks.match.mockResolvedValue({ title: 'Match' });
    mocks.subscriptions.mockResolvedValue([{ endpoint: 'https://127.0.0.1/device' }]);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await dispatchWicketPush('demo', { wicketType: 'caught', seq: 1 });

    expect(mocks.send).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledOnce();
    warning.mockRestore();
  });
});
