// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { getMatches, openMatchStream, subscribeToPush } from './matches.js';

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

it('keeps the match-wide cursor when a new cycle starts and reconnects', () => {
  vi.useFakeTimers();
  const sockets = [];
  class MockWebSocket {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.listeners = {};
      sockets.push(this);
    }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    close() {}
  }
  vi.stubGlobal('WebSocket', MockWebSocket);
  const stream = openMatchStream('demo', vi.fn(), 100);
  try {
    sockets[0].listeners.message({ data: JSON.stringify({ type: 'match_reset', cycle: 2, seq: 100 }) });
    sockets[0].listeners.close();
    vi.advanceTimersByTime(1000);
    expect(sockets[1].url).toContain('matchId=demo&since=100');
  } finally {
    stream.close();
    vi.useRealTimers();
  }
});

it('does not open a second socket when online fires while a connection is in progress', () => {
  vi.useFakeTimers();
  const sockets = [];
  class MockWebSocket {
    constructor() {
      this.listeners = {};
      sockets.push(this);
    }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    close() {}
  }
  vi.stubGlobal('WebSocket', MockWebSocket);
  const stream = openMatchStream('demo', vi.fn());
  try {
    window.dispatchEvent(new Event('online'));
    expect(sockets).toHaveLength(1);
    sockets[0].listeners.close();
    window.dispatchEvent(new Event('online'));
    expect(sockets).toHaveLength(2);
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
  } finally {
    stream.close();
    vi.useRealTimers();
  }
});
