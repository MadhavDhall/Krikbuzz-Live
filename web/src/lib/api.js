export const API_URL = import.meta.env.VITE_API_URL
  ?? (import.meta.env.DEV ? '/api' : 'http://localhost:3000/api');

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
  } catch {
    throw new ApiError('Unable to reach the Krikbuzz server. Please try again.', 0);
  }
  const data = await response.json().catch(() => ({}));

  if (!response.ok) throw new ApiError(data.error ?? 'We could not complete that request.', response.status);
  return data;
}

/** @param {'login' | 'signup'} mode @param {Record<string, string>} form @returns {Promise<{ token: string, user: object }>} */
export function authenticate(mode, form) {
  return request(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(form) });
}

/** @returns {Promise<object>} The current authenticated user. */
export async function getCurrentUser() {
  const { user } = await request('/auth/me');
  return user;
}

export function signOut() {
  return request('/auth/logout', { method: 'POST' });
}

/** @param {unknown} error @returns {string} A user-safe authentication error message. */
export function getAuthErrorMessage(error) {
  if (!(error instanceof ApiError)) return 'Unable to reach the Krikbuzz server. Please try again.';
  if (error.status === 401) return 'Invalid email or password.';
  if (error.status === 409) return 'An account with this email already exists.';
  if (error.status >= 500) return 'Internal server error. Please try again later.';
  return error.message;
}
