// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.jsx';

vi.mock('./context/AuthContext.jsx', () => ({
  useAuth: vi.fn(),
}));

vi.mock('./components/AdminPanel.jsx', () => ({
  AdminPanel: () => <main>Admin panel</main>,
}));

vi.mock('./components/AuthForm.jsx', () => ({
  AuthForm: () => <main>Sign in</main>,
}));

vi.mock('./components/Dashboard.jsx', () => ({
  Dashboard: () => <main>Dashboard</main>,
}));

import { useAuth } from './context/AuthContext.jsx';

let root;
let container;

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  vi.clearAllMocks();
});

it('does not crash when an unauthenticated user opens the admin route', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  useAuth.mockReturnValue({
    user: null,
    isLoading: false,
    logout: vi.fn(),
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);

  await act(async () => root.render(
    <MemoryRouter initialEntries={['/admin']}>
      <App />
    </MemoryRouter>,
  ));

  expect(container.textContent).toContain('Sign in');
});
