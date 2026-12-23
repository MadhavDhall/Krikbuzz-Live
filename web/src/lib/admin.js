import { ApiError } from './api.js';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...options.headers },
    });
  } catch {
    throw new ApiError('Unable to reach the admin service. Please try again.', 0);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError('The admin service returned an unreadable response.', response.status);
  }
  if (!response.ok) throw new ApiError(data.error ?? 'Unable to complete that admin action.', response.status);
  return data;
}

/** @returns {Promise<{ simulator: { enabled: boolean, intervalMs: number } }>} */
export function getAdminRuntime() {
  return request('/admin/status');
}

/** @param {string} matchId @returns {Promise<{ match: object, changed: boolean }>} */
export function startMatch(matchId) {
  return request(`/admin/matches/${encodeURIComponent(matchId)}/start`, { method: 'POST' });
}

/** @param {string} matchId @returns {Promise<{ match: object, changed: boolean }>} */
export function pauseMatch(matchId) {
  return request(`/admin/matches/${encodeURIComponent(matchId)}/pause`, { method: 'POST' });
}

/** @param {string} matchId @param {object} delivery @returns {Promise<object>} */
export function simulateOneDelivery(matchId, delivery = {}) {
  return request(`/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    body: JSON.stringify(delivery),
  });
}
