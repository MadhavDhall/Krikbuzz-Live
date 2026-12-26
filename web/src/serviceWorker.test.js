import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function worker() {
  const handlers = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const focus = vi.fn().mockResolvedValue(undefined);
  const matchAll = vi.fn().mockResolvedValue([{ url: 'https://example.test/', focus }]);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const self = {
    location: { origin: 'https://example.test' },
    registration: { showNotification },
    clients: { matchAll, openWindow },
    addEventListener: (type, handler) => { handlers[type] = handler; },
  };
  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL, console });
  return { handlers, showNotification, focus, openWindow };
}

describe('wicket push service worker', () => {
  it('shows a notification for a received push and keeps its target same-origin', async () => {
    const { handlers, showNotification } = worker();
    let task;
    handlers.push({
      data: { json: () => ({ title: 'Wicket!', body: 'Batter out', tag: 'wicket-1', url: 'https://other.test/' }) },
      waitUntil: (promise) => { task = promise; },
    });
    await task;
    expect(showNotification).toHaveBeenCalledWith('Wicket!', expect.objectContaining({
      body: 'Batter out', tag: 'wicket-1', data: { url: 'https://example.test/' },
    }));
  });

  it('focuses an existing match window when a notification is clicked', async () => {
    const { handlers, focus, openWindow } = worker();
    const close = vi.fn();
    let task;
    handlers.notificationclick({
      notification: { close, data: { url: 'https://example.test/' } },
      waitUntil: (promise) => { task = promise; },
    });
    await task;
    expect(close).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
    expect(openWindow).not.toHaveBeenCalled();
  });
});
