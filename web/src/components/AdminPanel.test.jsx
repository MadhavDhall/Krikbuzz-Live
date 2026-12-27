// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminPanel } from './AdminPanel.jsx';
import { createReplayJob } from '../lib/admin.js';

vi.mock('../lib/admin.js', () => ({
  activateReplayCandidate: vi.fn(),
  cancelReplayJob: vi.fn(),
  createMatch: vi.fn(),
  createReplayJob: vi.fn(async () => ({ id: 'job-1' })),
  getAdminRuntime: vi.fn(async () => ({ simulator: { enabled: false } })),
  getReplayCandidates: vi.fn(async () => []),
  getReplayJobs: vi.fn(async () => [{
    id: 'job-1', mode: 'one-time', slotIds: [1], status: 'pending',
    timeZone: 'Asia/Kolkata', scheduledAt: '2027-01-01T04:30:00.000Z',
    lastError: 'Groq quota exhausted',
    progress: {
      latestRunAt: '2027-01-01T04-30-00.000Z',
      totalDeliveries: 255,
      totalSummaries: 2,
      completedSlots: 0,
      slots: [{ slotId: 1, status: 'running', completedDeliveries: 48, completedSummaries: 0, error: null }],
    },
  }]),
  getTeams: vi.fn(async () => []),
  pauseMatch: vi.fn(),
  simulateOneDelivery: vi.fn(),
  startMatch: vi.fn(),
}));
vi.mock('../lib/matches.js', () => ({
  getMatch: vi.fn(async () => null),
  getMatches: vi.fn(async () => []),
}));

let root;
let container;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  vi.clearAllMocks();
});

it('uses IST for replay entry and display regardless of browser timezone', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<AdminPanel user={{ name: 'Admin' }} onSignOut={() => {}} />));

  const section = container.querySelector('.admin-replay');
  expect(section.textContent).toContain('Indian Standard Time (IST, UTC+05:30)');
  expect(section.textContent).toContain('1 Jan 2027, 10:00 am IST');
  expect(section.textContent).toContain('0/1 slots complete');
  expect(section.textContent).toContain('48/255 deliveries');
  expect(section.textContent).toContain('Slot 1: running · 48/255 balls · 0/2 summaries');
  expect(section.textContent).toContain('Job error: Groq quota exhausted');
  expect(section.querySelectorAll('input[type="checkbox"]')).toHaveLength(5);
  expect(section.querySelector('input[maxlength="100"]')).toBeNull();

  const input = section.querySelector('input[type="datetime-local"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '2027-01-01T10:00');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => section.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(createReplayJob).toHaveBeenCalledWith({
    slotIds: [1], mode: 'one-time', scheduledAt: '2027-01-01T04:30:00.000Z',
  });
});
