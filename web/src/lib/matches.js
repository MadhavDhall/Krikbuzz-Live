import { ApiError } from './api.js';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';

async function request(path) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new ApiError('Unable to reach the live match service. Please try again.', 0);
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError('The live match service returned an unreadable response.', response.status);
  }
  if (!response.ok) throw new ApiError(data.error ?? 'Unable to load match data.', response.status);
  return data;
}

/** @returns {Promise<Array<object>>} Current match summaries. */
export async function getMatches() {
  const { matches } = await request('/matches');
  return matches;
}

/** @param {string} matchId @returns {Promise<object>} Full match detail and scorecards. */
export async function getMatch(matchId) {
  const { match } = await request(`/matches/${encodeURIComponent(matchId)}`);
  return match;
}
