// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { getMatches, subscribeToPush } from './matches.js';

afterEach(() => vi.unstubAllGlobals());

it('loads every page of match history', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ matches: [{ id: 'one' }], nextCursor: 'one' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ matches: [{ id: 'two' }], nextCursor: null }) });
  vi.stubGlobal('fetch', fetchMock);
  expect(await getMatches()).toEqual([{ id: 'one' }, { id: 'two' }]);
  expect(fetchMock.mock.calls[1][0]).toContain('/matches?cursor=one');
});

it('sends the browser subscription in the API-supported shape', async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ subscribed: true }),
  });
  vi.stubGlobal('fetch', fetchMock);
  const subscription = {
    toJSON: () => ({
      endpoint: 'https://push.example.test/device',
      expirationTime: null,
      keys: { p256dh: 'public', auth: 'auth' },
    }),
  };

  await subscribeToPush(subscription);

  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    endpoint: 'https://push.example.test/device',
    keys: { p256dh: 'public', auth: 'auth' },
  });
});
